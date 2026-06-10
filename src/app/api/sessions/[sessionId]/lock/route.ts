import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import {
  acquireSessionLock,
  getSessionLockInfo,
  lockConflictPayload,
  releaseSessionLock,
  SessionLockConflictError,
} from "@/lib/session-lock";
import { adminDb } from "@/lib/firebase-admin";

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

    const body = await request.json().catch(() => ({}));
    const platform = body?.platform === "desktop" ? "desktop" : "web";

    const { sessionId } = await params;
    const lock = await acquireSessionLock({
      sessionId,
      tenantId: profile.tenantId,
      uid: profile.uid,
      name: typeof profile.name === "string" ? profile.name : null,
      email: typeof profile.email === "string" ? profile.email : null,
      platform,
    });

    return NextResponse.json({
      message: "Session lock acquired",
      lock,
    });
  } catch (error: any) {
    if (error instanceof SessionLockConflictError) {
      return NextResponse.json(lockConflictPayload(error), { status: error.statusCode });
    }

    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Acquire session lock error:", error);
    return NextResponse.json({ error: "Failed to acquire session lock" }, { status: 500 });
  }
}

export async function DELETE(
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
    await releaseSessionLock({
      sessionId,
      tenantId: profile.tenantId,
      uid: profile.uid,
    });

    return NextResponse.json({ message: "Session lock released" });
  } catch (error: any) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Release session lock error:", error);
    return NextResponse.json({ error: "Failed to release session lock" }, { status: 500 });
  }
}

export async function GET(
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
    const snap = await adminDb.collection("recordingSessions").doc(sessionId).get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const data = snap.data() as Record<string, unknown>;
    if (data.tenantId !== profile.tenantId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const lock = getSessionLockInfo(data, profile.uid);
    return NextResponse.json({ lock, openedBy: lock.ownerName || lock.ownerEmail || null });
  } catch (error: any) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Get session lock status error:", error);
    return NextResponse.json({ error: "Failed to fetch session lock" }, { status: 500 });
  }
}
