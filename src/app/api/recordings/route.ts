import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { adminDb } from "@/lib/firebase-admin";
import { getAdminStorage } from "@/lib/firebase-admin";
import { randomUUID } from "crypto";
import { hasFeatureAccess, hasPageAccess } from "@/lib/permissions";

export const runtime = "nodejs";

const getOptionalUploadLimitBytes = () => {
  const raw = Number(process.env.MAX_AUDIO_UPLOAD_BYTES || "0");
  if (!Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  return Math.floor(raw);
};

const chunkArray = <T,>(items: T[], chunkSize: number) => {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
};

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

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!profile.tenantId) {
      return NextResponse.json(
        { error: "No tenant assigned. Contact your administrator." },
        { status: 403 }
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Failed to parse form data." },
        { status: 400 }
      );
    }

    const file = formData.get("audio") as File | null;
    const rawName = formData.get("name");
    const rawDuration = formData.get("duration");

    if (!file) {
      return NextResponse.json(
        { error: "No audio file provided" },
        { status: 400 }
      );
    }

    const maxUploadBytes = getOptionalUploadLimitBytes();
    if (
      maxUploadBytes !== null &&
      typeof file.size === "number" &&
      file.size > maxUploadBytes
    ) {
      const maxUploadMb = Math.max(1, Math.round(maxUploadBytes / (1024 * 1024)));
      return NextResponse.json(
        { error: `File is too large. Max size is ${maxUploadMb} MB.` },
        { status: 413 }
      );
    }

    const fileName =
      typeof rawName === "string" && rawName.trim()
        ? rawName.trim()
        : `Recording ${new Date().toLocaleString()}`;
    const actorEmail = typeof profile.email === "string" ? profile.email : null;
    const actorName = typeof profile.name === "string" ? profile.name : null;

    const durationSeconds =
      typeof rawDuration === "string" ? parseFloat(rawDuration) || 0 : 0;

    // Determine file extension from MIME type
    const mimeToExt: Record<string, string> = {
      "audio/webm": "webm",
      "audio/ogg": "ogg",
      "audio/mp4": "mp4",
      "audio/mpeg": "mp3",
      "audio/wav": "wav",
      "audio/x-wav": "wav",
    };

    const ext = mimeToExt[file.type] || "webm";
    const storageFileName = `${randomUUID()}.${ext}`;
    const storagePath = `recordings/${profile.tenantId}/${profile.uid}/${storageFileName}`;

    // Upload to Firebase Storage
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const storageBucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    if (!storageBucketName) {
      console.error("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET env var is not set");
      return NextResponse.json(
        { error: "Storage not configured. Contact administrator." },
        { status: 500 }
      );
    }

    const storage = getAdminStorage();
    const bucket = storage.bucket(storageBucketName);
    const fileRef = bucket.file(storagePath);

    await fileRef.save(buffer, {
      metadata: {
        contentType: file.type || "audio/webm",
        metadata: {
          uploadedBy: profile.uid,
          tenantId: profile.tenantId,
          originalName: fileName,
        },
      },
    });

    // Generate a signed URL (24h expiry) — files are NEVER made publicly accessible
    const [downloadUrl] = await fileRef.getSignedUrl({
      action: "read" as const,
      expires: Date.now() + 1000 * 60 * 60 * 24, // 24 hours
    });

    // Save metadata to Firestore
    const recordingId = randomUUID();
    const recordingDoc = {
      id: recordingId,
      fileName,
      storagePath,
      downloadUrl,
      mimeType: file.type || "audio/webm",
      fileSize: buffer.length,
      duration: durationSeconds,
      userId: profile.uid,
      userEmail: actorEmail,
      userName: actorName,
      tenantId: profile.tenantId,
      transcribed: false,
      transcribedAt: null,
      transcriptionId: null,
      createdAt: new Date().toISOString(),
    };

    await adminDb
      .collection("recordings")
      .doc(recordingId)
      .set(recordingDoc);

    return NextResponse.json({
      message: "Recording saved successfully",
      recording: recordingDoc,
    });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Save recording error:", error);
    return NextResponse.json(
      { error: "Failed to save recording" },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    const url = new URL(request.url);
    const availableOnly = url.searchParams.get("availableOnly") === "true";

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const canViewRecordingsPage = hasPageAccess(
      profile.role,
      profile.permissions,
      "recordings"
    );
    const canSelectSavedAudioFromDashboard = hasFeatureAccess(
      profile.role,
      profile.permissions,
      "dashboardSelectSavedAudio"
    );

    if (
      profile.role !== "SUPERADMIN" &&
      !canViewRecordingsPage &&
      !(availableOnly && canSelectSavedAudioFromDashboard)
    ) {
      return NextResponse.json(
        { error: "You do not have permission to view recordings." },
        { status: 403 }
      );
    }

    const baseCollection = adminDb.collection("recordings");
    let snapshot: FirebaseFirestore.QuerySnapshot;

    const isIndexError = (error: any) => {
      const details = String(error?.details || "").toLowerCase();
      const message = String(error?.message || "").toLowerCase();
      return error?.code === 9 || details.includes("requires an index") || message.includes("requires an index");
    };

    if (profile.role === "SUPERADMIN") {
      snapshot = await baseCollection
        .orderBy("createdAt", "desc")
        .get();
    } else if (profile.tenantId) {
      try {
        snapshot = await baseCollection
          .where("tenantId", "==", profile.tenantId)
          .orderBy("createdAt", "desc")
          .get();
      } catch (error: any) {
        if (!isIndexError(error)) {
          throw error;
        }
        snapshot = await baseCollection
          .where("tenantId", "==", profile.tenantId)
          .get();
      }
    } else {
      snapshot = await baseCollection
        .where("userId", "==", profile.uid)
        .orderBy("createdAt", "desc")
        .get();
    }

    const recordings = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    const sortedRecordings = recordings.sort((a: any, b: any) => {
      const aCreatedAt = typeof a.createdAt === "string" ? a.createdAt : "";
      const bCreatedAt = typeof b.createdAt === "string" ? b.createdAt : "";
      return bCreatedAt.localeCompare(aCreatedAt);
    });

    const filteredRecordings = availableOnly
      ? sortedRecordings.filter((recording: any) => recording.transcribed !== true)
      : sortedRecordings;

    const finalRecordings = filteredRecordings;

    const transcriptionIds = Array.from(
      new Set(
        finalRecordings
          .map((recording: any) =>
            typeof recording.transcriptionId === "string"
              ? recording.transcriptionId
              : ""
          )
          .filter(Boolean)
      )
    );

    const transcriptionMap = new Map<string, Record<string, any>>();
    const transcriptionChunks = chunkArray(transcriptionIds, 200);
    for (const idChunk of transcriptionChunks) {
      const refs = idChunk.map((transcriptionId) =>
        adminDb.collection("transcriptions").doc(transcriptionId)
      );
      const docs = await adminDb.getAll(...refs);
      for (const doc of docs) {
        if (doc.exists) {
          transcriptionMap.set(doc.id, doc.data() || {});
        }
      }
    }

    const playbackUrls = await Promise.all(
      finalRecordings.map((rec: any) =>
        getFreshReadUrl(typeof rec.storagePath === "string" ? rec.storagePath : null)
      )
    );

    const enrichedRecordings = finalRecordings.map((rec: any, index: number) => {
      const playbackUrl =
        playbackUrls[index] ||
        (typeof rec.downloadUrl === "string" ? rec.downloadUrl : null);
      const transcriptionId =
        typeof rec.transcriptionId === "string" ? rec.transcriptionId : null;

      if (transcriptionId && transcriptionMap.has(transcriptionId)) {
        const tData = transcriptionMap.get(transcriptionId)!;
        return {
          ...rec,
          playbackUrl,
          transcriptionText: tData.text || null,
          transcriptionFileName: tData.fileName || null,
          transcriptionLanguage: tData.language || null,
          transcriptionDuration: tData.duration || null,
          transcriberName: tData.userName || null,
          transcriberEmail: tData.userEmail || null,
          transcribedAt: tData.createdAt || rec.transcribedAt || null,
        };
      }

      return {
        ...rec,
        playbackUrl,
      };
    });

    return NextResponse.json({ recordings: enrichedRecordings });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Fetch recordings error:", error);
    return NextResponse.json(
      { error: "Failed to fetch recordings" },
      { status: 500 }
    );
  }
}
