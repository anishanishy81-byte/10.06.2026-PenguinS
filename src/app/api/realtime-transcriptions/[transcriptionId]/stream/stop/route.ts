import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import { adminDb } from "@/lib/firebase-admin";
import { writeAuditLog } from "@/lib/audit";
import { realtimeScribeBridgeManager } from "../../../../../../lib/realtime-scribe-bridge";

const REALTIME_SESSION_COLLECTION = "realtime_transcription_sessions";
const REALTIME_BILLING_MULTIPLIER = 1.5;
const MAX_TEXT_LENGTH = 120000;

const asNonNegativeNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

const getCurrentUsageSeconds = (usage: Record<string, unknown>) =>
  typeof usage.transcriptionSeconds === "number"
    ? usage.transcriptionSeconds
    : Math.round((typeof usage.transcriptionHours === "number" ? usage.transcriptionHours : 0) * 3600);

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

    await realtimeScribeBridgeManager.stop(transcriptionId);
    const state = realtimeScribeBridgeManager.getState(transcriptionId);

    const nowMs = Date.now();
    const streamStartedAtMs =
      typeof session.streamStartedAt === "string" ? Date.parse(session.streamStartedAt) : NaN;
    const hasValidStart = Number.isFinite(streamStartedAtMs);
    const baseDurationSeconds = asNonNegativeNumber(
      session.streamBaseDurationSeconds ?? session.duration
    );
    const liveElapsedSeconds =
      hasValidStart && session.streamActive !== false
        ? Math.max(0, (nowMs - streamStartedAtMs) / 1000)
        : 0;
    const actualDurationSeconds = Math.max(
      Math.round(baseDurationSeconds + liveElapsedSeconds),
      Math.round(asNonNegativeNumber(session.duration))
    );

    const mergedBridgeText = `${state?.committedText || ""}${state?.partialText ? `${state?.committedText ? "\n" : ""}${state.partialText}` : ""}`
      .trim()
      .slice(0, MAX_TEXT_LENGTH);

    if (!profile.tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const tenantRef = adminDb.collection("tenants").doc(profile.tenantId);
    const sourceTranscriptionId =
      typeof session.sourceTranscriptionId === "string" ? session.sourceTranscriptionId.trim() : "";

    const usageResult = await adminDb.runTransaction(async (tx) => {
      const tenantDoc = await tx.get(tenantRef);
      if (!tenantDoc.exists) {
        throw new Error("Tenant not found");
      }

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

      const totalAddedDurationSeconds = Math.max(0, actualDurationSeconds - previousDurationSeconds);
      const totalBillableSeconds = Math.round(totalAddedDurationSeconds * REALTIME_BILLING_MULTIPLIER);
      const alreadyBilledBillableSeconds =
        typeof session.billedBillableSeconds === "number" && session.billedBillableSeconds > 0
          ? Math.round(session.billedBillableSeconds)
          : 0;
      const billableToApply = Math.max(0, totalBillableSeconds - alreadyBilledBillableSeconds);

      const tenantData = tenantDoc.data() || {};
      const usage = tenantData.usage || {};
      const limits = tenantData.limits || {};
      const currentSeconds = getCurrentUsageSeconds(usage);

      enforceUsageLimit(limits, currentSeconds, billableToApply);

      const nowIso = new Date().toISOString();
      tx.set(
        adminDb.collection(REALTIME_SESSION_COLLECTION).doc(transcriptionId),
        {
          duration: actualDurationSeconds,
          billedBillableSeconds: totalBillableSeconds,
          text: mergedBridgeText || (typeof session.text === "string" ? session.text.slice(0, MAX_TEXT_LENGTH) : ""),
          streamActive: false,
          streamStoppedAt: new Date().toISOString(),
          streamStartedAt: null,
          streamBaseDurationSeconds: actualDurationSeconds,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      tx.set(
        tenantRef,
        {
          usage: {
            transcriptionSeconds: currentSeconds + billableToApply,
            transcriptionHours: (currentSeconds + billableToApply) / 3600,
          },
          updatedAt: nowIso,
        },
        { merge: true }
      );

      return {
        billableToApply,
        totalBillableSeconds,
        addedDurationSeconds: totalAddedDurationSeconds,
        actualDurationSeconds,
      };
    });

    await realtimeScribeBridgeManager.remove(transcriptionId);

    if (usageResult.billableToApply > 0) {
      await writeAuditLog({
        action: "realtime.usage.stop",
        actor: {
          id: profile.uid,
          email: profile.email,
          name: profile.name,
          role: profile.role,
        },
        tenantId: profile.tenantId,
        target: {
          type: "realtimeSession",
          id: transcriptionId,
          label: typeof session.fileName === "string" ? session.fileName : "Realtime Session",
        },
        metadata: {
          sessionId: transcriptionId,
          mode: "REALTIME",
          durationSeconds: usageResult.actualDurationSeconds,
          addedDurationSeconds: usageResult.addedDurationSeconds,
          billableSeconds: usageResult.totalBillableSeconds,
          appliedBillableSeconds: usageResult.billableToApply,
          billingMultiplier: REALTIME_BILLING_MULTIPLIER,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      state,
      durationSeconds: usageResult.actualDurationSeconds,
      billableDurationSeconds: usageResult.totalBillableSeconds,
      newlyAppliedBillableSeconds: usageResult.billableToApply,
      realtimeBillingMultiplier: REALTIME_BILLING_MULTIPLIER,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    return NextResponse.json({ error: "Failed to stop realtime stream" }, { status: 500 });
  }
}
