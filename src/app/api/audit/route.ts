import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasFeatureAccess, hasPageAccess } from "@/lib/permissions";

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const requestedTenantId = url.searchParams.get("tenantId");
    const targetId = url.searchParams.get("targetId");
    const limitParam = url.searchParams.get("limit");
    const limit = Math.min(Number(limitParam) || 100, 200);
    const cursor = (url.searchParams.get("cursor") || "").trim();

    const canViewAuditPage = hasPageAccess(profile.role, profile.permissions, "audit");
    const canViewAuditHistory = hasFeatureAccess(
      profile.role,
      profile.permissions,
      "dashboardEditTranscriptionHistory"
    );
    const canViewFormattingPage = hasPageAccess(
      profile.role,
      profile.permissions,
      "formating"
    );
    const canViewTranscriptionsPage = hasPageAccess(
      profile.role,
      profile.permissions,
      "transcriptions"
    );

    if (!canViewAuditPage) {
      if (!(targetId && (canViewAuditHistory || canViewFormattingPage || canViewTranscriptionsPage))) {
        return NextResponse.json(
          { error: "You do not have permission to view audit logs." },
          { status: 403 }
        );
      }
    }

    const tenantId =
      profile.role === "SUPERADMIN" ? requestedTenantId : profile.tenantId;

    const isIndexError = (error: unknown) => {
      const err = error as { details?: unknown; message?: unknown; code?: unknown };
      const details = String(err?.details || "").toLowerCase();
      const message = String(err?.message || "").toLowerCase();
      return err?.code === 9 || details.includes("requires an index") || message.includes("requires an index");
    };

    if (!tenantId && profile.role !== "SUPERADMIN") {
      return NextResponse.json({ logs: [] });
    }

    let query: FirebaseFirestore.Query = adminDb.collection("auditLogs");

    if (tenantId) {
      query = query.where("tenantId", "==", tenantId);
    }

    if (targetId) {
      query = query.where("target.id", "==", targetId).orderBy("createdAt", "desc").limit(limit);
    } else {
      query = query.orderBy("createdAt", "desc").limit(limit);
    }

    if (cursor) {
      query = query.startAfter(cursor);
    }

    let snapshot: FirebaseFirestore.QuerySnapshot;
    try {
      snapshot = await query.get();
    } catch (error: unknown) {
      if (isIndexError(error)) {
        // Bounded fallback (no full-collection scan):
        // keep tenant/target filters but skip orderBy, then sort in memory.
        let fallbackQuery: FirebaseFirestore.Query = adminDb.collection("auditLogs");
        if (tenantId) {
          fallbackQuery = fallbackQuery.where("tenantId", "==", tenantId);
        }
        if (targetId) {
          fallbackQuery = fallbackQuery.where("target.id", "==", targetId);
        }

        const fallbackSnapshot = await fallbackQuery.limit(Math.min(limit * 5, 500)).get();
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

    const logs = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        action: data.action,
        actor: data.actor,
        tenantId: data.tenantId || null,
        target: data.target || null,
        metadata: data.metadata || null,
        createdAt: data.createdAt,
      };
    });

    logs.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

    const hasMore = logs.length === limit;
    const nextCursor = hasMore && logs.length > 0 ? logs[logs.length - 1].createdAt || null : null;

    return NextResponse.json({ logs, nextCursor, hasMore });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Fetch audit logs error:", error);
    return NextResponse.json(
      { error: "Failed to fetch audit logs" },
      { status: 500 }
    );
  }
}
