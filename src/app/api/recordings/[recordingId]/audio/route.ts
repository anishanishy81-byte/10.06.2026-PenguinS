import { NextRequest, NextResponse } from "next/server";
import { adminDb, getAdminStorage } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";

export const runtime = "nodejs";

const extensionToMime: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  opus: "audio/ogg",
};

const inferMimeFromPath = (path?: string | null) => {
  if (!path) return null;
  const clean = path.split("?")[0] || path;
  const match = /\.([a-zA-Z0-9]+)$/.exec(clean);
  if (!match) return null;
  return extensionToMime[match[1].toLowerCase()] || null;
};

const parseByteRange = (rangeHeader: string | null, totalSize: number) => {
  if (!rangeHeader || !rangeHeader.startsWith("bytes=")) {
    return null;
  }

  const raw = rangeHeader.replace("bytes=", "").trim();
  const [startRaw, endRaw] = raw.split("-");

  if (!startRaw && !endRaw) {
    return null;
  }

  let start = startRaw ? Number(startRaw) : NaN;
  let end = endRaw ? Number(endRaw) : NaN;

  if (!Number.isFinite(start) && Number.isFinite(end)) {
    const suffixLength = Math.max(0, Math.floor(end));
    if (suffixLength <= 0) return null;
    start = Math.max(0, totalSize - suffixLength);
    end = totalSize - 1;
  } else {
    if (!Number.isFinite(start)) {
      return null;
    }
    start = Math.max(0, Math.floor(start));
    if (!Number.isFinite(end)) {
      end = totalSize - 1;
    } else {
      end = Math.floor(end);
    }
  }

  if (start >= totalSize) {
    return { invalid: true as const };
  }

  end = Math.min(totalSize - 1, end);
  if (end < start) {
    return { invalid: true as const };
  }

  return { start, end };
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ recordingId: string }> }
) {
  try {
    const profile = await verifyAuth(request);
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const canViewRecordingsPage = hasPageAccess(
      profile.role,
      profile.permissions,
      "recordings"
    );
    if (profile.role !== "SUPERADMIN" && !canViewRecordingsPage) {
      return NextResponse.json(
        { error: "You do not have permission to view recordings." },
        { status: 403 }
      );
    }

    const { recordingId } = await params;
    const recordingSnap = await adminDb.collection("recordings").doc(recordingId).get();

    if (!recordingSnap.exists) {
      return NextResponse.json({ error: "Recording not found." }, { status: 404 });
    }

    const recording = recordingSnap.data() as Record<string, any>;

    if (
      profile.role !== "SUPERADMIN" &&
      profile.tenantId &&
      recording.tenantId !== profile.tenantId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const storagePath =
      typeof recording.storagePath === "string" ? recording.storagePath : null;

    if (!storagePath) {
      return NextResponse.json({ error: "No storage path available." }, { status: 404 });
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
      return NextResponse.json({ error: "Audio file missing." }, { status: 404 });
    }

    const [buffer] = await fileRef.download();
    const totalSize = buffer.length;

    const mimeType =
      (typeof recording.mimeType === "string" && recording.mimeType.trim()) ||
      inferMimeFromPath(storagePath) ||
      "audio/mpeg";

    const rangeHeader = request.headers.get("range");
    const range = parseByteRange(rangeHeader, totalSize);

    if ((range as any)?.invalid) {
      return new NextResponse(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${totalSize}`,
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
        },
      });
    }

    if (range && typeof range.start === "number" && typeof range.end === "number") {
      const chunk = buffer.subarray(range.start, range.end + 1);
      const chunkBody = new Uint8Array(chunk);
      return new NextResponse(chunkBody, {
        status: 206,
        headers: {
          "Content-Type": mimeType,
          "Content-Length": String(chunk.length),
          "Content-Range": `bytes ${range.start}-${range.end}/${totalSize}`,
          "Accept-Ranges": "bytes",
          "Content-Disposition": "inline",
          "Cache-Control": "no-store",
        },
      });
    }

    const fullBody = new Uint8Array(buffer);
    return new NextResponse(fullBody, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Length": String(totalSize),
        "Accept-Ranges": "bytes",
        "Content-Disposition": "inline",
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Recording audio stream error:", error);
    return NextResponse.json({ error: "Failed to stream recording audio" }, { status: 500 });
  }
}
