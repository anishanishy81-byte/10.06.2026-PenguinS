import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import { adminDb } from "@/lib/firebase-admin";
import { realtimeScribeBridgeManager } from "../../../../../../lib/realtime-scribe-bridge";

const REALTIME_SESSION_COLLECTION = "realtime_transcription_sessions";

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

    const state = await realtimeScribeBridgeManager.start({
      sessionId: transcriptionId,
      tenantId: String(session.tenantId || ""),
      userId: profile.uid,
      languageCode:
        typeof session.languageCode === "string" && session.languageCode.trim()
          ? session.languageCode.trim()
          : undefined,
      previousText: typeof session.text === "string" ? session.text : "",
    });

    const nowIso = new Date().toISOString();
    const currentDuration =
      typeof session.duration === "number" && session.duration > 0
        ? Math.round(session.duration)
        : 0;

    await adminDb
      .collection(REALTIME_SESSION_COLLECTION)
      .doc(transcriptionId)
      .set(
        {
          streamActive: true,
          streamStartedAt: nowIso,
          streamBaseDurationSeconds: currentDuration,
          updatedAt: nowIso,
        },
        { merge: true }
      );

    return NextResponse.json({ ok: true, state });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    return NextResponse.json({ error: "Failed to start realtime stream" }, { status: 500 });
  }
}
