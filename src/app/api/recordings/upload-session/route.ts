import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { getAdminStorage, adminDb } from "@/lib/firebase-admin";
import { hasFeatureAccess, hasPageAccess } from "@/lib/permissions";

export const runtime = "nodejs";

const getOptionalUploadLimitBytes = () => {
  const raw = Number(process.env.MAX_AUDIO_UPLOAD_BYTES || "0");
  if (!Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  return Math.floor(raw);
};

const mimeToExt: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
};

const sanitizeFileName = (value: unknown) => {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().slice(0, 180);
};

const getUploadUrlTtlMs = () => {
  const raw = Number(process.env.RECORDING_UPLOAD_URL_TTL_MS || "21600000");
  if (!Number.isFinite(raw) || raw <= 0) {
    return 6 * 60 * 60 * 1000;
  }
  return Math.max(15 * 60 * 1000, Math.floor(raw));
};

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const canUploadFromDashboard = hasFeatureAccess(
      profile.role,
      profile.permissions,
      "dashboardUploadAudio"
    );
    const canAccessSessions = hasPageAccess(
      profile.role,
      profile.permissions,
      "sessions"
    );
    const isMachineContext = typeof profile.machineId === "string";

    if (!canUploadFromDashboard && !canAccessSessions && !isMachineContext) {
      return NextResponse.json(
        { error: "You do not have permission to upload audio." },
        { status: 403 }
      );
    }

    if (!profile.tenantId) {
      return NextResponse.json(
        { error: "No tenant assigned. Contact your administrator." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const fileName = sanitizeFileName((body as any).fileName);
    const mimeType =
      typeof (body as any).mimeType === "string" && (body as any).mimeType.trim()
        ? (body as any).mimeType.trim()
        : "application/octet-stream";
    const fileSize =
      typeof (body as any).fileSize === "number" && Number.isFinite((body as any).fileSize)
        ? Math.max(0, Math.floor((body as any).fileSize))
        : 0;
    const durationSeconds =
      typeof (body as any).duration === "number" && Number.isFinite((body as any).duration)
        ? Math.max(0, Number((body as any).duration))
        : 0;

    if (fileSize <= 0) {
      return NextResponse.json(
        { error: "Invalid file size." },
        { status: 400 }
      );
    }

    const maxUploadBytes = getOptionalUploadLimitBytes();
    if (maxUploadBytes !== null && fileSize > maxUploadBytes) {
      const maxUploadMb = Math.max(1, Math.round(maxUploadBytes / (1024 * 1024)));
      return NextResponse.json(
        { error: `File is too large. Max size is ${maxUploadMb} MB.` },
        { status: 413 }
      );
    }

    const storageBucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    if (!storageBucketName) {
      return NextResponse.json(
        { error: "Storage not configured. Contact administrator." },
        { status: 500 }
      );
    }

    const ext = mimeToExt[mimeType] || "webm";
    const storageFileName = `${randomUUID()}.${ext}`;
    const storagePath = `recordings/${profile.tenantId}/${profile.uid}/${storageFileName}`;

    const storage = getAdminStorage();
    const bucket = storage.bucket(storageBucketName);
    const fileRef = bucket.file(storagePath);
    const uploadUrlTtlMs = getUploadUrlTtlMs();

    const [uploadUrl] = await fileRef.getSignedUrl({
      version: "v4",
      action: "write",
      expires: Date.now() + uploadUrlTtlMs,
      contentType: mimeType,
    });

    const [downloadUrl] = await fileRef.getSignedUrl({
      action: "read" as const,
      expires: Date.now() + 1000 * 60 * 60 * 24,
    });

    const recordingId = randomUUID();
    const nowIso = new Date().toISOString();
    const actorEmail = typeof profile.email === "string" ? profile.email : null;
    const actorName = typeof profile.name === "string" ? profile.name : null;

    const recordingDoc = {
      id: recordingId,
      fileName: fileName || `Recording ${new Date().toLocaleString()}`,
      storagePath,
      downloadUrl,
      mimeType,
      fileSize,
      duration: durationSeconds,
      userId: profile.uid,
      userEmail: actorEmail,
      userName: actorName,
      tenantId: profile.tenantId,
      transcribed: false,
      transcribedAt: null,
      transcriptionId: null,
      createdAt: nowIso,
      uploadStatus: "pending",
      uploadSessionExpiresAt: new Date(Date.now() + uploadUrlTtlMs).toISOString(),
    };

    await adminDb.collection("recordings").doc(recordingId).set(recordingDoc);

    return NextResponse.json({
      recordingId,
      uploadUrl,
      method: "PUT",
      headers: {
        "Content-Type": mimeType,
      },
      recording: recordingDoc,
    });
  } catch (error: any) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Create upload session error:", error);
    return NextResponse.json(
      { error: "Failed to initialize upload" },
      { status: 500 }
    );
  }
}
