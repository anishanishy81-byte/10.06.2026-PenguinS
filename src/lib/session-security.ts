import { adminAuth, adminDb } from "@/lib/firebase-admin";

/**
 * Revokes all active sessions for a user by invalidating refresh tokens
 * and forcing server-side session token mismatch.
 */
export async function revokeAllUserSessions(uid: string): Promise<void> {
  const revokedAt = Date.now();
  const nowIso = new Date(revokedAt).toISOString();

  await adminAuth.revokeRefreshTokens(uid);

  await adminDb
    .collection("users")
    .doc(uid)
    .set(
      {
        activeSessionToken: null,
        sessionRevokedAt: revokedAt,
        updatedAt: nowIso,
      },
      { merge: true }
    );
}
