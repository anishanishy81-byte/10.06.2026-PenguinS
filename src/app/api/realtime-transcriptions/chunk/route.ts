import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import { parseBuffer } from "music-metadata";

export const runtime = "nodejs";

const FRIENDLY_CHUNK_ERROR = "Unable to transcribe this audio chunk right now. Please try again.";

const readAudioDuration = async (audioBuffer: Buffer, mimeType: string, size: number) => {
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
  } catch {
    // Duration parsing is best-effort for chunk uploads.
  }

  return 0;
};

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!hasPageAccess(profile.role, profile.permissions, "sessions")) {
      return NextResponse.json(
        { error: "You do not have access to realtime transcription." },
        { status: 403 }
      );
    }

    const elevenLabsApiKey = process.env.ELEVENLABS_API_KEY;
    if (!elevenLabsApiKey) {
      return NextResponse.json(
        { error: "Realtime transcription is temporarily unavailable." },
        { status: 500 }
      );
    }

    const form = await request.formData();
    const chunk = form.get("audio") as File | null;

    if (!(chunk instanceof File)) {
      return NextResponse.json({ error: "Missing audio chunk" }, { status: 400 });
    }

    const buffer = Buffer.from(await chunk.arrayBuffer());
    if (!buffer.length) {
      return NextResponse.json({ text: "", durationSeconds: 0 });
    }

    const mimeType = chunk.type || "audio/webm";
    const durationSeconds = await readAudioDuration(buffer, mimeType, buffer.length);

    const payload = new FormData();
    payload.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), chunk.name || "chunk.webm");
    payload.append("model_id", process.env.ELEVENLABS_TRANSCRIPTION_MODEL || "scribe_v2");

    const forcedLanguage =
      (process.env.ELEVENLABS_TRANSCRIPTION_LANGUAGE || "en").trim() || "en";
    payload.append("language_code", forcedLanguage);

    const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST",
      headers: {
        "xi-api-key": elevenLabsApiKey,
      },
      body: payload,
    });

    if (!response.ok) {
      const errorText = await response.text();
      const lowered = errorText.toLowerCase();
      const isAudioTooShort = lowered.includes("audio_too_short") || lowered.includes("audio is too short");
      return NextResponse.json(
        {
          error: isAudioTooShort
            ? "Audio chunk is too short. Please speak for a bit longer and try again."
            : FRIENDLY_CHUNK_ERROR,
        },
        { status: 502 }
      );
    }

    const data = await response.json();
    const text =
      (typeof data.text === "string" && data.text) ||
      (typeof data.transcript === "string" && data.transcript) ||
      (typeof data.transcription === "string" && data.transcription) ||
      "";

    const providerDuration =
      typeof data.audio_duration_seconds === "number" && data.audio_duration_seconds > 0
        ? data.audio_duration_seconds
        : typeof data.duration === "number" && data.duration > 0
        ? data.duration
        : 0;

    return NextResponse.json({
      text: text.trim(),
      durationSeconds: durationSeconds > 0 ? durationSeconds : providerDuration,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    return NextResponse.json({ error: FRIENDLY_CHUNK_ERROR }, { status: 500 });
  }
}
