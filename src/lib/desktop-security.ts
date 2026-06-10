import { createHash, createVerify, randomBytes } from "crypto";
import { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { writeAuditLog } from "@/lib/audit";

const LOCKOUT_COLLECTION = "desktopAuthLockouts";
const CHALLENGE_COLLECTION = "desktopAuthChallenges";
const SESSION_COLLECTION = "desktopAuthSessions";

const CHALLENGE_TTL_MS = 2 * 60 * 1000;
const LOCKOUT_WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const LOCKOUT_MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 20 * 60 * 1000;

const nowIso = () => new Date().toISOString();

const desktopSecurityActor = {
  id: "desktop-security",
  email: null,
  name: "Desktop Security",
  role: "SUPERADMIN" as const,
};

const hashSha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

const safeTrim = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

const normalizeRecentTurns = (value: unknown) => {
  if (!Array.isArray(value)) {
    return [] as Array<{ user: string; assistant: string; at: string }>;
  }

  return value
    .map((entry) => {
      const record = (entry || {}) as Record<string, unknown>;
      return {
        user: safeTrim(record.user),
        assistant: safeTrim(record.assistant),
        at: safeTrim(record.at),
      };
    })
    .filter((entry) => entry.user && entry.assistant)
    .slice(-3);
};

const toDate = (value: unknown): Date | null => {
  if (value instanceof Date) {
    return value;
  }

  if (typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return date;
    }
  }

  if (value && typeof value === "object" && "toDate" in value) {
    const candidate = value as { toDate: () => Date };
    const converted = candidate.toDate();
    if (converted instanceof Date && !Number.isNaN(converted.getTime())) {
      return converted;
    }
  }

  return null;
};

const normalizeIp = (ip: string) => {
  const first = ip.split(",")[0]?.trim() || "unknown";
  return first || "unknown";
};

export function getRequestIp(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return normalizeIp(forwarded);
  }

  const realIp = request.headers.get("x-real-ip");
  if (realIp) {
    return normalizeIp(realIp);
  }

  return "unknown";
}

const buildLockoutDocId = (scope: string, machineCode: string, ipAddress: string) =>
  hashSha256(`${scope}|${machineCode.trim().toLowerCase()}|${ipAddress}`);

export async function checkDesktopLockout(input: {
  scope: "activation" | "login";
  machineCode: string;
  ipAddress: string;
}) {
  const docId = buildLockoutDocId(input.scope, input.machineCode, input.ipAddress);
  const doc = await adminDb.collection(LOCKOUT_COLLECTION).doc(docId).get();

  if (!doc.exists) {
    return { locked: false, retryAfterSeconds: 0 };
  }

  const data = (doc.data() || {}) as Record<string, unknown>;
  const lockedUntil = toDate(data.lockedUntil);

  if (!lockedUntil || lockedUntil.getTime() <= Date.now()) {
    return { locked: false, retryAfterSeconds: 0 };
  }

  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((lockedUntil.getTime() - Date.now()) / 1000)
  );

  return { locked: true, retryAfterSeconds };
}

export async function registerDesktopAuthFailure(input: {
  scope: "activation" | "login";
  machineCode: string;
  ipAddress: string;
  reason: string;
}) {
  const docId = buildLockoutDocId(input.scope, input.machineCode, input.ipAddress);
  const ref = adminDb.collection(LOCKOUT_COLLECTION).doc(docId);
  const doc = await ref.get();

  const now = Date.now();
  const currentData = (doc.data() || {}) as Record<string, unknown>;
  const existingLockedUntil = toDate(currentData.lockedUntil);
  const wasLocked = Boolean(existingLockedUntil && existingLockedUntil.getTime() > now);
  const firstFailedAt = toDate(currentData.firstFailedAt);
  const withinWindow = firstFailedAt && now - firstFailedAt.getTime() <= LOCKOUT_WINDOW_MS;

  const baseAttempts = withinWindow
    ? Number(currentData.attempts || 0)
    : 0;
  const attempts = baseAttempts + 1;
  const firstFailure = withinWindow ? firstFailedAt! : new Date(now);

  const lockedUntil =
    attempts >= LOCKOUT_MAX_ATTEMPTS
      ? new Date(now + LOCKOUT_DURATION_MS)
      : null;

  await ref.set(
    {
      scope: input.scope,
      machineCode: input.machineCode,
      ipAddress: input.ipAddress,
      attempts,
      firstFailedAt: firstFailure.toISOString(),
      lastFailedAt: new Date(now).toISOString(),
      lockedUntil: lockedUntil ? lockedUntil.toISOString() : null,
      lastReason: input.reason,
      updatedAt: nowIso(),
      createdAt: currentData.createdAt || nowIso(),
    },
    { merge: true }
  );

  if (lockedUntil && !wasLocked) {
    await writeAuditLog({
      action: "machine.desktop.lockoutTriggered",
      actor: desktopSecurityActor,
      tenantId: null,
      target: {
        type: "desktopAuthLockout",
        id: docId,
        label: input.machineCode,
      },
      metadata: {
        scope: input.scope,
        machineCode: input.machineCode,
        ipAddress: input.ipAddress,
        attempts,
        lockoutWindowMinutes: Math.round(LOCKOUT_WINDOW_MS / 60000),
        lockoutDurationMinutes: Math.round(LOCKOUT_DURATION_MS / 60000),
        reason: input.reason,
        lockedUntil: lockedUntil.toISOString(),
      },
    });
  }

  return {
    attempts,
    lockedUntil: lockedUntil ? lockedUntil.toISOString() : null,
  };
}

