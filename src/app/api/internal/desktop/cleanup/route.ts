import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { writeAuditLog } from "@/lib/audit";

const CHALLENGE_COLLECTION = "desktopAuthChallenges";
const SESSION_COLLECTION = "desktopAuthSessions";
const LOCKOUT_COLLECTION = "desktopAuthLockouts";

const USED_CHALLENGE_RETENTION_MS = 24 * 60 * 60 * 1000;
const REVOKED_SESSION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const EXPIRED_LOCKOUT_RETENTION_MS = 24 * 60 * 60 * 1000;

const SYSTEM_ACTOR = {
  id: "desktop-security-cleanup",
  email: null,
  name: "Desktop Security Cleanup",
  role: "SUPERADMIN" as const,
};

function isAuthorized(request: NextRequest) {
  const secret = process.env.DESKTOP_CLEANUP_SECRET;
  if (!secret) {
    return false;
  }

  const authHeader = request.headers.get("authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice("Bearer ".length).trim() === secret;
  }

  const directSecret = request.headers.get("x-cleanup-secret");
  return directSecret === secret;
}

async function deleteByQuery(
  collection: string,
  field: string,
  thresholdIso: string,
  maxBatches = 20,
  batchSize = 200
) {
  let deleted = 0;

  for (let i = 0; i < maxBatches; i += 1) {
    const snapshot = await adminDb
      .collection(collection)
      .where(field, "<=", thresholdIso)
      .limit(batchSize)
      .get();

    if (snapshot.empty) {
      break;
    }

    const batch = adminDb.batch();
    for (const doc of snapshot.docs) {
      batch.delete(doc.ref);
    }

    await batch.commit();
    deleted += snapshot.size;

    if (snapshot.size < batchSize) {
      break;
    }
  }

  return deleted;
}

async function deleteExpiredLockouts(nowIso: string) {
  const thresholdIso = new Date(Date.now() - EXPIRED_LOCKOUT_RETENTION_MS).toISOString();
  let deleted = 0;

  for (let i = 0; i < 20; i += 1) {
    const snapshot = await adminDb
      .collection(LOCKOUT_COLLECTION)
      .where("lockedUntil", "<=", nowIso)
      .where("updatedAt", "<=", thresholdIso)
      .limit(200)
      .get();

    if (snapshot.empty) {
      break;
    }

    const batch = adminDb.batch();
    for (const doc of snapshot.docs) {
      batch.delete(doc.ref);
    }

    await batch.commit();
    deleted += snapshot.size;

    if (snapshot.size < 200) {
      break;
    }
  }

  return deleted;
}

export async function POST(request: NextRequest) {
  try {
    if (!isAuthorized(request)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    const challengeExpiredDeleted = await deleteByQuery(
      CHALLENGE_COLLECTION,
      "expiresAt",
      nowIso
    );

    const challengeUsedDeleted = await deleteByQuery(
      CHALLENGE_COLLECTION,
      "usedAt",
      new Date(now - USED_CHALLENGE_RETENTION_MS).toISOString()
    );

    const sessionExpiredDeleted = await deleteByQuery(
      SESSION_COLLECTION,
      "expiresAt",
      nowIso
    );

    const sessionRevokedDeleted = await deleteByQuery(
      SESSION_COLLECTION,
      "revokedAt",
      new Date(now - REVOKED_SESSION_RETENTION_MS).toISOString()
    );

    const lockoutDeleted = await deleteExpiredLockouts(nowIso);

    const totalDeleted =
      challengeExpiredDeleted +
      challengeUsedDeleted +
      sessionExpiredDeleted +
      sessionRevokedDeleted +
      lockoutDeleted;

    await writeAuditLog({
      action: "machine.desktop.cleanupRun",
      actor: SYSTEM_ACTOR,
      tenantId: null,
      target: {
        type: "desktopSecurity",
        id: null,
        label: "scheduled_cleanup",
      },
      metadata: {
        challengeExpiredDeleted,
        challengeUsedDeleted,
        sessionExpiredDeleted,
        sessionRevokedDeleted,
        lockoutDeleted,
        totalDeleted,
      },
    });

    return NextResponse.json({
      message: "Desktop security cleanup completed",
      challengeExpiredDeleted,
      challengeUsedDeleted,
      sessionExpiredDeleted,
      sessionRevokedDeleted,
      lockoutDeleted,
      totalDeleted,
    });
  } catch (error) {
    console.error("Desktop cleanup error:", error);
    return NextResponse.json({ error: "Cleanup failed" }, { status: 500 });
  }
}
