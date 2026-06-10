import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";

type AuditRow = {
  id: string;
  action: string;
  actor: {
    id: string;
    email: string | null;
    name: string | null;
    role: "SUPERADMIN" | "ADMIN" | "USER";
  } | null;
  tenantId: string | null;
  target: {
    type: string;
    id?: string | null;
    label?: string | null;
  } | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

const isIndexError = (error: unknown) => {
  const details = String((error as { details?: string })?.details || "").toLowerCase();
  const message = String((error as { message?: string })?.message || "").toLowerCase();
  const code = (error as { code?: number })?.code;
  return code === 9 || details.includes("requires an index") || message.includes("requires an index");
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") || "100");
    const limit = Math.min(Math.max(limitParam, 1), 300);

    let rows: AuditRow[] = [];
    let snapshot: FirebaseFirestore.QuerySnapshot;

    try {
      snapshot = await adminDb
        .collection("auditLogs")
        .where("actor.role", "==", "SUPERADMIN")
        .orderBy("createdAt", "desc")
        .limit(limit)
        .get();
    } catch (error) {
      if (isIndexError(error)) {
        // Bounded fallback when composite index is missing:
        // filter by actor.role only, then sort latest in memory.
        const fallbackSnapshot = await adminDb
          .collection("auditLogs")
          .where("actor.role", "==", "SUPERADMIN")
          .limit(Math.min(limit * 5, 500))
          .get();

        const sortedDocs = [...fallbackSnapshot.docs].sort((a, b) => {
          const aCreatedAt = String(a.get("createdAt") || "");
          const bCreatedAt = String(b.get("createdAt") || "");
          return bCreatedAt.localeCompare(aCreatedAt);
        });

        snapshot = {
          ...fallbackSnapshot,
          docs: sortedDocs.slice(0, limit),
        } as FirebaseFirestore.QuerySnapshot;
      } else {
        throw error;
      }
    }

    rows = snapshot.docs.map((doc) => {
      const data = doc.data() || {};
      return {
        id: doc.id,
        action: typeof data.action === "string" ? data.action : "unknown",
        actor: data.actor || null,
        tenantId: typeof data.tenantId === "string" ? data.tenantId : null,
        target: data.target || null,
        metadata: data.metadata || null,
        createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
      };
    });

    rows.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

    return NextResponse.json({ logs: rows });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Fetch superadmin audit logs error:", error);
    return NextResponse.json({ error: "Failed to fetch superadmin audit logs" }, { status: 500 });
  }
}
