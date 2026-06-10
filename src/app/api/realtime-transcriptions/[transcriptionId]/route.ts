import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import { realtimeScribeBridgeManager } from "../../../../lib/realtime-scribe-bridge";

const MAX_TEXT_LENGTH = 120000;
const REALTIME_BILLING_MULTIPLIER = 1.5;
const REALTIME_SESSION_COLLECTION = "realtime_transcription_sessions";

const asNonNegativeNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

const getCurrentUsageSeconds = (usage: Record<string, unknown>) =>
  typeof usage.transcriptionSeconds === "number"
    ? usage.transcriptionSeconds
    : Math.round((typeof usage.transcriptionHours === "number" ? usage.transcriptionHours : 0) * 3600);

const getSessionBilledBillableSeconds = (session: Record<string, unknown>) =>
  typeof session.billedBillableSeconds === "number" && session.billedBillableSeconds > 0
    ? Math.round(session.billedBillableSeconds)
    : 0;

const enforceUsageLimit = (
  limits: Record<string, unknown>,
  currentSeconds: number,
  billableSeconds: number
) => {
  const maxHours = typeof limits.maxTranscriptionHours === "number" ? limits.maxTranscriptionHours : null;
  if (maxHours === null || billableSeconds <= 0) return;

  const projectedSeconds = currentSeconds + billableSeconds;
  if (projectedSeconds / 3600 > maxHours) {
    throw new Error("Transcription hour limit reached");
  }
};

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

    const data = sessionDoc.data() || {};
    const canAccess =
      profile.role === "SUPERADMIN" ||
      (profile.tenantId && profile.tenantId === data.tenantId);

    if (!canAccess) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    return NextResponse.json({
      id: sessionDoc.id,
      fileName: typeof data.fileName === "string" ? data.fileName : "",
      text: typeof data.text === "string" ? data.text : "",
      durationSeconds: asNonNegativeNumber(data.duration),
      sendForFormatting: data.sendForFormatting !== false,
      transcriptionMode: "REALTIME",
      realtimeSessionOpen: true,
      realtimeBillingMultiplier: REALTIME_BILLING_MULTIPLIER,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    return NextResponse.json({ error: "Failed to fetch realtime session" }, { status: 500 });
  }
}

