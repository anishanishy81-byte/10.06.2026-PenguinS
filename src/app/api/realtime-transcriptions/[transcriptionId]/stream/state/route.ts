import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import { adminDb } from "@/lib/firebase-admin";
import { realtimeScribeBridgeManager } from "../../../../../../lib/realtime-scribe-bridge";

const REALTIME_SESSION_COLLECTION = "realtime_transcription_sessions";

export const runtime = "nodejs";

export async function GET(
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

    const state = realtimeScribeBridgeManager.getState(transcriptionId);

    return NextResponse.json({
      state: state || {
        partialText: "",
        committedText: typeof session.text === "string" ? session.text : "",
        lastError: null,
        sessionStarted: false,
        connected: false,
        hasSentAudio: false,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    return NextResponse.json({ error: "Failed to read realtime stream state" }, { status: 500 });
  }
}
