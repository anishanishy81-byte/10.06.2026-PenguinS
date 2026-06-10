import { adminDb } from "@/lib/firebase-admin";

const LOCK_LEASE_MS = 45 * 1000;

export type SessionLockInfo = {
  ownerId: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  platform: string | null;
  lockedAt: string | null;
  expiresAt: string | null;
  isLocked: boolean;
  isLockedByCurrentUser: boolean;
};

export class SessionLockConflictError extends Error {
  statusCode: number;
  lock: SessionLockInfo;

  constructor(message: string, lock: SessionLockInfo, statusCode = 409) {
    super(message);
    this.name = "SessionLockConflictError";
    this.statusCode = statusCode;
    this.lock = lock;
  }
}

const parseIso = (value: unknown): number => {
  if (typeof value !== "string") {
    return NaN;
  }
  return Date.parse(value);
};

const normalizeString = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export const getSessionLockInfo = (
  session: Record<string, unknown>,
  currentUserId?: string
): SessionLockInfo => {
  const ownerId = normalizeString(session.lockOwnerId);
  const ownerName = normalizeString(session.lockOwnerName);
  const ownerEmail = normalizeString(session.lockOwnerEmail);
  const platform = normalizeString(session.lockPlatform);
  const lockedAt = normalizeString(session.lockedAt);
  const expiresAt = normalizeString(session.lockExpiresAt);

  const now = Date.now();
  const expiresAtMs = parseIso(expiresAt);
  const active =
    !!ownerId &&
    Number.isFinite(expiresAtMs) &&
    expiresAtMs > now;

  return {
    ownerId,
    ownerName,
    ownerEmail,
    platform,
    lockedAt,
    expiresAt,
    isLocked: active,
    isLockedByCurrentUser: active && !!currentUserId && ownerId === currentUserId,
  };
};

const buildHolderLabel = (lock: SessionLockInfo) => {
  return lock.ownerName || lock.ownerEmail || "another user";
};

export const lockConflictPayload = (error: SessionLockConflictError) => ({
  error: error.message,
  lock: error.lock,
  openedBy: buildHolderLabel(error.lock),
});

export const acquireSessionLock = async ({
  sessionId,
  tenantId,
  uid,
  name,
  email,
  platform,
  leaseMs,
}: {
  sessionId: string;
  tenantId: string;
  uid: string;
  name?: string | null;
  email?: string | null;
  platform: "web" | "desktop";
  leaseMs?: number;
}) => {
  const lockLeaseMs = leaseMs && leaseMs > 10_000 ? leaseMs : LOCK_LEASE_MS;
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + lockLeaseMs).toISOString();

  const sessionRef = adminDb.collection("recordingSessions").doc(sessionId);

  const lock = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists) {
      throw new Error("Session not found");
    }

    const data = snap.data() as Record<string, unknown>;
    if ((data.tenantId as string) !== tenantId) {
      throw new Error("Forbidden");
    }

    const currentLock = getSessionLockInfo(data, uid);
    if (currentLock.isLocked && currentLock.ownerId !== uid) {
      throw new SessionLockConflictError(
        `This session is currently open by ${buildHolderLabel(currentLock)}.`,
        currentLock,
        409
      );
    }

    tx.set(
      sessionRef,
      {
        lockOwnerId: uid,
        lockOwnerName: name || null,
        lockOwnerEmail: email || null,
        lockPlatform: platform,
        lockedAt: currentLock.isLocked && currentLock.ownerId === uid ? currentLock.lockedAt || nowIso : nowIso,
        lockHeartbeatAt: nowIso,
        lockExpiresAt: expiresAtIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    return {
      ownerId: uid,
      ownerName: name || null,
      ownerEmail: email || null,
      platform,
      lockedAt: currentLock.isLocked && currentLock.ownerId === uid ? currentLock.lockedAt || nowIso : nowIso,
      expiresAt: expiresAtIso,
      isLocked: true,
      isLockedByCurrentUser: true,
    } as SessionLockInfo;
  });

  return lock;
};

export const releaseSessionLock = async ({
  sessionId,
  tenantId,
  uid,
}: {
  sessionId: string;
  tenantId: string;
  uid: string;
}) => {
  const nowIso = new Date().toISOString();
  const sessionRef = adminDb.collection("recordingSessions").doc(sessionId);

  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists) {
      return;
    }

    const data = snap.data() as Record<string, unknown>;
    if ((data.tenantId as string) !== tenantId) {
      return;
    }

    const currentLock = getSessionLockInfo(data, uid);
    if (!currentLock.isLocked || currentLock.ownerId !== uid) {
      return;
    }

    tx.set(
      sessionRef,
      {
        lockOwnerId: null,
        lockOwnerName: null,
        lockOwnerEmail: null,
        lockPlatform: null,
        lockedAt: null,
        lockHeartbeatAt: null,
        lockExpiresAt: null,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  });
};

export const ensureSessionLockOwned = (
  session: Record<string, unknown>,
  currentUserId: string
) => {
  const lock = getSessionLockInfo(session, currentUserId);
  if (!lock.isLocked || lock.ownerId !== currentUserId) {
    throw new SessionLockConflictError(
      lock.isLocked
        ? `This session is currently open by ${buildHolderLabel(lock)}.`
        : "Open the session first before modifying it.",
      lock,
      409
    );
  }
  return lock;
};