export async function clearDesktopAuthFailures(input: {
  scope: "activation" | "login";
  machineCode: string;
  ipAddress: string;
}) {
  const docId = buildLockoutDocId(input.scope, input.machineCode, input.ipAddress);
  const ref = adminDb.collection(LOCKOUT_COLLECTION).doc(docId);
  const doc = await ref.get();
  const data = (doc.data() || {}) as Record<string, unknown>;

  await ref.delete().catch(() => undefined);

  if (doc.exists) {
    await writeAuditLog({
      action: "machine.desktop.lockoutCleared",
      actor: desktopSecurityActor,
      tenantId: null,
      target: {
        type: "desktopAuthLockout",
        id: docId,
        label: input.machineCode,
      },
      metadata: {
        scope: input.scope,
        machineCode: input.machineCode,
        ipAddress: input.ipAddress,
        attempts: Number(data.attempts || 0),
        lockedUntil: typeof data.lockedUntil === "string" ? data.lockedUntil : null,
        lastReason: typeof data.lastReason === "string" ? data.lastReason : null,
      },
    });
  }
}

export async function createDesktopChallenge(input: {
  machineCode: string;
  fingerprintHash: string;
  ipAddress: string;
  desktopVersion: string | null;
}) {
  const challengeId = randomBytes(16).toString("hex");
  const challenge = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();

  await adminDb.collection(CHALLENGE_COLLECTION).doc(challengeId).set({
    machineCode: input.machineCode,
    fingerprintHash: input.fingerprintHash,
    challenge,
    ipAddress: input.ipAddress,
    desktopVersion: input.desktopVersion,
    expiresAt,
    usedAt: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });

  return {
    challengeId,
    challenge,
    expiresAt,
  };
}

export async function verifyDesktopChallengeSignature(input: {
  challengeId: string;
  machineCode: string;
  fingerprintHash: string;
  signatureBase64: string;
  devicePublicKeyPem: string;
}) {
  const challengeId = safeTrim(input.challengeId);
  const signatureBase64 = safeTrim(input.signatureBase64);
  const machineCode = safeTrim(input.machineCode);
  const fingerprintHash = safeTrim(input.fingerprintHash);
  const devicePublicKeyPem = safeTrim(input.devicePublicKeyPem);

  if (!challengeId || !signatureBase64 || !machineCode || !fingerprintHash || !devicePublicKeyPem) {
    return { ok: false as const, error: "Challenge verification parameters are missing" };
  }

  const ref = adminDb.collection(CHALLENGE_COLLECTION).doc(challengeId);
  const doc = await ref.get();
  if (!doc.exists) {
    return { ok: false as const, error: "Challenge not found" };
  }

  const data = (doc.data() || {}) as Record<string, unknown>;
  const challenge = safeTrim(data.challenge);
  const expiresAt = toDate(data.expiresAt);
  const usedAt = toDate(data.usedAt);

  if (!challenge || !expiresAt) {
    return { ok: false as const, error: "Challenge is invalid" };
  }

  if (usedAt) {
    return { ok: false as const, error: "Challenge already used" };
  }

  if (expiresAt.getTime() <= Date.now()) {
    return { ok: false as const, error: "Challenge expired" };
  }

  const challengeMachineCode = safeTrim(data.machineCode);
  const challengeFingerprintHash = safeTrim(data.fingerprintHash);

  if (
    challengeMachineCode.toLowerCase() !== machineCode.toLowerCase() ||
    challengeFingerprintHash !== fingerprintHash
  ) {
    return { ok: false as const, error: "Challenge does not match this device" };
  }

  let signatureBuffer: Buffer;
  try {
    signatureBuffer = Buffer.from(signatureBase64, "base64");
  } catch {
    return { ok: false as const, error: "Invalid challenge signature format" };
  }

  let verified = false;
  try {
    const verifier = createVerify("SHA256");
    verifier.update(challenge, "utf8");
    verifier.end();
    verified = verifier.verify(
      {
        key: devicePublicKeyPem,
        dsaEncoding: "der",
      },
      signatureBuffer
    );

    if (!verified) {
      const p1363Verifier = createVerify("SHA256");
      p1363Verifier.update(challenge, "utf8");
      p1363Verifier.end();
      verified = p1363Verifier.verify(
        {
          key: devicePublicKeyPem,
          dsaEncoding: "ieee-p1363",
        },
        signatureBuffer
      );
    }
  } catch {
    return { ok: false as const, error: "Challenge signature verification failed" };
  }

  if (!verified) {
    return { ok: false as const, error: "Challenge signature is invalid" };
  }

  await ref.set(
    {
      usedAt: nowIso(),
      updatedAt: nowIso(),
    },
    { merge: true }
  );

  return { ok: true as const };
}

