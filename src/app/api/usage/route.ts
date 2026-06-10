import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";

const MAX_DOCS_SCAN = 3000;
const REALTIME_BILLING_MULTIPLIER = 1.5;
const BILLING_TOLERANCE_SECONDS = 2;

const parseDays = (value: string | null) => {
  const parsed = Number(value || "30");
  if (!Number.isFinite(parsed)) return 30;
  return Math.min(180, Math.max(1, Math.floor(parsed)));
};

const parseScope = (value: string | null) => {
  return value === "lifetime" ? "lifetime" : "range";
};

const asNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toIsoDate = (value: unknown) => {
  if (typeof value === "string" && value.trim()) {
    const parsedFromString = new Date(value);
    if (!Number.isNaN(parsedFromString.getTime())) {
      return parsedFromString.toISOString();
    }
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  if (value && typeof value === "object") {
    const maybeTimestamp = value as { toDate?: () => Date; _seconds?: number; seconds?: number };
    if (typeof maybeTimestamp.toDate === "function") {
      const asDate = maybeTimestamp.toDate();
      if (asDate instanceof Date && !Number.isNaN(asDate.getTime())) {
        return asDate.toISOString();
      }
    }

    const seconds =
      typeof maybeTimestamp._seconds === "number"
        ? maybeTimestamp._seconds
        : typeof maybeTimestamp.seconds === "number"
        ? maybeTimestamp.seconds
        : null;
    if (typeof seconds === "number" && Number.isFinite(seconds)) {
      const parsedFromSeconds = new Date(seconds * 1000);
      if (!Number.isNaN(parsedFromSeconds.getTime())) {
        return parsedFromSeconds.toISOString();
      }
    }
  }

  return null;
};

const dateKey = (iso: string) => iso.slice(0, 10);

const getRecentTenantDocs = async (
  collection: string,
  tenantId: string,
  action?: string,
  timeField: "createdAt" | "updatedAt" = "createdAt"
) => {
  try {
    let query = adminDb
      .collection(collection)
      .where("tenantId", "==", tenantId)
      .orderBy(timeField, "desc")
      .limit(MAX_DOCS_SCAN);

    if (action) {
      query = query.where("action", "==", action) as FirebaseFirestore.Query;
    }

    return await query.get();
  } catch {
    // Fallback path for environments where compound indexes are not yet built.
    try {
      let fallback = adminDb
        .collection(collection)
        .where("tenantId", "==", tenantId)
        .orderBy("createdAt", "desc")
        .limit(MAX_DOCS_SCAN);
      if (action) {
        fallback = fallback.where("action", "==", action) as FirebaseFirestore.Query;
      }
      return await fallback.get();
    } catch {
      let fallback = adminDb.collection(collection).where("tenantId", "==", tenantId).limit(MAX_DOCS_SCAN);
      if (action) {
        fallback = fallback.where("action", "==", action) as FirebaseFirestore.Query;
      }
      return await fallback.get();
    }
  }
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (profile.role !== "ADMIN" && profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const url = new URL(request.url);
    const scope = parseScope(url.searchParams.get("scope"));
    const days = parseDays(url.searchParams.get("days"));
    const requestedTenantId = (url.searchParams.get("tenantId") || "").trim();
    const tenantId = profile.role === "SUPERADMIN" ? requestedTenantId || profile.tenantId : profile.tenantId;

    if (!tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const tenantDoc = await adminDb.collection("tenants").doc(tenantId).get();
    const tenantData = tenantDoc.exists ? (tenantDoc.data() as Record<string, unknown>) : {};
    const tenantUsage =
      typeof tenantData.usage === "object" && tenantData.usage !== null
        ? (tenantData.usage as Record<string, unknown>)
        : {};
    const tenantLimits =
      typeof tenantData.limits === "object" && tenantData.limits !== null
        ? (tenantData.limits as Record<string, unknown>)
        : {};

    const cycleBillableSeconds =
      typeof tenantUsage.transcriptionSeconds === "number"
        ? Math.max(0, Math.round(tenantUsage.transcriptionSeconds))
        : Math.max(0, Math.round(asNumber(tenantUsage.transcriptionHours) * 3600));
    const cycleTranscriptions =
      typeof tenantUsage.transcriptionCount === "number"
        ? Math.max(0, Math.round(tenantUsage.transcriptionCount))
        : 0;
    const cycleMaxTranscriptionHours =
      typeof tenantLimits.maxTranscriptionHours === "number"
        ? tenantLimits.maxTranscriptionHours
        : null;

    const now = new Date();
    const from = new Date(now);
    from.setDate(from.getDate() - (days - 1));
    from.setHours(0, 0, 0, 0);
    const fromIso = scope === "lifetime" ? new Date(0).toISOString() : from.toISOString();

    const [
      transcriptionsSnapshot,
      formattingAuditSnapshot,
      realtimeUsageSnapshot,
      realtimeSessionsSnapshot,
    ] = await Promise.all([
      getRecentTenantDocs("transcriptions", tenantId),
      getRecentTenantDocs("auditLogs", tenantId, "formatting.generate"),
      getRecentTenantDocs("auditLogs", tenantId, "realtime.usage.stop"),
      getRecentTenantDocs("realtime_transcription_sessions", tenantId, undefined, "updatedAt"),
    ]);

    const seriesMap = new Map<
      string,
      {
        date: string;
        batchSeconds: number;
        realtimeBillableSeconds: number;
        totalBillableSeconds: number;
        transcriptions: number;
        formattingTokens: number;
        formattingCalls: number;
      }
    >();

    if (scope === "range") {
      for (let i = 0; i < days; i += 1) {
        const d = new Date(from);
        d.setDate(from.getDate() + i);
        const key = d.toISOString().slice(0, 10);
        seriesMap.set(key, {
          date: key,
          batchSeconds: 0,
          realtimeBillableSeconds: 0,
          totalBillableSeconds: 0,
          transcriptions: 0,
          formattingTokens: 0,
          formattingCalls: 0,
        });
      }
    }

    const transcriptionLogs: Array<Record<string, unknown>> = [];
    let totalTranscriptions = 0;
    let totalBatchSeconds = 0;
    let totalRealtimeBillableSeconds = 0;
    let totalRealtimeSeconds = 0;

    const stopBilledSessionIds = new Set<string>();
    const processedRealtimeSessionIds = new Set<string>();
    for (const doc of realtimeUsageSnapshot.docs) {
      const row = doc.data() as Record<string, any>;
      const createdAt = toIsoDate(row.createdAt);
      if (!createdAt || createdAt < fromIso) continue;

      const metadata = (row.metadata || {}) as Record<string, unknown>;
      const appliedBillableSeconds = Math.max(
        0,
        Math.round(
          asNumber(
            metadata.appliedBillableSeconds ??
              metadata.billableSeconds ??
              metadata.realtimeBillableSeconds
          )
        )
      );
      const rawDurationSeconds = Math.max(
        0,
        Math.round(
          asNumber(
            metadata.addedDurationSeconds ??
              metadata.durationIncrementSeconds ??
              metadata.durationSeconds
          )
        )
      );
      const derivedDurationFromBilling =
        appliedBillableSeconds > 0
          ? Math.max(0, Math.round(appliedBillableSeconds / REALTIME_BILLING_MULTIPLIER))
          : 0;
      const durationSeconds =
        rawDurationSeconds > 0 &&
        Math.abs(rawDurationSeconds * REALTIME_BILLING_MULTIPLIER - appliedBillableSeconds) <=
          BILLING_TOLERANCE_SECONDS
          ? rawDurationSeconds
          : derivedDurationFromBilling > 0
          ? derivedDurationFromBilling
          : rawDurationSeconds;
      const sessionId = typeof metadata.sessionId === "string" ? metadata.sessionId : "";

      if (sessionId && appliedBillableSeconds > 0) {
        stopBilledSessionIds.add(sessionId);
        processedRealtimeSessionIds.add(sessionId);
      }

      const key = dateKey(createdAt);
      const bucket =
        seriesMap.get(key) || {
          date: key,
          batchSeconds: 0,
          realtimeBillableSeconds: 0,
          totalBillableSeconds: 0,
          transcriptions: 0,
          formattingTokens: 0,
          formattingCalls: 0,
        };
      bucket.realtimeBillableSeconds += appliedBillableSeconds;
      bucket.totalBillableSeconds += appliedBillableSeconds;
      if (!seriesMap.has(key)) {
        seriesMap.set(key, bucket);
      }
      totalRealtimeBillableSeconds += appliedBillableSeconds;
      totalRealtimeSeconds += durationSeconds;

      transcriptionLogs.push({
        id: doc.id,
        type: "transcription",
        createdAt,
        fileName:
          typeof row.target?.label === "string" && row.target.label
            ? row.target.label
            : "Realtime Session",
        userName:
          typeof row.actor?.name === "string"
            ? row.actor.name
            : typeof row.actor?.email === "string"
            ? row.actor.email
            : "Unknown",
        mode: "REALTIME",
        durationSeconds,
        billableSeconds: appliedBillableSeconds,
      });
    }

    for (const doc of realtimeSessionsSnapshot.docs) {
      const row = doc.data() as Record<string, unknown>;
      const sessionId = doc.id;
      if (processedRealtimeSessionIds.has(sessionId)) continue;

      const effectiveCreatedAt = toIsoDate(row.updatedAt) || toIsoDate(row.createdAt);
      if (!effectiveCreatedAt || effectiveCreatedAt < fromIso) continue;

      const durationSeconds = Math.max(0, Math.round(asNumber(row.duration)));
      const storedBillableSeconds = Math.max(0, Math.round(asNumber(row.billedBillableSeconds)));
      const billableSeconds =
        storedBillableSeconds > 0
          ? storedBillableSeconds
          : Math.max(0, Math.round(durationSeconds * REALTIME_BILLING_MULTIPLIER));
      if (durationSeconds <= 0 && billableSeconds <= 0) continue;

      const key = dateKey(effectiveCreatedAt);
      const bucket =
        seriesMap.get(key) || {
          date: key,
          batchSeconds: 0,
          realtimeBillableSeconds: 0,
          totalBillableSeconds: 0,
          transcriptions: 0,
          formattingTokens: 0,
          formattingCalls: 0,
        };
      bucket.realtimeBillableSeconds += billableSeconds;
      bucket.totalBillableSeconds += billableSeconds;
      if (!seriesMap.has(key)) {
        seriesMap.set(key, bucket);
      }

      totalRealtimeBillableSeconds += billableSeconds;
      totalRealtimeSeconds += durationSeconds;
      processedRealtimeSessionIds.add(sessionId);

      transcriptionLogs.push({
        id: sessionId,
        type: "transcription",
        createdAt: effectiveCreatedAt,
        fileName: typeof row.fileName === "string" && row.fileName ? row.fileName : "Realtime Session",
        userName:
          typeof row.userName === "string" && row.userName
            ? row.userName
            : typeof row.userEmail === "string" && row.userEmail
            ? row.userEmail
            : typeof row.userId === "string" && row.userId
            ? row.userId
            : "Unknown",
        mode: "REALTIME",
        durationSeconds,
        billableSeconds,
      });
    }

    for (const doc of transcriptionsSnapshot.docs) {
      const row = doc.data() as Record<string, unknown>;
      const createdAt = toIsoDate(row.createdAt);
      if (!createdAt || createdAt < fromIso) continue;

      const mode = String(row.transcriptionMode || "BATCH").toUpperCase();
      const durationSeconds = Math.max(0, Math.round(asNumber(row.duration)));
      const realtimeBillableDuration = Math.max(
        0,
        Math.round(asNumber(row.realtimeBillableDuration))
      );
      const realtimeSessionId =
        typeof row.realtimeSessionId === "string" ? row.realtimeSessionId : "";
      const skipRealtimeFromTranscription =
        mode === "REALTIME" && !!realtimeSessionId && stopBilledSessionIds.has(realtimeSessionId);
      const billableSeconds =
        mode === "REALTIME" && !skipRealtimeFromTranscription && realtimeBillableDuration > 0
          ? realtimeBillableDuration
          : mode === "REALTIME" && skipRealtimeFromTranscription
          ? 0
          : durationSeconds;

      const key = dateKey(createdAt);
      const bucket =
        seriesMap.get(key) || {
          date: key,
          batchSeconds: 0,
          realtimeBillableSeconds: 0,
          totalBillableSeconds: 0,
          transcriptions: 0,
          formattingTokens: 0,
          formattingCalls: 0,
        };
      if (mode === "REALTIME") {
        bucket.realtimeBillableSeconds += billableSeconds;
        totalRealtimeBillableSeconds += billableSeconds;
        if (!skipRealtimeFromTranscription) {
          totalRealtimeSeconds += durationSeconds;
        }
      } else {
        bucket.batchSeconds += billableSeconds;
        totalBatchSeconds += billableSeconds;
      }
      bucket.totalBillableSeconds += billableSeconds;
      bucket.transcriptions += 1;
      if (!seriesMap.has(key)) {
        seriesMap.set(key, bucket);
      }

      totalTranscriptions += 1;

      // For realtime sessions already billed at stop, skip duplicate log rows from transcription docs.
      if (mode === "REALTIME" && skipRealtimeFromTranscription) {
        continue;
      }

      transcriptionLogs.push({
        id: doc.id,
        type: "transcription",
        createdAt,
        fileName: typeof row.fileName === "string" ? row.fileName : "Untitled",
        userName:
          typeof row.userName === "string"
            ? row.userName
            : typeof row.userEmail === "string"
            ? row.userEmail
            : "Unknown",
        mode,
        durationSeconds,
        billableSeconds,
      });
    }

    const formattingLogs: Array<Record<string, unknown>> = [];
    let totalFormattingTokens = 0;
    let totalFormattingCalls = 0;

    for (const doc of formattingAuditSnapshot.docs) {
      const row = doc.data() as Record<string, any>;
      const createdAt = toIsoDate(row.createdAt);
      if (!createdAt || createdAt < fromIso) continue;

      const usage = (row.metadata?.usage || {}) as Record<string, unknown>;
      const totalTokens = Math.max(0, Math.round(asNumber(usage.totalTokens)));
      const promptTokens = Math.max(0, Math.round(asNumber(usage.promptTokens)));
      const completionTokens = Math.max(0, Math.round(asNumber(usage.completionTokens)));

      const key = dateKey(createdAt);
      const bucket =
        seriesMap.get(key) || {
          date: key,
          batchSeconds: 0,
          realtimeBillableSeconds: 0,
          totalBillableSeconds: 0,
          transcriptions: 0,
          formattingTokens: 0,
          formattingCalls: 0,
        };
      bucket.formattingTokens += totalTokens;
      bucket.formattingCalls += 1;
      if (!seriesMap.has(key)) {
        seriesMap.set(key, bucket);
      }

      totalFormattingTokens += totalTokens;
      totalFormattingCalls += 1;

      formattingLogs.push({
        id: doc.id,
        type: "formatting",
        createdAt,
        fileName:
          typeof row.target?.label === "string" && row.target.label
            ? row.target.label
            : typeof row.target?.id === "string"
            ? row.target.id
            : "Transcription",
        userName:
          typeof row.actor?.name === "string"
            ? row.actor.name
            : typeof row.actor?.email === "string"
            ? row.actor.email
            : "Unknown",
        promptTokens,
        completionTokens,
        totalTokens,
      });
    }

    const series = Array.from(seriesMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const logs = [...transcriptionLogs, ...formattingLogs]
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
      .slice(0, 300);

    return NextResponse.json({
      tenantId,
      range: {
        scope,
        days: scope === "range" ? days : null,
        from: fromIso,
        to: now.toISOString(),
      },
      summary: {
        totalTranscriptions,
        totalBillableSeconds: totalBatchSeconds + totalRealtimeBillableSeconds,
        totalBatchSeconds,
        totalRealtimeBillableSeconds,
        totalRealtimeSeconds,
        totalFormattingTokens,
        totalFormattingCalls,
        cycleTranscriptions,
        cycleBillableSeconds,
        cycleMaxTranscriptionHours,
      },
      series,
      logs,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Usage analytics fetch error:", error);
    return NextResponse.json({ error: "Failed to fetch usage analytics" }, { status: 500 });
  }
}
