import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";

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

    if (profile.role === "SUPERADMIN") {
      return NextResponse.json({ hasUnread: false, unreadCount: 0 });
    }

    const userDoc = await adminDb.collection("users").doc(profile.uid).get();
    const userData = (userDoc.data() || {}) as Record<string, unknown>;
    const lastSeenAt = toIso(userData.updatesLastSeenAt) || null;

    let hasUnread = false;

    if (lastSeenAt) {
      const unreadSnapshot = await adminDb
        .collection("broadcastUpdates")
        .where("createdAt", ">", lastSeenAt)
        .limit(1)
        .get();
      hasUnread = !unreadSnapshot.empty;
    } else {
      const latestSnapshot = await adminDb
        .collection("broadcastUpdates")
        .orderBy("createdAt", "desc")
        .limit(1)
        .get();
      hasUnread = !latestSnapshot.empty;
    }

    return NextResponse.json({ hasUnread, unreadCount: hasUnread ? 1 : 0, lastSeenAt });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Fetch updates status error:", error);
    return NextResponse.json({ error: "Failed to fetch updates status" }, { status: 500 });
  }
}