export async function issueDesktopSession(input: {
  machineId: string;
  machineCode: string;
  uid: string;
  fingerprintHash: string;
  ipAddress: string;
  desktopVersion: string | null;
}) {
  const sessionId = randomBytes(16).toString("hex");
  const rawSecret = randomBytes(32).toString("base64url");
  const token = `${sessionId}.${rawSecret}`;
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  await adminDb.collection(SESSION_COLLECTION).doc(sessionId).set({
    machineId: input.machineId,
    machineCode: input.machineCode,
    uid: input.uid,
    fingerprintHash: input.fingerprintHash,
    ipAddress: input.ipAddress,
    desktopVersion: input.desktopVersion,
    secretHash: hashSha256(rawSecret),
    expiresAt,
    revokedAt: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });

  return {
    token,
    expiresAt,
  };
}

export async function verifyDesktopSession(input: {
  token: string;
  machineId?: string | null;
  machineCode: string;
  fingerprintHash: string;
  desktopVersion: string | null;
  touchSession?: boolean;
}) {
  const token = safeTrim(input.token);
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || dotIndex >= token.length - 1) {
    return { ok: false as const, error: "Invalid desktop session" };
  }

  const sessionId = token.slice(0, dotIndex);
  const rawSecret = token.slice(dotIndex + 1);
  const ref = adminDb.collection(SESSION_COLLECTION).doc(sessionId);
  const doc = await ref.get();

  if (!doc.exists) {
    return { ok: false as const, error: "Desktop session not found" };
  }

  const data = (doc.data() || {}) as Record<string, unknown>;
  const revokedAt = toDate(data.revokedAt);
  const expiresAt = toDate(data.expiresAt);

  if (revokedAt) {
    return { ok: false as const, error: "Desktop session revoked" };
  }

  if (!expiresAt || expiresAt.getTime() <= Date.now()) {
    await ref.set(
      {
        revokedAt: nowIso(),
        revokeReason: "expired",
        updatedAt: nowIso(),
      },
      { merge: true }
    );

    await writeAuditLog({
      action: "machine.desktop.sessionRevoked",
      actor: desktopSecurityActor,
      tenantId: null,
      target: {
        type: "desktopSession",
        id: sessionId,
        label: safeTrim(data.machineCode),
      },
      metadata: {
        reason: "expired",
        machineCode: safeTrim(data.machineCode),
        machineId: safeTrim(data.machineId),
        uid: safeTrim(data.uid),
      },
    });

    return { ok: false as const, error: "Desktop session expired" };
  }

  const secretHash = safeTrim(data.secretHash);
  if (!secretHash || secretHash !== hashSha256(rawSecret)) {
    await ref.set(
      {
        revokedAt: nowIso(),
        revokeReason: "secret_mismatch",
        updatedAt: nowIso(),
      },
      { merge: true }
    );

    await writeAuditLog({
      action: "machine.desktop.sessionRevoked",
      actor: desktopSecurityActor,
      tenantId: null,
      target: {
        type: "desktopSession",
        id: sessionId,
        label: safeTrim(data.machineCode),
      },
      metadata: {
        reason: "secret_mismatch",
        machineCode: safeTrim(data.machineCode),
        machineId: safeTrim(data.machineId),
        uid: safeTrim(data.uid),
      },
    });

    return { ok: false as const, error: "Desktop session secret mismatch" };
  }

  const machineId = safeTrim(data.machineId);
  const machineCode = safeTrim(data.machineCode);
  const fingerprintHash = safeTrim(data.fingerprintHash);

  if (
    (safeTrim(input.machineId) && machineId !== safeTrim(input.machineId)) ||
    machineCode.toLowerCase() !== input.machineCode.trim().toLowerCase() ||
    fingerprintHash !== input.fingerprintHash
  ) {
    await ref.set(
      {
        revokedAt: nowIso(),
        revokeReason: "machine_or_fingerprint_mismatch",
        updatedAt: nowIso(),
      },
      { merge: true }
    );

    await writeAuditLog({
      action: "machine.desktop.sessionRevoked",
      actor: desktopSecurityActor,
      tenantId: null,
      target: {
        type: "desktopSession",
        id: sessionId,
        label: safeTrim(data.machineCode),
      },
      metadata: {
        reason: "machine_or_fingerprint_mismatch",
        machineCode: safeTrim(data.machineCode),
        machineId: safeTrim(data.machineId),
        uid: safeTrim(data.uid),
      },
    });

    return { ok: false as const, error: "Desktop session does not match this machine" };
  }

  const previousResponseId = safeTrim(data.aiPreviousResponseId);
  const lastUserMessage = safeTrim(data.aiLastUserMessage);
  const lastAssistantAnswer = safeTrim(data.aiLastAssistantAnswer);
  const recentTurns = normalizeRecentTurns(data.aiRecentTurns);
  const turnCountRaw = Number(data.aiTurnCount || 0);
  const lastContextTurnRaw = Number(data.aiLastContextTurn || 0);
  const aiTurnCount = Number.isFinite(turnCountRaw) ? Math.max(0, Math.floor(turnCountRaw)) : 0;
  const aiLastContextTurn = Number.isFinite(lastContextTurnRaw)
    ? Math.max(0, Math.floor(lastContextTurnRaw))
    : 0;
  const nextExpiry = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const touchPayload = {
    expiresAt: nextExpiry,
    lastSeenAt: nowIso(),
    desktopVersion: input.desktopVersion,
    updatedAt: nowIso(),
  };

  if (input.touchSession !== false) {
    await doc.ref.set(touchPayload, { merge: true });
  }

  return {
    ok: true as const,
    sessionId,
    machineId,
    machineCode,
    fingerprintHash,
    lastUserMessage,
    lastAssistantAnswer,
    recentTurns,
    aiPreviousResponseId: previousResponseId,
    aiTurnCount,
    aiLastContextTurn,
    touchPayload,
    uid: safeTrim(data.uid),
    expiresAt: nextExpiry,
  };
}

