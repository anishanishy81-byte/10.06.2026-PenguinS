import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";

const MAX_UPDATE_TITLE_LENGTH = 180;
const MAX_UPDATE_MESSAGE_LENGTH = 8000;
const MAX_LIST_LIMIT = 100;

type BroadcastUpdate = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  createdBy: {
    uid: string;
    name: string | null;
    email: string | null;
  };
};

const toIso = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const limitParam = Number(new URL(request.url).searchParams.get("limit") || "30");
    const limit = Math.min(
      Math.max(Number.isFinite(limitParam) ? Math.floor(limitParam) : 30, 1),
      MAX_LIST_LIMIT
    );

    const updatesSnapshot = await adminDb
      .collection("broadcastUpdates")
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();

    const userDoc = await adminDb.collection("users").doc(profile.uid).get();
    const userData = (userDoc.data() || {}) as Record<string, unknown>;
    const lastSeenAt = toIso(userData.updatesLastSeenAt) || null;

    const updates: BroadcastUpdate[] = updatesSnapshot.docs.map((doc) => {
      const data = (doc.data() || {}) as Record<string, unknown>;
      return {
        id: doc.id,
        title: typeof data.title === "string" ? data.title : "Update",
        message: typeof data.message === "string" ? data.message : "",
        createdAt: toIso(data.createdAt) || new Date(0).toISOString(),
        createdBy: {
          uid: typeof data.createdByUid === "string" ? data.createdByUid : "",
          name: typeof data.createdByName === "string" ? data.createdByName : null,
          email: typeof data.createdByEmail === "string" ? data.createdByEmail : null,
        },
      };
    });

    const unreadCount = lastSeenAt
      ? updates.filter((item) => item.createdAt > lastSeenAt).length
      : updates.length;

    return NextResponse.json({
      updates,
      unreadCount,
      lastSeenAt,
      hasUnread: unreadCount > 0,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Fetch updates error:", error);
    return NextResponse.json({ error: "Failed to fetch updates" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (!title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }
    if (!message) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 });
    }
    if (title.length > MAX_UPDATE_TITLE_LENGTH) {
      return NextResponse.json(
        { error: `Title exceeds ${MAX_UPDATE_TITLE_LENGTH} characters` },
        { status: 400 }
      );
    }
    if (message.length > MAX_UPDATE_MESSAGE_LENGTH) {
      return NextResponse.json(
        { error: `Message exceeds ${MAX_UPDATE_MESSAGE_LENGTH} characters` },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const ref = adminDb.collection("broadcastUpdates").doc();

    await ref.set({
      id: ref.id,
      title,
      message,
      createdAt: nowIso,
      createdByUid: profile.uid,
      createdByName: profile.name || null,
      createdByEmail: profile.email || null,
      audience: "ALL_USERS_AND_ADMINS",
    });

    await writeAuditLog({
      action: "broadcast.create",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: null,
      target: {
        type: "broadcast_update",
        id: ref.id,
        label: title,
      },
      metadata: {
        audience: "ALL_USERS_AND_ADMINS",
      },
    });

    return NextResponse.json({
      message: "Broadcast update sent",
      update: {
        id: ref.id,
        title,
        message,
        createdAt: nowIso,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Create broadcast update error:", error);
    return NextResponse.json({ error: "Failed to send update" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const nowIso = new Date().toISOString();
    await adminDb.collection("users").doc(profile.uid).set(
      {
        updatesLastSeenAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    return NextResponse.json({
      message: "Updates marked as read",
      updatesLastSeenAt: nowIso,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Mark updates read error:", error);
    return NextResponse.json({ error: "Failed to mark updates as read" }, { status: 500 });
  }
}
