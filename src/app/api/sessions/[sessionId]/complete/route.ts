import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import {
  acquireSessionLock,
  ensureSessionLockOwned,
  lockConflictPayload,
  SessionLockConflictError,
} from "@/lib/session-lock";

export const runtime = "nodejs";

const canAccessSessions = (profile: any) =>
  hasPageAccess(profile.role, profile.permissions, "sessions") ||
  typeof profile.machineId === "string";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const profile = await verifyAuth(request);
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!profile.tenantId) {
      return NextResponse.json({ error: "No tenant assigned." }, { status: 403 });
    }

    if (!canAccessSessions(profile)) {
      return NextResponse.json({ error: "You do not have permission to access sessions." }, { status: 403 });
    }

    const { sessionId } = await params;
    const sessionRef = adminDb.collection("recordingSessions").doc(sessionId);
    const sessionSnap = await sessionRef.get();

    if (!sessionSnap.exists) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const sessionData = sessionSnap.data() as Record<string, any>;
    if (sessionData.tenantId !== profile.tenantId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    try {
      ensureSessionLockOwned(sessionData, profile.uid);
    } catch (error) {
      if (error instanceof SessionLockConflictError && !error.lock.isLocked) {
        await acquireSessionLock({
          sessionId,
          tenantId: profile.tenantId,
          uid: profile.uid,
          name: typeof profile.name === "string" ? profile.name : null,
          email: typeof profile.email === "string" ? profile.email : null,
          platform: "desktop",
        });
      } else {
        throw error;
      }
    }

    const body = await request.json().catch(() => ({}));
    const recordingId =
      typeof body?.recordingId === "string" ? body.recordingId.trim() : "";

    if (!recordingId) {
      return NextResponse.json({ error: "recordingId is required" }, { status: 400 });
    }

    const recordingRef = adminDb.collection("recordings").doc(recordingId);
    const recordingSnap = await recordingRef.get();

    if (!recordingSnap.exists) {
      return NextResponse.json({ error: "Recording not found" }, { status: 404 });
    }

    const recordingData = recordingSnap.data() as Record<string, any>;
    if (recordingData.tenantId !== profile.tenantId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const nowIso = new Date().toISOString();

    await sessionRef.set(
      {
        status: "completed",
        recordingId,
        completedAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    await recordingRef.set(
      {
        source: "session",
        sessionId,
        sessionName:
          typeof sessionData.name === "string" && sessionData.name.trim()
            ? sessionData.name.trim()
            : null,
      },
      { merge: true }
    );

    return NextResponse.json({ message: "Session completed", recordingId });
  } catch (error: any) {
    if (error instanceof SessionLockConflictError) {
      return NextResponse.json(lockConflictPayload(error), { status: error.statusCode });
    }
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Complete session error:", error);
    return NextResponse.json({ error: "Failed to complete session" }, { status: 500 });
  }
}