export async function hasActiveDesktopSessionForUser(input: {
  uid: string;
  excludeSessionId?: string | null;
}) {
  const uid = safeTrim(input.uid);
  const excludeSessionId = safeTrim(input.excludeSessionId);
  if (!uid) {
    return false;
  }

  const snapshot = await adminDb
    .collection(SESSION_COLLECTION)
    .where("uid", "==", uid)
    .limit(100)
    .get();

  const now = Date.now();

  for (const doc of snapshot.docs) {
    if (excludeSessionId && doc.id === excludeSessionId) {
      continue;
    }

    const data = (doc.data() || {}) as Record<string, unknown>;
    const revokedAt = toDate(data.revokedAt);
    if (revokedAt) {
      continue;
    }

    const expiresAt = toDate(data.expiresAt);
    if (expiresAt && expiresAt.getTime() > now) {
      return true;
    }
  }

  return false;
}

export async function revokeDesktopSessionsForUser(input: {
  uid: string;
  reason: string;
  excludeSessionId?: string | null;
}) {
  const uid = safeTrim(input.uid);
  const reason = safeTrim(input.reason) || "desktop_logout";
  const excludeSessionId = safeTrim(input.excludeSessionId);
  if (!uid) {
    return 0;
  }

  const snapshot = await adminDb
    .collection(SESSION_COLLECTION)
    .where("uid", "==", uid)
    .limit(100)
    .get();

  if (snapshot.empty) {
    return 0;
  }

  const now = nowIso();
  let revoked = 0;

  for (const doc of snapshot.docs) {
    if (excludeSessionId && doc.id === excludeSessionId) {
      continue;
    }

    const data = (doc.data() || {}) as Record<string, unknown>;
    const revokedAt = toDate(data.revokedAt);
    if (revokedAt) {
      continue;
    }

    const expiresAt = toDate(data.expiresAt);
    if (!expiresAt || expiresAt.getTime() <= Date.now()) {
      continue;
    }

    await doc.ref.set(
      {
        revokedAt: now,
        revokeReason: reason,
        updatedAt: now,
      },
      { merge: true }
    );
    revoked += 1;
  }

  return revoked;
}