import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { adminDb } from "@/lib/firebase-admin";
import { getAdminStorage } from "@/lib/firebase-admin";
import { writeAuditLog } from "@/lib/audit";
import { parseBuffer } from "music-metadata";
import { createHash, randomUUID } from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import { mkdir, readFile, readdir, stat, unlink, writeFile } from "fs/promises";
import path from "path";
import os from "os";
import { createRequire } from "module";
import { hasFeatureAccess, hasPageAccess } from "@/lib/permissions";
import { notifyCompanyLimitIfNeeded } from "@/lib/company-limit-alerts";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const nodeRequire = createRequire(import.meta.url);
const TEMP_UPLOADS_DIR = path.join(os.tmpdir(), "penguin-scribe-uploads");
const TEMP_FILE_TTL_MS = 15 * 60 * 1000;
let lastTempCleanupAt = 0;
const MAX_CUSTOM_NAME_LENGTH = 180;
const VALID_RECORDING_ID_REGEX = /^[A-Za-z0-9_-]{6,128}$/;

const getOptionalUploadLimitBytes = () => {
  const raw = Number(process.env.MAX_AUDIO_UPLOAD_BYTES || "0");
  if (!Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  return Math.floor(raw);
};

const cleanupStaleTempUploads = async () => {
  const now = Date.now();
  if (now - lastTempCleanupAt < 5 * 60 * 1000) return;
  lastTempCleanupAt = now;

  try {
    await mkdir(TEMP_UPLOADS_DIR, { recursive: true });
    const files = await readdir(TEMP_UPLOADS_DIR);
    await Promise.all(
      files.map(async (fileName) => {
        const filePath = path.join(TEMP_UPLOADS_DIR, fileName);
        try {
          const fileStat = await stat(filePath);
          if (now - fileStat.mtimeMs > TEMP_FILE_TTL_MS) {
            await unlink(filePath).catch(() => {});
          }
        } catch {
          // ignore per-file cleanup errors
        }
      })
    );
  } catch {
    // ignore cleanup errors
  }
};

const getFfmpegStaticPath = () => {
  try {
    const mod = nodeRequire("ffmpeg-static");
    if (typeof mod === "string") {
      return mod;
    }
    if (mod && typeof mod.default === "string") {
      return mod.default;
    }
    return "";
  } catch {
    return "";
  }
};

const formatMinutesLabel = (minutes: number) => {
  const safeMinutes = Math.max(0, minutes);
  return `${safeMinutes} minute${safeMinutes === 1 ? "" : "s"}`;
};

const detectAudioContainer = (buffer: Buffer): string | null => {
  if (!buffer || buffer.length < 12) return null;

  const first4 = buffer.subarray(0, 4);
  const first4Hex = first4.toString("hex");
  const first4Ascii = first4.toString("ascii");

  if (first4Ascii === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WAVE") {
    return "wav";
  }
  if (first4Ascii === "OggS") return "ogg";
  if (first4Ascii === "fLaC") return "flac";
  if (first4Hex === "1a45dfa3") return "webm";
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") return "mp4";
  if (first4Ascii === "ID3") return "mp3";
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return "mp3";

  return null;
};

const readAudioDuration = async (
  audioBuffer: Buffer,
  mimeType: string,
  size: number
) => {
  try {
    const metadata = await parseBuffer(
      audioBuffer,
      {
        mimeType,
        size,
      },
      { duration: true }
    );

    if (typeof metadata.format.duration === "number" && metadata.format.duration > 0) {
      return metadata.format.duration;
    }
  } catch (error) {
    console.warn("Failed to read audio duration:", error);
  }

  return 0;
};

const trimSilenceWithFfmpeg = async (
  originalBuffer: Buffer,
  originalFileName: string
) => {
  const trimEnabled =
    (process.env.ENABLE_FFMPEG_SILENCE_TRIM || "true").toLowerCase() !== "false";

  if (!trimEnabled) {
    return {
      buffer: originalBuffer,
      fileName: originalFileName,
      mimeType: "audio/mpeg",
      trimmed: false,
    };
  }

  const configuredFfmpegPath = (process.env.FFMPEG_PATH || "").trim();
  const ffmpegStaticPath = getFfmpegStaticPath();
  const ffmpegCandidates = [configuredFfmpegPath, ffmpegStaticPath, "ffmpeg"].filter(
    Boolean
  );
  // Validate FFmpeg env vars — fall back to safe defaults if invalid
  const rawThresholdDb = Number(process.env.FFMPEG_SILENCE_THRESHOLD_DB || "-45");
  const silenceThresholdDb =
    !isNaN(rawThresholdDb) && rawThresholdDb >= -100 && rawThresholdDb <= 0
      ? rawThresholdDb
      : -45;
  const rawMinSilence = Number(process.env.FFMPEG_MIN_SILENCE_SECONDS || "0.8");
  const minSilenceSeconds =
    !isNaN(rawMinSilence) && rawMinSilence >= 0 && rawMinSilence <= 10
      ? rawMinSilence
      : 0.8;

  const uploadsDir = TEMP_UPLOADS_DIR;
  await cleanupStaleTempUploads();
  await mkdir(uploadsDir, { recursive: true });

  const inputExt = path.extname(originalFileName) || ".audio";
  const inputPath = path.join(uploadsDir, `${randomUUID()}${inputExt}`);
  const outputPath = path.join(uploadsDir, `${randomUUID()}-trimmed.wav`);

  try {
    await writeFile(inputPath, originalBuffer);

    const filter = `silenceremove=start_periods=1:start_duration=${minSilenceSeconds}:start_threshold=${silenceThresholdDb}dB:stop_periods=-1:stop_duration=${minSilenceSeconds}:stop_threshold=${silenceThresholdDb}dB`;

    const ffmpegArgs = [
      "-y",
      "-i",
      inputPath,
      "-af",
      filter,
      "-ar",
      "16000",
      "-ac",
      "1",
      outputPath,
    ];

    let lastExecutionError: any = null;
    let executed = false;

    for (const ffmpegPath of ffmpegCandidates) {
      try {
        const rawTimeout = Number(process.env.FFMPEG_TIMEOUT_MS || "120000");
        const ffmpegTimeout =
          !isNaN(rawTimeout) && rawTimeout >= 1000 && rawTimeout <= 600000
            ? rawTimeout
            : 120000;

        await execFileAsync(ffmpegPath, ffmpegArgs, {
          windowsHide: true,
          timeout: ffmpegTimeout,
          maxBuffer: 10 * 1024 * 1024,
        });
        executed = true;
        break;
      } catch (error: any) {
        lastExecutionError = error;
        const message = String(error?.message || "").toLowerCase();
        const commandMissing =
          error?.code === "ENOENT" ||
          message.includes("not recognized") ||
          message.includes("no such file or directory");

        if (!commandMissing) {
          throw error;
        }
      }
    }

    if (!executed) {
      throw lastExecutionError || new Error("FFmpeg executable not found");
    }

    const trimmedBuffer = await readFile(outputPath);
    if (!trimmedBuffer || trimmedBuffer.length === 0) {
      return {
        buffer: originalBuffer,
        fileName: originalFileName,
        mimeType: "audio/mpeg",
        trimmed: false,
      };
    }

    const trimmedName = `${path.basename(originalFileName, inputExt)}-trimmed.wav`;
    return {
      buffer: trimmedBuffer,
      fileName: trimmedName,
      mimeType: "audio/wav",
      trimmed: true,
    };
  } catch (error: any) {
    console.warn("FFmpeg silence trim failed; using original audio:", error?.message || error);
    return {
      buffer: originalBuffer,
      fileName: originalFileName,
      mimeType: "audio/mpeg",
      trimmed: false,
    };
  } finally {
    await unlink(inputPath).catch(() => {});
    await unlink(outputPath).catch(() => {});
  }
};

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (
      !hasFeatureAccess(profile.role, profile.permissions, "dashboardTranscribe")
    ) {
      return NextResponse.json(
        { error: "You do not have permission to transcribe audio." },
        { status: 403 }
      );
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
        {
          error:
            "Failed to parse upload form data. Please reselect the audio file and try again.",
        },
        { status: 400 }
      );
    }

    const file = formData.get("audio") as File | null;
    const rawRecordingId = formData.get("recordingId");
    const recordingId =
      typeof rawRecordingId === "string" && rawRecordingId.trim()
        ? rawRecordingId.trim()
        : null;
    const rawCustomName = formData.get("customName");
    const customName =
      typeof rawCustomName === "string" ? rawCustomName.trim() : "";

    if (customName.length > MAX_CUSTOM_NAME_LENGTH) {
      return NextResponse.json(
        { error: `Custom audio name exceeds ${MAX_CUSTOM_NAME_LENGTH} characters.` },
        { status: 400 }
      );
    }

    if (recordingId && !VALID_RECORDING_ID_REGEX.test(recordingId)) {
      return NextResponse.json(
        { error: "Invalid recording id format." },
        { status: 400 }
      );
    }

    if (!file && !recordingId) {
      return NextResponse.json(
        { error: "No audio file provided" },
        { status: 400 }
      );
    }

    let sourceBuffer: Buffer;
    let sourceFileName: string;
    let sourceMimeType: string;
    let sourceFileSize: number;
    let sourceKnownDurationSeconds: number | null = null;
    let sourceRecordingDocRef: FirebaseFirestore.DocumentReference | null = null;

    if (recordingId) {
      const recordingRef = adminDb.collection("recordings").doc(recordingId);
      const recordingSnapshot = await recordingRef.get();

      if (!recordingSnapshot.exists) {
        return NextResponse.json({ error: "Saved audio not found" }, { status: 404 });
      }

      const recording = recordingSnapshot.data() || {};
      const recordingTenantId = typeof recording.tenantId === "string" ? recording.tenantId : null;

      const canAccess =
        profile.role === "SUPERADMIN" ||
        (profile.tenantId && profile.tenantId === recordingTenantId);

      if (!canAccess) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      if (recording.transcribed === true) {
        return NextResponse.json(
          { error: "This saved audio has already been transcribed." },
          { status: 409 }
        );
      }

      if (!recording.storagePath || typeof recording.storagePath !== "string") {
        return NextResponse.json(
          { error: "Saved audio is missing storage path metadata." },
          { status: 400 }
        );
      }

      const storageBucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
      if (!storageBucketName) {
        return NextResponse.json(
          { error: "Storage is not configured." },
          { status: 500 }
        );
      }

      const storage = getAdminStorage();
      const bucket = storage.bucket(storageBucketName);
      const [downloadedBuffer] = await bucket.file(recording.storagePath).download();

      sourceBuffer = downloadedBuffer;
      sourceFileName =
        typeof recording.fileName === "string" && recording.fileName.trim()
          ? recording.fileName.trim()
          : `recording-${recordingId}.webm`;
      sourceMimeType =
        typeof recording.mimeType === "string" && recording.mimeType.trim()
          ? recording.mimeType
          : "audio/webm";
      sourceFileSize = downloadedBuffer.length;
      sourceKnownDurationSeconds =
        typeof recording.duration === "number" && recording.duration > 0
          ? recording.duration
          : null;
      sourceRecordingDocRef = recordingRef;
    } else {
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

      const allowedTypes = [
        "audio/mpeg",
        "audio/mp3",
        "audio/wav",
        "audio/webm",
        "audio/mp4",
        "audio/m4a",
        "audio/ogg",
        "audio/flac",
      ];

      if (!allowedTypes.includes(file.type) && !file.name.match(/\.(mp3|wav|webm|mp4|m4a|ogg|flac)$/i)) {
        return NextResponse.json(
          { error: "Unsupported audio format. Supported: mp3, wav, webm, mp4, m4a, ogg, flac" },
          { status: 400 }
        );
      }

      const bytes = await file.arrayBuffer();
      sourceBuffer = Buffer.from(bytes);
      const detectedFormat = detectAudioContainer(sourceBuffer);
      if (!detectedFormat) {
        // Some valid audio exports (mobile recorders/converters) do not expose
        // signatures we currently detect; keep processing if MIME/extension passed.
        console.warn("Audio signature not recognized; proceeding with MIME/extension validation", {
          fileName: file.name,
          mimeType: file.type || null,
          size: file.size,
        });
      }
      sourceFileName = file.name;
      sourceMimeType = file.type || "audio/mpeg";
      sourceFileSize = file.size;
    }

    const buffer = sourceBuffer;
    const audioHash = createHash("sha256").update(buffer).digest("hex");

    const metadataDuration = await readAudioDuration(
      buffer,
      sourceMimeType,
      sourceFileSize
    );
    const effectiveMetadataDuration =
      metadataDuration > 0
        ? metadataDuration
        : sourceKnownDurationSeconds !== null && sourceKnownDurationSeconds > 0
        ? sourceKnownDurationSeconds
        : 0;

    const tenantRef = adminDb.collection("tenants").doc(profile.tenantId);
    const tenantSnapshot = await tenantRef.get();
    if (!tenantSnapshot.exists) {
      throw new Error("Company not found");
    }

    const tenantData = tenantSnapshot.data() || {};
    if (tenantData.active === false) {
      throw new Error("Company is inactive");
    }

    const limits = tenantData.limits || {};
    const maxHours =
      typeof limits.maxTranscriptionHours === "number"
        ? limits.maxTranscriptionHours
        : null;
    const usage = tenantData.usage || {};
    const usedSecondsFromUsage =
      typeof usage.transcriptionSeconds === "number"
        ? usage.transcriptionSeconds
        : Math.round(
            (typeof usage.transcriptionHours === "number"
              ? usage.transcriptionHours
              : 0) * 3600
          );

    if (maxHours !== null) {
      const usedSeconds = usedSecondsFromUsage;

      const maxSeconds = Math.floor(maxHours * 3600);
      const remainingSeconds = Math.max(0, maxSeconds - usedSeconds);
      const usedHours = usedSeconds / 3600;

      if (remainingSeconds <= 0) {
        await notifyCompanyLimitIfNeeded({
          tenantId: profile.tenantId,
          tenantData: tenantData as Record<string, unknown>,
          feature: "transcriptionHours",
          currentValue: usedHours,
          limitValue: maxHours,
          actorName: profile.name || profile.email,
          actorEmail: profile.email,
          eventLabel: "Transcription hour limit exceeded. Upload blocked.",
        });
        throw new Error(
          `Transcription hour limit exceeded. This audio file has ${formatMinutesLabel(
            effectiveMetadataDuration > 0 ? Math.ceil(effectiveMetadataDuration / 60) : 0
          )}, and the company has only ${formatMinutesLabel(0)} left.`
        );
      }

      if (effectiveMetadataDuration <= 0) {
        throw new Error(
          `Unable to verify this audio duration against the company limit. The company has only ${formatMinutesLabel(
            Math.floor(remainingSeconds / 60)
          )} left.`
        );
      }

      if (effectiveMetadataDuration > remainingSeconds) {
        await notifyCompanyLimitIfNeeded({
          tenantId: profile.tenantId,
          tenantData: tenantData as Record<string, unknown>,
          feature: "transcriptionHours",
          currentValue: (usedSeconds + effectiveMetadataDuration) / 3600,
          limitValue: maxHours,
          actorName: profile.name || profile.email,
          actorEmail: profile.email,
          eventLabel: "Transcription hour limit exceeded by attempted file duration.",
        });
        throw new Error(
          `Transcription hour limit exceeded. This audio file has ${formatMinutesLabel(
            Math.ceil(effectiveMetadataDuration / 60)
          )}, and the company has only ${formatMinutesLabel(
            Math.floor(remainingSeconds / 60)
          )} left.`
        );
      }

      const duplicateSnapshot = await adminDb
        .collection("transcriptions")
        .where("tenantId", "==", profile.tenantId)
        .where("audioHash", "==", audioHash)
        .limit(1)
        .get();
      const duplicateDoc = duplicateSnapshot.docs[0];

      if (duplicateDoc) {
        const data = duplicateDoc.data();
        if (sourceRecordingDocRef) {
          await sourceRecordingDocRef.set(
            {
              transcribed: true,
              transcribedAt: new Date().toISOString(),
              transcriptionId: duplicateDoc.id,
            },
            { merge: true }
          );
        }
        return NextResponse.json({
          id: duplicateDoc.id,
          fileName: customName || data.fileName || sourceFileName,
          originalFileName: sourceFileName,
          text: data.text,
          duration: data.duration ?? null,
          language: data.language ?? "en",
          cached: true,
        });
      }
    }

    if (maxHours === null) {
      const duplicateSnapshot = await adminDb
        .collection("transcriptions")
        .where("audioHash", "==", audioHash)
        .limit(5)
        .get();

      const duplicateDoc = duplicateSnapshot.docs.find((doc) => {
        const data = doc.data();
        return data.tenantId === profile.tenantId;
      });

      if (duplicateDoc) {
        const data = duplicateDoc.data();
        if (sourceRecordingDocRef) {
          await sourceRecordingDocRef.set(
            {
              transcribed: true,
              transcribedAt: new Date().toISOString(),
              transcriptionId: duplicateDoc.id,
            },
            { merge: true }
          );
        }
        return NextResponse.json({
          id: duplicateDoc.id,
          fileName: customName || data.fileName || sourceFileName,
          originalFileName: sourceFileName,
          text: data.text,
          duration: data.duration ?? null,
          language: data.language ?? "en",
          cached: true,
        });
      }
    }

    const trimmedAudio = await trimSilenceWithFfmpeg(buffer, sourceFileName);
    const uploadDurationSeconds = await readAudioDuration(
      trimmedAudio.buffer,
      trimmedAudio.mimeType,
      trimmedAudio.buffer.length
    );

    const elevenLabsApiKey = process.env.ELEVENLABS_API_KEY;
    if (!elevenLabsApiKey) {
      throw new Error("ELEVENLABS_API_KEY is not configured");
    }

    // Transcribe with ElevenLabs
    const formDataFile = new FormData();
    formDataFile.append(
      "file",
      new Blob([new Uint8Array(trimmedAudio.buffer)], { type: trimmedAudio.mimeType }),
      trimmedAudio.fileName
    );
    formDataFile.append(
      "model_id",
      process.env.ELEVENLABS_TRANSCRIPTION_MODEL || "scribe_v2"
    );
    const forcedLanguage =
      (process.env.ELEVENLABS_TRANSCRIPTION_LANGUAGE || "en").trim() || "en";
    formDataFile.append("language_code", forcedLanguage);

    const timeoutMs = Number(process.env.TRANSCRIPTION_PROVIDER_TIMEOUT_MS || "120000");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const transcriptionResponse = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST",
      headers: {
        "xi-api-key": elevenLabsApiKey,
      },
      body: formDataFile,
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    if (!transcriptionResponse.ok) {
      throw new Error(`ElevenLabs API error: ${await transcriptionResponse.text()}`);
    }

    const transcription = await transcriptionResponse.json();
    const language = forcedLanguage;
    const transcriptionText =
      (typeof transcription.text === "string" && transcription.text) ||
      (typeof transcription.transcript === "string" && transcription.transcript) ||
      (typeof transcription.transcription === "string" && transcription.transcription) ||
      "";

    if (!transcriptionText.trim()) {
      throw new Error("ElevenLabs returned an empty transcription");
    }

    const providerDurationSeconds =
      typeof transcription.audio_duration_seconds === "number" &&
      transcription.audio_duration_seconds > 0
        ? transcription.audio_duration_seconds
        : typeof transcription.duration === "number" && transcription.duration > 0
        ? transcription.duration
        : 0;

    const originalDurationSeconds =
      effectiveMetadataDuration > 0 ? effectiveMetadataDuration : providerDurationSeconds;
    const trimmedDurationSeconds =
      uploadDurationSeconds > 0
        ? uploadDurationSeconds
        : providerDurationSeconds > 0
        ? providerDurationSeconds
        : originalDurationSeconds;

    const storedDuration = originalDurationSeconds > 0 ? originalDurationSeconds : null;
    const storedTrimmedDuration =
      trimmedDurationSeconds > 0 ? trimmedDurationSeconds : storedDuration;
    const durationHours = originalDurationSeconds / 3600;
    const actorEmail = typeof profile.email === "string" ? profile.email : null;
    const actorName = typeof profile.name === "string" ? profile.name : null;

    const transcriptionRef = adminDb.collection("transcriptions").doc();
    const storedFileName = customName ? customName : sourceFileName;

    await adminDb.runTransaction(async (tx) => {
      const tenantSnapshot = await tx.get(tenantRef);

      if (!tenantSnapshot.exists) {
        throw new Error("Company not found");
      }

      const tenantData = tenantSnapshot.data() || {};
      if (tenantData.active === false) {
        throw new Error("Company is inactive");
      }
      const limits = tenantData.limits || {};
      const usage = tenantData.usage || {};
      const usageLifetime =
        typeof tenantData.usageLifetime === "object" && tenantData.usageLifetime !== null
          ? (tenantData.usageLifetime as Record<string, unknown>)
          : {};
      const currentHours =
        typeof usage.transcriptionHours === "number"
          ? usage.transcriptionHours
          : 0;
      const maxHours =
        typeof limits.maxTranscriptionHours === "number"
          ? limits.maxTranscriptionHours
          : null;

      if (maxHours !== null) {
        if (originalDurationSeconds > 0 && currentHours + durationHours > maxHours) {
          throw new Error("Transcription hour limit reached");
        }
        if (originalDurationSeconds <= 0 && currentHours >= maxHours) {
          throw new Error("Transcription hour limit reached");
        }
      }

      tx.set(transcriptionRef, {
        fileName: storedFileName,
        originalFileName: sourceFileName,
        text: transcriptionText,
        duration: storedDuration,
        originalDuration: storedDuration,
        trimmedDuration: storedTrimmedDuration,
        language,
        audioHash,
        userId: profile.uid,
        userName: actorName,
        userEmail: actorEmail,
        tenantId: profile.tenantId,
        transcriptionMode: "BATCH",
        sendForFormatting: true,
        realtimeSessionOpen: false,
        createdAt: new Date().toISOString(),
      });

      if (originalDurationSeconds > 0) {
        tx.set(
          tenantRef,
          {
            usage: {
              transcriptionHours: currentHours + durationHours,
              transcriptionSeconds:
                (typeof usage.transcriptionSeconds === "number"
                  ? usage.transcriptionSeconds
                  : Math.round(currentHours * 3600)) + Math.round(originalDurationSeconds),
              transcriptionCount:
                (typeof usage.transcriptionCount === "number"
                  ? usage.transcriptionCount
                  : 0) + 1,
            },
            usageLifetime: {
              totalTranscriptionCount:
                (typeof usageLifetime.totalTranscriptionCount === "number"
                  ? usageLifetime.totalTranscriptionCount
                  : typeof usageLifetime.transcriptionCount === "number"
                  ? usageLifetime.transcriptionCount
                  : 0) + 1,
              transcriptionCount:
                (typeof usageLifetime.transcriptionCount === "number"
                  ? usageLifetime.transcriptionCount
                  : 0) + 1,
            },
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      } else {
        tx.set(
          tenantRef,
          {
            usage: {
              transcriptionCount:
                (typeof usage.transcriptionCount === "number"
                  ? usage.transcriptionCount
                  : 0) + 1,
            },
            usageLifetime: {
              totalTranscriptionCount:
                (typeof usageLifetime.totalTranscriptionCount === "number"
                  ? usageLifetime.totalTranscriptionCount
                  : typeof usageLifetime.transcriptionCount === "number"
                  ? usageLifetime.transcriptionCount
                  : 0) + 1,
              transcriptionCount:
                (typeof usageLifetime.transcriptionCount === "number"
                  ? usageLifetime.transcriptionCount
                  : 0) + 1,
            },
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      }
    });

    await writeAuditLog({
      action: "transcription.create",
      actor: {
        id: profile.uid,
        email: actorEmail,
        name: actorName,
        role: profile.role,
      },
      tenantId: profile.tenantId,
      target: {
        type: "transcription",
        id: transcriptionRef.id,
        label: storedFileName,
      },
      metadata: {
        durationSeconds: originalDurationSeconds,
        originalDurationSeconds,
        trimmedDurationSeconds,
        language,
        originalFileName: sourceFileName,
        storedFileName,
        silenceTrimApplied: trimmedAudio.trimmed,
        sourceRecordingId: recordingId,
      },
    });

    if (sourceRecordingDocRef) {
      await sourceRecordingDocRef.set(
        {
          transcribed: true,
          transcribedAt: new Date().toISOString(),
          transcriptionId: transcriptionRef.id,
        },
        { merge: true }
      );
    }

    if (maxHours !== null && originalDurationSeconds > 0) {
      const limits = tenantData.limits || {};
      const usage = tenantData.usage || {};
      const currentHours =
        typeof usage.transcriptionHours === "number"
          ? usage.transcriptionHours
          : 0;
      const maxTranscriptionHours =
        typeof limits.maxTranscriptionHours === "number"
          ? limits.maxTranscriptionHours
          : null;

      await notifyCompanyLimitIfNeeded({
        tenantId: profile.tenantId,
        tenantData: tenantData as Record<string, unknown>,
        feature: "transcriptionHours",
        currentValue: currentHours + durationHours,
        limitValue: maxTranscriptionHours,
        actorName: profile.name || profile.email,
        actorEmail: profile.email,
        eventLabel: "Transcription hour usage updated",
      });
    }

    return NextResponse.json({
      id: transcriptionRef.id,
      fileName: storedFileName,
      originalFileName: sourceFileName,
      text: transcriptionText,
      duration: storedDuration,
      language,
    });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Transcription error:", error);
    if (error?.message === "Company is inactive") {
      return NextResponse.json(
        { error: "Company is inactive" },
        { status: 403 }
      );
    }
    if (error?.message === "Transcription hour limit reached") {
      return NextResponse.json(
        { error: "Transcription hour limit reached for this company" },
        { status: 403 }
      );
    }
    if (
      typeof error?.message === "string" &&
      (error.message.startsWith("Transcription hour limit exceeded.") ||
        error.message.startsWith("Unable to verify this audio duration"))
    ) {
      return NextResponse.json(
        { error: "Transcription hour limit exceeded for this audio" },
        { status: 403 }
      );
    }
    if (error?.name === "AbortError") {
      return NextResponse.json(
        { error: "Transcription request timed out. No automatic retry was performed." },
        { status: 504 }
      );
    }
    return NextResponse.json(
      { error: "Transcription failed" },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    const url = new URL(request.url);
    const requestedLimit = Number(url.searchParams.get("limit"));
    const limit = Math.min(
      Math.max(Number.isFinite(requestedLimit) ? requestedLimit : 100, 1),
      300
    );
    const cursor = (url.searchParams.get("cursor") || "").trim();

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let query: FirebaseFirestore.Query = adminDb.collection("transcriptions");
    const canViewTenantTranscriptions = hasPageAccess(
      profile.role,
      profile.permissions,
      "transcriptions"
    );

    if (profile.role === "SUPERADMIN") {
      // Superadmin can see all transcriptions
    } else if (profile.tenantId) {
      query = query.where("tenantId", "==", profile.tenantId);
      if (profile.role === "USER" && !canViewTenantTranscriptions) {
        query = query.where("userId", "==", profile.uid);
      }
    } else {
      return NextResponse.json({ transcriptions: [] });
    }

    let pagedQuery = query.orderBy("createdAt", "desc");
    if (cursor) {
      pagedQuery = pagedQuery.startAfter(cursor);
    }
    const snapshot = await pagedQuery.limit(limit + 1).get();

    const hasMore = snapshot.docs.length > limit;
    const docs = hasMore ? snapshot.docs.slice(0, limit) : snapshot.docs;

    const transcriptions = docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        fileName: data.fileName,
        originalFileName: data.originalFileName || null,
        text: data.text,
        formattedText: data.formattedText || null,
        formattedTextOriginal: data.formattedTextOriginal || null,
        formattingVersion:
          typeof data.formattingVersion === "number" ? data.formattingVersion : null,
        formattedAt: data.formattedAt || null,
        formattingPrompt:
          data?.formattingPrompt && typeof data.formattingPrompt === "object"
            ? {
                id:
                  typeof data.formattingPrompt.id === "string"
                    ? data.formattingPrompt.id
                    : null,
                name:
                  typeof data.formattingPrompt.name === "string"
                    ? data.formattingPrompt.name
                    : null,
              }
            : null,
        transcriptionMode:
          data.transcriptionMode === "REALTIME" ? "REALTIME" : "BATCH",
        sendForFormatting: data.sendForFormatting !== false,
        realtimeSessionOpen: data.realtimeSessionOpen === true,
        duration: data.duration,
        language: data.language,
        createdAt: data.createdAt,
        user: {
          name: data.userName,
          email: data.userEmail,
        },
      };
    });

    const nextCursor =
      hasMore && transcriptions.length > 0
        ? transcriptions[transcriptions.length - 1].createdAt || null
        : null;

    return NextResponse.json({ transcriptions, nextCursor, hasMore });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Error fetching transcriptions:", error);
    
    // If index is missing, return empty array instead of error
    if (error.code === 9 || error.details?.includes("requires an index")) {
      console.warn("Firestore index not yet created. Create the composite index in Firebase Console.");
      return NextResponse.json({ transcriptions: [] });
    }
    
    return NextResponse.json(
      { error: "Failed to fetch transcriptions" },
      { status: 500 }
    );
  }
}
