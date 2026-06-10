import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import { adminDb, getAdminStorage } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import {
  acquireSessionLock,
  ensureSessionLockOwned,
  lockConflictPayload,
  SessionLockConflictError,
} from "@/lib/session-lock";

export const runtime = "nodejs";
export const maxDuration = 300;

const canAccessSessions = (profile: any) =>
  hasPageAccess(profile.role, profile.permissions, "sessions") ||
  typeof profile.machineId === "string";

const extFromMime = (mimeType: string) => {
  if (mimeType.includes("wav")) return "wav";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "mp3";
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "m4a";
  return "webm";
};

const normalizeAudioMimeType = (value: unknown) => {
  if (typeof value !== "string") {
    return "audio/wav";
  }

  const trimmed = value.trim();
  if (!trimmed.toLowerCase().startsWith("audio/")) {
    return "audio/wav";
  }

  return trimmed;
};

const parsePositiveInt = (value: string | null | undefined) => {
  const n = Number(value ?? "0");
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n));
};

const persistDraftMetadata = async ({
  sessionRef,
  fileRef,
  mimeType,
  profile,
  sessionId,
  storagePath,
  draftFileSize,
  duration,
}: {
  sessionRef: FirebaseFirestore.DocumentReference<FirebaseFirestore.DocumentData>;
  fileRef: any;
  mimeType: string;
  profile: any;
  sessionId: string;
  storagePath: string;
  draftFileSize: number;
  duration: number;
}) => {
  const [downloadUrl] = await fileRef.getSignedUrl({
    action: "read" as const,
    expires: Date.now() + 1000 * 60 * 60 * 24,
  });

  await sessionRef.set(
    {
      draftStoragePath: storagePath,
      draftDownloadUrl: downloadUrl,
      draftMimeType: mimeType,
      draftFileSize,
      duration,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return {
    draftDownloadUrl: downloadUrl,
    draftFileSize,
  };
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
    const sessionRef = adminDb.collection("recordingSessions").doc(sessionId);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const sessionData = sessionSnap.data() as Record<string, any>;
    if (sessionData.tenantId !== profile.tenantId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const storagePath =
      typeof sessionData.draftStoragePath === "string" ? sessionData.draftStoragePath.trim() : "";
    if (!storagePath) {
      return NextResponse.json({ error: "No draft audio available" }, { status: 404 });
    }

    const storageBucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    if (!storageBucketName) {
      return NextResponse.json(
        { error: "Storage not configured. Contact administrator." },
        { status: 500 }
      );
    }

    const storage = getAdminStorage();
    const bucket = storage.bucket(storageBucketName);
    const fileRef = bucket.file(storagePath);
    const [exists] = await fileRef.exists();
    if (!exists) {
      return NextResponse.json({ error: "Draft audio not found" }, { status: 404 });
    }

    const [buffer] = await fileRef.download();
    const body = new Uint8Array(buffer);
    const mimeType =
      (typeof sessionData.draftMimeType === "string" && sessionData.draftMimeType.trim()) ||
      "audio/wav";

    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Get session draft audio error:", error);
    return NextResponse.json({ error: "Failed to load draft audio" }, { status: 500 });
  }
}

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

    if (sessionData.status === "completed") {
      return NextResponse.json({ error: "Session already completed" }, { status: 400 });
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

    const storageBucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    if (!storageBucketName) {
      return NextResponse.json(
        { error: "Storage not configured. Contact administrator." },
        { status: 500 }
      );
    }

    const storage = getAdminStorage();
    const bucket = storage.bucket(storageBucketName);

    const transport = request.nextUrl.searchParams.get("transport");
    if (transport === "direct-init") {
      const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const mimeType = normalizeAudioMimeType(payload?.mimeType);
      const ext = extFromMime(mimeType);
      const storagePath = `sessions/${profile.tenantId}/${profile.uid}/${sessionId}-${randomUUID()}.${ext}`;
      const fileRef = bucket.file(storagePath);

      const [uploadUrl] = await fileRef.getSignedUrl({
        version: "v4",
        action: "write",
        expires: Date.now() + 1000 * 60 * 20,
        contentType: mimeType,
      } as any);

      return NextResponse.json({
        uploadUrl,
        storagePath,
        mimeType,
      });
    }

    if (transport === "direct-complete") {
      const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const storagePath =
        typeof payload?.storagePath === "string" ? payload.storagePath.trim() : "";
      const expectedPrefix = `sessions/${profile.tenantId}/${profile.uid}/`;
      if (!storagePath || !storagePath.startsWith(expectedPrefix)) {
        return NextResponse.json({ error: "Invalid storage path" }, { status: 400 });
      }

      const fileRef = bucket.file(storagePath);
      const [exists] = await fileRef.exists();
      if (!exists) {
        return NextResponse.json({ error: "Uploaded draft not found" }, { status: 404 });
      }

      const [metadata] = await fileRef.getMetadata();
      const metadataSize = Number(metadata?.size || 0);
      const draftFileSize = Number.isFinite(metadataSize) && metadataSize > 0
        ? Math.round(metadataSize)
        : 0;
      const metadataMimeType =
        typeof metadata?.contentType === "string" ? metadata.contentType.trim() : "";
      const mimeType = normalizeAudioMimeType(payload?.mimeType || metadataMimeType);
      const duration = parsePositiveInt(
        typeof payload?.duration === "number"
          ? String(payload.duration)
          : typeof payload?.duration === "string"
          ? payload.duration
          : null
      );

      const persisted = await persistDraftMetadata({
        sessionRef,
        fileRef,
        mimeType,
        profile,
        sessionId,
        storagePath,
        draftFileSize,
        duration,
      });

      return NextResponse.json({
        message: "Draft audio saved",
        draftStoragePath: storagePath,
        draftDownloadUrl: persisted.draftDownloadUrl,
        draftMimeType: mimeType,
        draftFileSize: persisted.draftFileSize,
      });
    }

    if (transport === "stream") {
      const mimeType = request.headers.get("content-type")?.trim() || "audio/webm";
      if (!mimeType.toLowerCase().startsWith("audio/")) {
        return NextResponse.json({ error: "Unsupported audio content type" }, { status: 400 });
      }

      if (!request.body) {
        return NextResponse.json({ error: "No audio stream provided" }, { status: 400 });
      }

      const ext = extFromMime(mimeType);
      const storagePath = `sessions/${profile.tenantId}/${profile.uid}/${sessionId}-${randomUUID()}.${ext}`;
      const fileRef = bucket.file(storagePath);

      const nodeReadable = Readable.fromWeb(request.body as any);
      const writeStream = fileRef.createWriteStream({
        metadata: {
          contentType: mimeType,
          metadata: {
            uploadedBy: profile.uid,
            tenantId: profile.tenantId,
            sessionId,
          },
        },
        resumable: true,
      });

      let totalBytes = 0;
      const counter = new Transform({
        transform(chunk, _encoding, callback) {
          totalBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
          callback(null, chunk);
        },
      });

      await pipeline(nodeReadable, counter, writeStream);

      const duration = parsePositiveInt(
        request.headers.get("x-audio-duration") || request.nextUrl.searchParams.get("duration")
      );
      const persisted = await persistDraftMetadata({
        sessionRef,
        fileRef,
        mimeType,
        profile,
        sessionId,
        storagePath,
        draftFileSize: totalBytes,
        duration,
      });

      return NextResponse.json({
        message: "Draft audio saved",
        draftStoragePath: storagePath,
        draftDownloadUrl: persisted.draftDownloadUrl,
        draftMimeType: mimeType,
        draftFileSize: persisted.draftFileSize,
      });
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
    }

    const file = formData.get("audio") as File | null;
    const durationRaw = formData.get("duration");

    if (!file) {
      return NextResponse.json({ error: "No audio file provided" }, { status: 400 });
    }

    const duration = parsePositiveInt(typeof durationRaw === "string" ? durationRaw : null);

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const mimeType = file.type || "audio/webm";
    const ext = extFromMime(mimeType);
    const storagePath = `sessions/${profile.tenantId}/${profile.uid}/${sessionId}-${randomUUID()}.${ext}`;
    const fileRef = bucket.file(storagePath);

    await fileRef.save(buffer, {
      metadata: {
        contentType: mimeType,
        metadata: {
          uploadedBy: profile.uid,
          tenantId: profile.tenantId,
          sessionId,
        },
      },
    });

    const persisted = await persistDraftMetadata({
      sessionRef,
      fileRef,
      mimeType,
      profile,
      sessionId,
      storagePath,
      draftFileSize: buffer.length,
      duration,
    });

    return NextResponse.json({
      message: "Draft audio saved",
      draftStoragePath: storagePath,
      draftDownloadUrl: persisted.draftDownloadUrl,
      draftMimeType: mimeType,
      draftFileSize: persisted.draftFileSize,
    });
  } catch (error: any) {
    if (error instanceof SessionLockConflictError) {
      return NextResponse.json(lockConflictPayload(error), { status: error.statusCode });
    }
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Save session draft audio error:", error);
    return NextResponse.json({ error: "Failed to save draft audio" }, { status: 500 });
  }
}
