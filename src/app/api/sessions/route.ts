import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { adminDb, getAdminStorage } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";

export const runtime = "nodejs";

type SessionStatus = "draft" | "completed";

const canAccessSessions = (profile: any) =>
  hasPageAccess(profile.role, profile.permissions, "sessions") ||
  typeof profile.machineId === "string";

const getFreshReadUrl = async (storagePath?: string | null) => {
  if (!storagePath || typeof storagePath !== "string") {
    return null;
  }

  const storageBucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (!storageBucketName) {
    return null;
  }

  try {
    const storage = getAdminStorage();
    const bucket = storage.bucket(storageBucketName);
    const fileRef = bucket.file(storagePath);
    const [signedUrl] = await fileRef.getSignedUrl({
      action: "read" as const,
      expires: Date.now() + 1000 * 60 * 60 * 24,
    });
    return signedUrl;
  } catch {
    return null;
  }
};

export async function GET(request: NextRequest) {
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

    const url = new URL(request.url);
    const includeCompleted = url.searchParams.get("includeCompleted") === "true";

    const snapshot = await adminDb
      .collection("recordingSessions")
      .where("tenantId", "==", profile.tenantId)
      .get();

    const rawSessions = snapshot.docs
      .map((doc) => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) }))
      .filter((session: any) =>
        includeCompleted ? true : (session.status || "draft") === "draft"
      )
      .sort((a: any, b: any) => {
        const aUpdated = typeof a.updatedAt === "string" ? a.updatedAt : "";
        const bUpdated = typeof b.updatedAt === "string" ? b.updatedAt : "";
        return bUpdated.localeCompare(aUpdated);
      });

    const refreshedDraftUrls = await Promise.all(
      rawSessions.map((session: any) =>
        getFreshReadUrl(
          typeof session.draftStoragePath === "string" ? session.draftStoragePath : null
        )
      )
    );

    const sessions = rawSessions.map((session: any, index: number) => ({
      ...session,
      draftDownloadUrl:
        refreshedDraftUrls[index] ||
        (typeof session.draftDownloadUrl === "string" ? session.draftDownloadUrl : null),
    }));

    return NextResponse.json({ sessions });
  } catch (error: any) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("List sessions error:", error);
    return NextResponse.json({ error: "Failed to fetch sessions" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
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
    const nameRaw = typeof body?.name === "string" ? body.name.trim() : "";
    const name = nameRaw || `Session ${new Date().toLocaleString()}`;

    const tenantDoc = await adminDb.collection("tenants").doc(profile.tenantId).get();
    const tenantData = tenantDoc.exists ? (tenantDoc.data() as Record<string, any>) : {};
    const maxConcurrentSessions =
      typeof tenantData?.limits?.maxConcurrentSessions === "number" &&
      tenantData.limits.maxConcurrentSessions >= 0
        ? tenantData.limits.maxConcurrentSessions
        : null;

    if (maxConcurrentSessions !== null) {
      const existingSessions = await adminDb
        .collection("recordingSessions")
        .where("tenantId", "==", profile.tenantId)
        .get();

      const openDraftCount = existingSessions.docs.filter((doc) => {
        const data = doc.data() as Record<string, unknown>;
        return (data.status || "draft") === "draft";
      }).length;

      if (openDraftCount >= maxConcurrentSessions) {
        return NextResponse.json(
          {
            error: `Session limit reached. Maximum open sessions allowed is ${maxConcurrentSessions}.`,
          },
          { status: 403 }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const sessionId = randomUUID();

    const sessionDoc = {
      id: sessionId,
      name: name.slice(0, 180),
      status: "draft" as SessionStatus,
      tenantId: profile.tenantId,
      ownerId: profile.uid,
      ownerEmail: typeof profile.email === "string" ? profile.email : null,
      ownerName: typeof profile.name === "string" ? profile.name : null,
      duration: 0,
      draftStoragePath: null,
      draftDownloadUrl: null,
      draftMimeType: null,
      draftFileSize: null,
      recordingId: null,
      lockOwnerId: null,
      lockOwnerName: null,
      lockOwnerEmail: null,
      lockPlatform: null,
      lockedAt: null,
      lockHeartbeatAt: null,
      lockExpiresAt: null,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await adminDb.collection("recordingSessions").doc(sessionId).set(sessionDoc);

    return NextResponse.json({ session: sessionDoc }, { status: 201 });
  } catch (error: any) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Create session error:", error);
    return NextResponse.json({ error: "Failed to create session" }, { status: 500 });
  }
}
