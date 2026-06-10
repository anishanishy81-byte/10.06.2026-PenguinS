import { NextRequest, NextResponse } from "next/server";
import { adminDb, getAdminStorage } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import {
  ensureSessionLockOwned,
  lockConflictPayload,
  SessionLockConflictError,
} from "@/lib/session-lock";

export const runtime = "nodejs";

const canAccessSessions = (profile: any) =>
  hasPageAccess(profile.role, profile.permissions, "sessions") ||
  typeof profile.machineId === "string";

const readSession = async (sessionId: string) => {
  const ref = adminDb.collection("recordingSessions").doc(sessionId);
  const snap = await ref.get();
  if (!snap.exists) {
    return null;
  }
  return { ref, data: snap.data() as Record<string, any> };
};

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
    const row = await readSession(sessionId);
    if (!row) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    if (row.data.tenantId !== profile.tenantId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    ensureSessionLockOwned(row.data, profile.uid);

    return NextResponse.json({ session: { id: sessionId, ...row.data } });
  } catch (error: any) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Get session error:", error);
    return NextResponse.json({ error: "Failed to fetch session" }, { status: 500 });
  }
}

export async function PATCH(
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
    const row = await readSession(sessionId);
    if (!row) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    if (row.data.tenantId !== profile.tenantId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (typeof body?.name === "string") {
      const trimmed = body.name.trim();
      if (trimmed) {
        updates.name = trimmed.slice(0, 180);
      }
    }

    await row.ref.set(updates, { merge: true });

    const next = await row.ref.get();
    return NextResponse.json({ session: { id: sessionId, ...(next.data() || {}) } });
  } catch (error: any) {
    if (error instanceof SessionLockConflictError) {
      return NextResponse.json(lockConflictPayload(error), { status: error.statusCode });
    }
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Update session error:", error);
    return NextResponse.json({ error: "Failed to update session" }, { status: 500 });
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
    const row = await readSession(sessionId);
    if (!row) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    if (row.data.tenantId !== profile.tenantId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if ((row.data.status || "draft") === "draft") {
      ensureSessionLockOwned(row.data, profile.uid);
    }

    const storagePath =
      typeof row.data.draftStoragePath === "string" ? row.data.draftStoragePath.trim() : "";
    if (storagePath) {
      const storageBucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
      if (storageBucketName) {
        const storage = getAdminStorage();
        const bucket = storage.bucket(storageBucketName);
        await bucket.file(storagePath).delete({ ignoreNotFound: true });
      }
    }

    await row.ref.delete();

    return NextResponse.json({ message: "Session deleted" });
  } catch (error: any) {
    if (error instanceof SessionLockConflictError) {
      return NextResponse.json(lockConflictPayload(error), { status: error.statusCode });
    }
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Delete session error:", error);
    return NextResponse.json({ error: "Failed to delete session" }, { status: 500 });
  }
}