export async function PATCH(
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

    if (!profile.tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const { transcriptionId } = await params;
    if (!transcriptionId) {
      return NextResponse.json({ error: "Missing transcription id" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));

    const fileName =
      typeof body.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim().slice(0, 180)
        : null;
    const fullText =
      typeof body.fullText === "string" ? body.fullText.slice(0, MAX_TEXT_LENGTH) : "";
    const sendForFormatting =
      typeof body.sendForFormatting === "boolean" ? body.sendForFormatting : true;
    const draft = body.draft === true;
    const sessionRef = adminDb.collection(REALTIME_SESSION_COLLECTION).doc(transcriptionId);
    const tenantRef = adminDb.collection("tenants").doc(profile.tenantId);
    const transcriptionCollection = adminDb.collection("transcriptions");
    const defaultTranscriptionRef = transcriptionCollection.doc();

    const saveResult = await adminDb.runTransaction(async (tx) => {
      const [sessionDoc, tenantDoc] = await Promise.all([tx.get(sessionRef), tx.get(tenantRef)]);

      if (!sessionDoc.exists) {
        throw new Error("Realtime session not found");
      }
      if (!tenantDoc.exists) {
        throw new Error("Tenant not found");
      }

      const session = sessionDoc.data() || {};
      if (session.tenantId !== profile.tenantId && profile.role !== "SUPERADMIN") {
        throw new Error("Forbidden");
      }

      const actualDurationSeconds = Math.round(asNonNegativeNumber(session.duration));

      const tenantData = tenantDoc.data() || {};
      const usage = tenantData.usage || {};
      const usageLifetime =
        typeof tenantData.usageLifetime === "object" && tenantData.usageLifetime !== null
          ? (tenantData.usageLifetime as Record<string, unknown>)
          : {};
      const limits = tenantData.limits || {};
      const currentSeconds = getCurrentUsageSeconds(usage);

      const sourceTranscriptionId =
        typeof session.sourceTranscriptionId === "string" ? session.sourceTranscriptionId.trim() : "";
      const targetTranscriptionRef = sourceTranscriptionId
        ? transcriptionCollection.doc(sourceTranscriptionId)
        : defaultTranscriptionRef;

      let previousDurationSeconds = 0;
      let sourceCreatedAt: string | null = null;

      if (sourceTranscriptionId) {
        const sourceDoc = await tx.get(targetTranscriptionRef);
        if (!sourceDoc.exists) {
          throw new Error("Source transcription not found");
        }
        const sourceData = sourceDoc.data() || {};
        if (sourceData.tenantId !== profile.tenantId && profile.role !== "SUPERADMIN") {
          throw new Error("Forbidden");
        }
        previousDurationSeconds = asNonNegativeNumber(sourceData.duration);
        sourceCreatedAt =
          typeof sourceData.createdAt === "string" ? sourceData.createdAt : null;
      }

      const addedDurationSeconds = Math.max(0, actualDurationSeconds - previousDurationSeconds);
      const totalBillableSeconds = Math.round(addedDurationSeconds * REALTIME_BILLING_MULTIPLIER);
      const alreadyBilledBillableSeconds = getSessionBilledBillableSeconds(session as Record<string, unknown>);
      const billableSeconds = Math.max(0, totalBillableSeconds - alreadyBilledBillableSeconds);

      if (!draft) {
        enforceUsageLimit(limits, currentSeconds, billableSeconds);
      }

      const nowIso = new Date().toISOString();
      const bridgeState = realtimeScribeBridgeManager.getState(transcriptionId);
      const bridgeCommitted = bridgeState?.committedText?.trim() || "";
      const bridgePartial = bridgeState?.partialText?.trim() || "";
      const mergedBridgeText = `${bridgeCommitted}${bridgePartial ? `${bridgeCommitted ? "\n" : ""}${bridgePartial}` : ""}`;

      const resolvedFileName =
        fileName ||
        (typeof session.fileName === "string" && session.fileName.trim() ? session.fileName.trim() : "Realtime Transcript");

      const resolvedText = (fullText || mergedBridgeText).slice(0, MAX_TEXT_LENGTH);

      tx.set(
        sessionRef,
        {
          fileName: resolvedFileName,
          text: resolvedText,
          sendForFormatting,
          duration: actualDurationSeconds,
          billedBillableSeconds: draft
            ? alreadyBilledBillableSeconds
            : totalBillableSeconds,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      if (!draft) {
        tx.set(targetTranscriptionRef, {
          fileName: resolvedFileName,
          originalFileName: null,
          text: resolvedText,
          duration: actualDurationSeconds,
          originalDuration: actualDurationSeconds,
          trimmedDuration: actualDurationSeconds,
          language: typeof session.languageCode === "string" && session.languageCode.trim() ? session.languageCode.trim() : "en",
          userId: profile.uid,
          userName: profile.name || null,
          userEmail: profile.email || null,
          tenantId: profile.tenantId,
          transcriptionMode: "REALTIME",
          realtimeSessionId: transcriptionId,
          sendForFormatting,
          realtimeSessionOpen: false,
          realtimeBillingMultiplier: REALTIME_BILLING_MULTIPLIER,
          realtimeBillableDuration: totalBillableSeconds,
          createdAt:
            sourceCreatedAt ||
            (typeof session.createdAt === "string" ? session.createdAt : nowIso),
          updatedAt: nowIso,
        });

        tx.set(
          tenantRef,
          {
            usage: {
              transcriptionSeconds: currentSeconds + billableSeconds,
              transcriptionHours: (currentSeconds + billableSeconds) / 3600,
              transcriptionCount:
                (typeof usage.transcriptionCount === "number" ? usage.transcriptionCount : 0) + 1,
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
            updatedAt: nowIso,
          },
          { merge: true }
        );

        tx.delete(sessionRef);
      }

      return {
        id: targetTranscriptionRef.id,
        draft,
        durationSeconds: actualDurationSeconds,
        billableSeconds,
        totalBillableSeconds,
      };
    });

    if (!saveResult.draft) {
      await realtimeScribeBridgeManager.remove(transcriptionId);
    }

    return NextResponse.json({
      id: saveResult.id,
      saved: true,
      draft: saveResult.draft,
      durationSeconds: saveResult.durationSeconds,
      billableDurationSeconds: saveResult.totalBillableSeconds,
      newlyAppliedBillableSeconds: saveResult.billableSeconds,
      realtimeBillingMultiplier: REALTIME_BILLING_MULTIPLIER,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;

    const message = error instanceof Error ? error.message : "";
    if (message === "Transcription hour limit reached") {
      return NextResponse.json({ error: "Transcription hour limit reached" }, { status: 403 });
    }
    if (message === "Forbidden") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (message === "Realtime session not found") {
      return NextResponse.json({ error: "Realtime session not found" }, { status: 404 });
    }

    return NextResponse.json({ error: "Failed to save realtime transcription" }, { status: 500 });
  }
}

export async function DELETE(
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

    if (!profile.tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const { transcriptionId } = await params;
    if (!transcriptionId) {
      return NextResponse.json({ error: "Missing transcription id" }, { status: 400 });
    }

    const sessionRef = adminDb.collection(REALTIME_SESSION_COLLECTION).doc(transcriptionId);
    const tenantRef = adminDb.collection("tenants").doc(profile.tenantId);

    const discardedBillableSeconds = await adminDb.runTransaction(async (tx) => {
      const [sessionDoc, tenantDoc] = await Promise.all([tx.get(sessionRef), tx.get(tenantRef)]);

      if (!sessionDoc.exists) {
        throw new Error("Realtime session not found");
      }
      if (!tenantDoc.exists) {
        throw new Error("Tenant not found");
      }

      const session = sessionDoc.data() || {};
      if (session.tenantId !== profile.tenantId && profile.role !== "SUPERADMIN") {
        throw new Error("Forbidden");
      }

      const actualDurationSeconds = Math.round(asNonNegativeNumber(session.duration));

      const tenantData = tenantDoc.data() || {};
      const usage = tenantData.usage || {};
      const limits = tenantData.limits || {};
      const currentSeconds = getCurrentUsageSeconds(usage);

      const sourceTranscriptionId =
        typeof session.sourceTranscriptionId === "string" ? session.sourceTranscriptionId.trim() : "";
      let previousDurationSeconds = 0;

      if (sourceTranscriptionId) {
        const sourceDoc = await tx.get(adminDb.collection("transcriptions").doc(sourceTranscriptionId));
        if (!sourceDoc.exists) {
          throw new Error("Source transcription not found");
        }
        const sourceData = sourceDoc.data() || {};
        if (sourceData.tenantId !== profile.tenantId && profile.role !== "SUPERADMIN") {
          throw new Error("Forbidden");
        }
        previousDurationSeconds = asNonNegativeNumber(sourceData.duration);
      }

      const addedDurationSeconds = Math.max(0, actualDurationSeconds - previousDurationSeconds);
      const totalBillableSeconds = Math.round(addedDurationSeconds * REALTIME_BILLING_MULTIPLIER);
      const alreadyBilledBillableSeconds = getSessionBilledBillableSeconds(session as Record<string, unknown>);
      const billableSeconds = Math.max(0, totalBillableSeconds - alreadyBilledBillableSeconds);

      enforceUsageLimit(limits, currentSeconds, billableSeconds);

      const nowIso = new Date().toISOString();
      tx.set(
        sessionRef,
        {
          duration: actualDurationSeconds,
          billedBillableSeconds: totalBillableSeconds,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      tx.set(
        tenantRef,
        {
          usage: {
            transcriptionSeconds: currentSeconds + billableSeconds,
            transcriptionHours: (currentSeconds + billableSeconds) / 3600,
          },
          updatedAt: nowIso,
        },
        { merge: true }
      );

      tx.delete(sessionRef);

      return {
        durationSeconds: actualDurationSeconds,
        applied: billableSeconds,
        total: totalBillableSeconds,
      };
    });

    await realtimeScribeBridgeManager.remove(transcriptionId);

    return NextResponse.json({
      ok: true,
      discarded: true,
      durationSeconds: discardedBillableSeconds.durationSeconds,
      billableDurationSeconds: discardedBillableSeconds.total,
      newlyAppliedBillableSeconds: discardedBillableSeconds.applied,
      realtimeBillingMultiplier: REALTIME_BILLING_MULTIPLIER,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;

    const message = error instanceof Error ? error.message : "";
    if (message === "Transcription hour limit reached") {
      return NextResponse.json({ error: "Transcription hour limit reached" }, { status: 403 });
    }
    if (message === "Forbidden") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (message === "Realtime session not found") {
      return NextResponse.json({ error: "Realtime session not found" }, { status: 404 });
    }

    return NextResponse.json({ error: "Failed to discard realtime session" }, { status: 500 });
  }
}
