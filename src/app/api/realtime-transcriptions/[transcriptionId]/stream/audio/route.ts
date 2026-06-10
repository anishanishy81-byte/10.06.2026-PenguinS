import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import { adminDb } from "@/lib/firebase-admin";
import { realtimeScribeBridgeManager } from "../../../../../../lib/realtime-scribe-bridge";

const REALTIME_SESSION_COLLECTION = "realtime_transcription_sessions";
const MAX_AUDIO_BASE64_CHARS = 550_000;
const MAX_BATCH_CHUNKS = 8;

export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ transcriptionId: string }> }
) {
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

    const { transcriptionId } = await params;
    if (!transcriptionId) {
      return NextResponse.json({ error: "Missing transcription id" }, { status: 400 });
    }

    const sessionDoc = await adminDb.collection(REALTIME_SESSION_COLLECTION).doc(transcriptionId).get();
    if (!sessionDoc.exists) {
      return NextResponse.json({ error: "Realtime session not found" }, { status: 404 });
    }

    const session = sessionDoc.data() || {};
    const canAccess =
      profile.role === "SUPERADMIN" ||
      (profile.tenantId && profile.tenantId === session.tenantId);

    if (!canAccess) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const singleAudioBase64 =
      typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
    const batchAudioBase64 = Array.isArray(body.audioBase64Chunks)
      ? body.audioBase64Chunks
          .filter((value: unknown): value is string => typeof value === "string")
          .map((value: string) => value.trim())
          .filter(Boolean)
      : [];
    const audioChunks = batchAudioBase64.length > 0 ? batchAudioBase64 : singleAudioBase64 ? [singleAudioBase64] : [];
    const commit = body.commit === true;

    if (audioChunks.length === 0) {
      return NextResponse.json({ error: "Missing audio payload" }, { status: 400 });
    }

    if (audioChunks.length > MAX_BATCH_CHUNKS) {
      return NextResponse.json({ error: "Too many chunks in one request" }, { status: 413 });
    }

    for (const audioBase64 of audioChunks) {
      if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
        return NextResponse.json({ error: "Audio chunk too large" }, { status: 413 });
      }

      if (!/^[A-Za-z0-9+/=]+$/.test(audioBase64)) {
        return NextResponse.json({ error: "Invalid audioBase64 payload" }, { status: 400 });
      }
    }

    const ensureConnected = async () => {
      const state = realtimeScribeBridgeManager.getState(transcriptionId);
      if (state?.connected) return;

      await realtimeScribeBridgeManager.start({
        sessionId: transcriptionId,
        tenantId: String(session.tenantId || ""),
        userId: profile.uid,
        languageCode:
          typeof session.languageCode === "string" && session.languageCode.trim()
            ? session.languageCode.trim()
            : undefined,
        previousText: typeof session.text === "string" ? session.text : "",
      });
    };

    await ensureConnected();

    try {
      for (let index = 0; index < audioChunks.length; index += 1) {
        const isLast = index === audioChunks.length - 1;
        await realtimeScribeBridgeManager.sendAudio(transcriptionId, audioChunks[index], {
          commit: commit && isLast,
        });
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "";
      if (
        message === "Realtime bridge not found" ||
        message === "Realtime bridge is not connected"
      ) {
        // Bridge state is process-local; reconnect and retry once for resilience.
        await ensureConnected();
        for (let index = 0; index < audioChunks.length; index += 1) {
          const isLast = index === audioChunks.length - 1;
          await realtimeScribeBridgeManager.sendAudio(transcriptionId, audioChunks[index], {
            commit: commit && isLast,
          });
        }
      } else {
        throw error;
      }
    }

    const state = realtimeScribeBridgeManager.getState(transcriptionId);
    return NextResponse.json({ ok: true, state });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    return NextResponse.json({ error: "Failed to stream realtime audio" }, { status: 500 });
  }
}
