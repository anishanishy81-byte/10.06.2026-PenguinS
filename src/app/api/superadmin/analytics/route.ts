import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { isRootControllerEmail } from "@/lib/superadmin-security";

type TrendRow = {
  date: string;
  transcriptions: number;
  transcriptionHours: number;
  openaiTokens: number;
  openaiPromptTokens: number;
  openaiCompletionTokens: number;
  openaiCalls: number;
  openaiCostInr: number;
  totalExpenseInr: number;
  revenueInr: number;
  newUsers: number;
  newAdmins: number;
};

const MAX_RANGE_DAYS = 3650;
const MAX_DOCS_SCAN = 5000;
const TRANSCRIPTION_HOUR_RATE_INR = 40;

const parseRange = (raw: string | null) => {
  if (!raw) return 30;
  if (raw === "all") return 3650;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 30;
  return Math.min(MAX_RANGE_DAYS, Math.max(7, Math.floor(parsed)));
};

const asNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toIsoDate = (value: unknown): string | null => {
  if (typeof value === "string" && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  if (value && typeof value === "object") {
    const ts = value as {
      toDate?: () => Date;
      _seconds?: number;
      seconds?: number;
    };

    if (typeof ts.toDate === "function") {
      const date = ts.toDate();
      if (date instanceof Date && !Number.isNaN(date.getTime())) {
        return date.toISOString();
      }
    }

    const seconds =
      typeof ts._seconds === "number"
        ? ts._seconds
        : typeof ts.seconds === "number"
        ? ts.seconds
        : null;

    if (typeof seconds === "number" && Number.isFinite(seconds)) {
      const date = new Date(seconds * 1000);
      if (!Number.isNaN(date.getTime())) return date.toISOString();
    }
  }

  return null;
};

const keyFromIso = (iso: string) => iso.slice(0, 10);

const parseDateStart = (raw: string | null) => {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(0, 0, 0, 0);
  return parsed;
};

const parseDateEnd = (raw: string | null) => {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(23, 59, 59, 999);
  return parsed;
};

const resolveWindow = (days: number, fromRaw: string | null, toRaw: string | null) => {
  const fromCustom = parseDateStart(fromRaw);
  const toCustom = parseDateEnd(toRaw);

  if (fromCustom && toCustom && fromCustom.getTime() <= toCustom.getTime()) {
    const maxTo = new Date(fromCustom);
    maxTo.setDate(maxTo.getDate() + (MAX_RANGE_DAYS - 1));
    const boundedTo = toCustom.getTime() > maxTo.getTime() ? maxTo : toCustom;

    return {
      from: fromCustom,
      to: boundedTo,
      mode: "custom" as const,
    };
  }

  const now = new Date();
  const from = new Date(now);
  from.setDate(from.getDate() - (days - 1));
  from.setHours(0, 0, 0, 0);
  now.setHours(23, 59, 59, 999);

  return {
    from,
    to: now,
    mode: "preset" as const,
  };
};

const initSeries = (from: Date, to: Date) => {
  const start = new Date(from);
  start.setHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setHours(0, 0, 0, 0);

  const daySpan = Math.max(
    1,
    Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1
  );

  const map = new Map<string, TrendRow>();
  for (let i = 0; i < daySpan; i += 1) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = d.toISOString().slice(0, 10);
    map.set(key, {
      date: key,
      transcriptions: 0,
      transcriptionHours: 0,
      openaiTokens: 0,
      openaiPromptTokens: 0,
      openaiCompletionTokens: 0,
      openaiCalls: 0,
      openaiCostInr: 0,
      totalExpenseInr: 0,
      revenueInr: 0,
      newUsers: 0,
      newAdmins: 0,
    });
  }

  return { map, fromIso: from.toISOString(), toIso: to.toISOString(), daySpan };
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isRootControllerEmail(profile.email)) {
      return NextResponse.json(
        { error: "Only root controller can access founder analytics." },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const days = parseRange(url.searchParams.get("days"));
    const promptRateInrPer1k = Math.max(
      0,
      asNumber(process.env.ANALYTICS_OPENAI_PROMPT_INR_PER_1K || "0.3")
    );
    const completionRateInrPer1k = Math.max(
      0,
      asNumber(process.env.ANALYTICS_OPENAI_COMPLETION_INR_PER_1K || "1.2")
    );
    const blendedRateInrPer1k = (promptRateInrPer1k + completionRateInrPer1k) / 2;

    const window = resolveWindow(
      days,
      url.searchParams.get("from"),
      url.searchParams.get("to")
    );
    const { map, fromIso, toIso, daySpan } = initSeries(window.from, window.to);

    const [tenantsSnap, usersSnap, transcriptionsSnap, formattingAuditSnap, paymentsSnap] =
      await Promise.all([
        adminDb.collection("tenants").get(),
        adminDb.collection("users").get(),
        adminDb
          .collection("transcriptions")
          .orderBy("createdAt", "desc")
          .limit(MAX_DOCS_SCAN)
          .get()
          .catch(async () => adminDb.collection("transcriptions").limit(MAX_DOCS_SCAN).get()),
        adminDb
          .collection("auditLogs")
          .where("action", "==", "formatting.generate")
          .orderBy("createdAt", "desc")
          .limit(MAX_DOCS_SCAN)
          .get()
          .catch(async () =>
            adminDb
              .collection("auditLogs")
              .where("action", "==", "formatting.generate")
              .limit(MAX_DOCS_SCAN)
              .get()
          ),
        adminDb
          .collectionGroup("payments")
          .orderBy("createdAt", "desc")
          .limit(MAX_DOCS_SCAN)
          .get()
          .catch(async () => adminDb.collectionGroup("payments").limit(MAX_DOCS_SCAN).get()),
      ]);

    let totalCompanies = 0;
    let activeCompanies = 0;
    let expiredCompanies = 0;

    let totalTranscriptionsLifetime = 0;
    let totalTranscriptionHoursLifetime = 0;
    let totalOpenAiTokens = 0;
    let totalOpenAiPromptTokens = 0;
    let totalOpenAiCompletionTokens = 0;
    let totalOpenAiCalls = 0;

    for (const doc of tenantsSnap.docs) {
      totalCompanies += 1;
      const row = doc.data() as Record<string, unknown>;
      const billing =
        typeof row.billing === "object" && row.billing !== null
          ? (row.billing as Record<string, unknown>)
          : {};
      const status = typeof billing.status === "string" ? billing.status : "ACTIVE";
      if (status === "EXPIRED") expiredCompanies += 1;
      else activeCompanies += 1;

      const usage =
        typeof row.usage === "object" && row.usage !== null
          ? (row.usage as Record<string, unknown>)
          : {};
      const usageLifetime =
        typeof row.usageLifetime === "object" && row.usageLifetime !== null
          ? (row.usageLifetime as Record<string, unknown>)
          : {};

      const lifetimeCount =
        typeof usageLifetime.totalTranscriptionCount === "number"
          ? usageLifetime.totalTranscriptionCount
          : typeof usageLifetime.transcriptionCount === "number"
          ? usageLifetime.transcriptionCount
          : typeof usage.transcriptionCount === "number"
          ? usage.transcriptionCount
          : 0;

      const transcriptionSeconds =
        typeof usage.transcriptionSeconds === "number"
          ? usage.transcriptionSeconds
          : Math.round(asNumber(usage.transcriptionHours) * 3600);

      totalTranscriptionsLifetime += lifetimeCount;
      totalTranscriptionHoursLifetime += transcriptionSeconds / 3600;
      totalOpenAiTokens += asNumber(usage.openaiTokens);
      totalOpenAiPromptTokens += asNumber(usage.openaiPromptTokens);
      totalOpenAiCompletionTokens += asNumber(usage.openaiCompletionTokens);
      totalOpenAiCalls += asNumber(usage.openaiCalls);
    }

    let totalUsers = 0;
    let totalAdmins = 0;

    for (const doc of usersSnap.docs) {
      const row = doc.data() as Record<string, unknown>;
      const role = typeof row.role === "string" ? row.role : "USER";
      if (role === "SUPERADMIN") continue;

      if (role === "ADMIN") totalAdmins += 1;
      else totalUsers += 1;

      const createdAt = toIsoDate(row.createdAt);
      if (!createdAt || createdAt < fromIso || createdAt > toIso) continue;

      const bucket = map.get(keyFromIso(createdAt));
      if (!bucket) continue;

      if (role === "ADMIN") bucket.newAdmins += 1;
      else bucket.newUsers += 1;
    }

    for (const doc of transcriptionsSnap.docs) {
      const row = doc.data() as Record<string, unknown>;
      const createdAt = toIsoDate(row.createdAt);
      if (!createdAt || createdAt < fromIso || createdAt > toIso) continue;

      const bucket = map.get(keyFromIso(createdAt));
      if (!bucket) continue;

      const durationSeconds = Math.max(0, Math.round(asNumber(row.duration)));
      bucket.transcriptions += 1;
      bucket.transcriptionHours += durationSeconds / 3600;
    }

    for (const doc of formattingAuditSnap.docs) {
      const row = doc.data() as Record<string, unknown>;
      const createdAt = toIsoDate(row.createdAt);
      if (!createdAt || createdAt < fromIso) continue;

      const bucket = map.get(keyFromIso(createdAt));
      if (!bucket) continue;

      const metadata =
        typeof row.metadata === "object" && row.metadata !== null
          ? (row.metadata as Record<string, unknown>)
          : {};
      const usage =
        typeof metadata.usage === "object" && metadata.usage !== null
          ? (metadata.usage as Record<string, unknown>)
          : {};

      const promptTokens = Math.max(0, Math.round(asNumber(usage.promptTokens)));
      const completionTokens = Math.max(0, Math.round(asNumber(usage.completionTokens)));
      const totalTokens =
        Math.max(0, Math.round(asNumber(usage.totalTokens))) ||
        Math.max(0, promptTokens + completionTokens);

      const openAiCostInr =
        (promptTokens / 1000) * promptRateInrPer1k +
        (completionTokens / 1000) * completionRateInrPer1k +
        (promptTokens === 0 && completionTokens === 0 ? (totalTokens / 1000) * blendedRateInrPer1k : 0);

      bucket.openaiPromptTokens += promptTokens;
      bucket.openaiCompletionTokens += completionTokens;
      bucket.openaiCostInr += openAiCostInr;
      bucket.openaiTokens += totalTokens;
      bucket.openaiCalls += 1;
    }

    let totalRevenueInr = 0;
    for (const doc of paymentsSnap.docs) {
      const row = doc.data() as Record<string, unknown>;
      const amountInr = Math.max(0, asNumber(row.amountInr));
      totalRevenueInr += amountInr;

      const createdAt = toIsoDate(row.createdAt);
      if (!createdAt || createdAt < fromIso || createdAt > toIso) continue;
      const bucket = map.get(keyFromIso(createdAt));
      if (!bucket) continue;
      bucket.revenueInr += amountInr;
    }

    let totalTranscriptionExpenseInr = 0;
    let totalOpenAiCostInr = 0;
    let totalExpenseInr = 0;

    for (const bucket of map.values()) {
      const transcriptionExpenseInr = bucket.transcriptionHours * TRANSCRIPTION_HOUR_RATE_INR;
      bucket.totalExpenseInr = transcriptionExpenseInr + bucket.openaiCostInr;
      totalTranscriptionExpenseInr += transcriptionExpenseInr;
      totalOpenAiCostInr += bucket.openaiCostInr;
      totalExpenseInr += bucket.totalExpenseInr;
    }

    const series = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));

    return NextResponse.json({
      range: {
        days: daySpan,
        from: fromIso,
        to: toIso,
        mode: window.mode,
      },
      costModel: {
        transcriptionHourRateInr: TRANSCRIPTION_HOUR_RATE_INR,
        openAiPromptRateInrPer1k: promptRateInrPer1k,
        openAiCompletionRateInrPer1k: completionRateInrPer1k,
      },
      summary: {
        totalCompanies,
        activeCompanies,
        expiredCompanies,
        totalUsers,
        totalAdmins,
        totalTranscriptionsLifetime,
        totalTranscriptionHoursLifetime,
        totalOpenAiTokens,
        totalOpenAiPromptTokens,
        totalOpenAiCompletionTokens,
        totalOpenAiCalls,
        totalTranscriptionExpenseInr,
        totalOpenAiCostInr,
        totalExpenseInr,
        totalRevenueInr,
      },
      series,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Founder analytics error:", error);
    return NextResponse.json({ error: "Failed to load analytics" }, { status: 500 });
  }
}
