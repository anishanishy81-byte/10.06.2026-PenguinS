import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { adminDb, getAdminStorage } from "@/lib/firebase-admin";
import { writeAuditLog } from "@/lib/audit";
import { BillingCycle, PlanType } from "@/lib/company-billing";

export const runtime = "nodejs";

const normalizePlanType = (value: unknown): PlanType => {
  if (value === "STARTER" || value === "PRO" || value === "ENTERPRISE") {
    return value;
  }
  return "STARTER";
};

const normalizeBillingCycle = (value: unknown): BillingCycle => {
  if (value === "MONTHLY" || value === "YEARLY") {
    return value;
  }
  return "MONTHLY";
};

const normalizeIsoDate = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
};

const computePlanEndDate = (planStartDateIso: string, billingCycle: BillingCycle) => {
  const date = new Date(planStartDateIso);
  if (billingCycle === "YEARLY") {
    date.setFullYear(date.getFullYear() + 1);
  } else {
    date.setMonth(date.getMonth() + 1);
  }
  return date.toISOString();
};

const parseAmount = (value: FormDataEntryValue | null) => {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return Math.round(num * 100) / 100;
};

const normalizeLimit = (value: FormDataEntryValue | null) => {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return undefined;
  }

  return parsed;
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const tenantId = (url.searchParams.get("tenantId") || "").trim();

    if (!tenantId) {
      return NextResponse.json({ payments: [] });
    }

    const snapshot = await adminDb
      .collection("tenants")
      .doc(tenantId)
      .collection("payments")
      .orderBy("createdAt", "desc")
      .limit(30)
      .get();

    const payments = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return NextResponse.json({ payments });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Fetch payments error:", error);
    return NextResponse.json({ error: "Failed to fetch payments" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const formData = await request.formData();

    const tenantIdRaw = formData.get("tenantId");
    const tenantId = typeof tenantIdRaw === "string" ? tenantIdRaw.trim() : "";
    if (!tenantId) {
      return NextResponse.json({ error: "tenantId is required" }, { status: 400 });
    }

    const planType = normalizePlanType(formData.get("planType"));
    const billingCycle = normalizeBillingCycle(formData.get("billingCycle"));
    const planStartDateIso =
      normalizeIsoDate(formData.get("planStartDate")) || new Date().toISOString();
    const planEndDateIso = computePlanEndDate(planStartDateIso, billingCycle);

    const amountInr = parseAmount(formData.get("amountInr"));
    const maxAdmins = normalizeLimit(formData.get("maxAdmins"));
    const maxUsers = normalizeLimit(formData.get("maxUsers"));
    const maxTranscriptionHours = normalizeLimit(formData.get("maxTranscriptionHours"));
    const maxOpenAITokens = normalizeLimit(formData.get("maxOpenAITokens"));
    const maxConcurrentSessions = normalizeLimit(formData.get("maxConcurrentSessions"));
    const notesRaw = formData.get("notes");
    const notes =
      typeof notesRaw === "string" && notesRaw.trim()
        ? notesRaw.trim().slice(0, 5000)
        : null;

    const screenshot = formData.get("screenshot");
    if (!(screenshot instanceof File)) {
      return NextResponse.json({ error: "Payment screenshot is required." }, { status: 400 });
    }

    if (screenshot.size <= 0) {
      return NextResponse.json({ error: "Uploaded screenshot is empty." }, { status: 400 });
    }

    if (screenshot.size > 8 * 1024 * 1024) {
      return NextResponse.json({ error: "Screenshot must be 8MB or less." }, { status: 400 });
    }

    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(screenshot.type)) {
      return NextResponse.json(
        { error: "Screenshot must be PNG, JPG, or WEBP." },
        { status: 400 }
      );
    }

    const tenantRef = adminDb.collection("tenants").doc(tenantId);
    const tenantDoc = await tenantRef.get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const previousBilling = ((tenantData.billing || {}) as Record<string, unknown>) || {};
    const previousLimits = ((tenantData.limits || {}) as Record<string, unknown>) || {};
    const previousUsage = ((tenantData.usage || {}) as Record<string, unknown>) || {};
    const previousUsageLifetime =
      typeof tenantData.usageLifetime === "object" && tenantData.usageLifetime !== null
        ? (tenantData.usageLifetime as Record<string, unknown>)
        : {};
    const existingLifetimeTranscriptionCount =
      typeof previousUsageLifetime.totalTranscriptionCount === "number"
        ? previousUsageLifetime.totalTranscriptionCount
        : typeof previousUsageLifetime.transcriptionCount === "number"
        ? previousUsageLifetime.transcriptionCount
        : 0;
    const currentPeriodTranscriptionCountBeforeReset =
      typeof previousUsage.transcriptionCount === "number"
        ? previousUsage.transcriptionCount
        : 0;
    const preservedLifetimeTranscriptionCount = Math.max(
      existingLifetimeTranscriptionCount,
      currentPeriodTranscriptionCountBeforeReset
    );
    const tenantName =
      typeof tenantData.name === "string" && tenantData.name.trim()
        ? tenantData.name
        : tenantId;

    const storageBucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    if (!storageBucketName) {
      return NextResponse.json(
        { error: "Storage not configured. Missing NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET." },
        { status: 500 }
      );
    }

    const paymentId = randomUUID();
    const extension =
      screenshot.type === "image/png"
        ? "png"
        : screenshot.type === "image/webp"
        ? "webp"
        : "jpg";

    const storagePath = `payments/${tenantId}/${paymentId}.${extension}`;
    const bytes = Buffer.from(await screenshot.arrayBuffer());

    const storage = getAdminStorage();
    const bucket = storage.bucket(storageBucketName);
    const fileRef = bucket.file(storagePath);

    await fileRef.save(bytes, {
      metadata: {
        contentType: screenshot.type,
        metadata: {
          tenantId,
          uploadedBy: profile.uid,
          planType,
          billingCycle,
        },
      },
    });

    const [screenshotUrl] = await fileRef.getSignedUrl({
      action: "read",
      expires: Date.now() + 1000 * 60 * 60 * 24 * 180,
    });

    const nowIso = new Date().toISOString();

    await tenantRef.collection("payments").doc(paymentId).set({
      id: paymentId,
      tenantId,
      tenantName,
      planType,
      billingCycle,
      periodStartDate: planStartDateIso,
      periodEndDate: planEndDateIso,
      amountInr,
      notes,
      screenshotStoragePath: storagePath,
      screenshotUrl,
      screenshotFileName: screenshot.name,
      createdAt: nowIso,
      createdBy: {
        uid: profile.uid,
        email: profile.email || null,
        name: profile.name || null,
      },
    });

    const historyRef = tenantRef.collection("billingHistory").doc();
    await historyRef.set({
      id: historyRef.id,
      event: "PAYMENT_REACTIVATION",
      replacedByPaymentId: paymentId,
      previousBilling: {
        planType:
          previousBilling.planType === "STARTER" ||
          previousBilling.planType === "PRO" ||
          previousBilling.planType === "ENTERPRISE"
            ? previousBilling.planType
            : null,
        billingCycle:
          previousBilling.billingCycle === "MONTHLY" || previousBilling.billingCycle === "YEARLY"
            ? previousBilling.billingCycle
            : null,
        planStartDate: normalizeIsoDate(previousBilling.planStartDate),
        planEndDate: normalizeIsoDate(previousBilling.planEndDate),
        status:
          previousBilling.status === "ACTIVE" || previousBilling.status === "EXPIRED"
            ? previousBilling.status
            : null,
      },
      previousLimits: {
        maxAdmins:
          typeof previousLimits.maxAdmins === "number" ? previousLimits.maxAdmins : null,
        maxUsers: typeof previousLimits.maxUsers === "number" ? previousLimits.maxUsers : null,
        maxTranscriptionHours:
          typeof previousLimits.maxTranscriptionHours === "number"
            ? previousLimits.maxTranscriptionHours
            : null,
        maxOpenAITokens:
          typeof previousLimits.maxOpenAITokens === "number"
            ? previousLimits.maxOpenAITokens
            : null,
        maxConcurrentSessions:
          typeof previousLimits.maxConcurrentSessions === "number"
            ? previousLimits.maxConcurrentSessions
            : null,
      },
      previousUsageSnapshot: {
        transcriptionHours:
          typeof previousUsage.transcriptionHours === "number"
            ? previousUsage.transcriptionHours
            : 0,
        transcriptionSeconds:
          typeof previousUsage.transcriptionSeconds === "number"
            ? previousUsage.transcriptionSeconds
            : 0,
        transcriptionCount:
          typeof previousUsage.transcriptionCount === "number"
            ? previousUsage.transcriptionCount
            : 0,
        openaiTokens:
          typeof previousUsage.openaiTokens === "number" ? previousUsage.openaiTokens : 0,
        openaiPromptTokens:
          typeof previousUsage.openaiPromptTokens === "number"
            ? previousUsage.openaiPromptTokens
            : 0,
        openaiCompletionTokens:
          typeof previousUsage.openaiCompletionTokens === "number"
            ? previousUsage.openaiCompletionTokens
            : 0,
        openaiCalls:
          typeof previousUsage.openaiCalls === "number" ? previousUsage.openaiCalls : 0,
      },
      previousUsage: {
        transcriptionHours:
          typeof previousUsage.transcriptionHours === "number"
            ? previousUsage.transcriptionHours
            : 0,
        transcriptionSeconds:
          typeof previousUsage.transcriptionSeconds === "number"
            ? previousUsage.transcriptionSeconds
            : 0,
        transcriptionCount:
          typeof previousUsage.transcriptionCount === "number"
            ? previousUsage.transcriptionCount
            : 0,
        openaiTokens:
          typeof previousUsage.openaiTokens === "number" ? previousUsage.openaiTokens : 0,
        openaiPromptTokens:
          typeof previousUsage.openaiPromptTokens === "number"
            ? previousUsage.openaiPromptTokens
            : 0,
        openaiCompletionTokens:
          typeof previousUsage.openaiCompletionTokens === "number"
            ? previousUsage.openaiCompletionTokens
            : 0,
        openaiCalls:
          typeof previousUsage.openaiCalls === "number" ? previousUsage.openaiCalls : 0,
      },
      createdAt: nowIso,
      createdBy: {
        uid: profile.uid,
        email: profile.email || null,
        name: profile.name || null,
      },
    });

    const nextLimits: Record<string, number | null> = {
      maxAdmins:
        maxAdmins !== undefined
          ? maxAdmins
          : typeof previousLimits.maxAdmins === "number"
          ? previousLimits.maxAdmins
          : null,
      maxUsers:
        maxUsers !== undefined
          ? maxUsers
          : typeof previousLimits.maxUsers === "number"
          ? previousLimits.maxUsers
          : null,
      maxTranscriptionHours:
        maxTranscriptionHours !== undefined
          ? maxTranscriptionHours
          : typeof previousLimits.maxTranscriptionHours === "number"
          ? previousLimits.maxTranscriptionHours
          : null,
      maxOpenAITokens:
        maxOpenAITokens !== undefined
          ? maxOpenAITokens
          : typeof previousLimits.maxOpenAITokens === "number"
          ? previousLimits.maxOpenAITokens
          : null,
      maxConcurrentSessions:
        maxConcurrentSessions !== undefined
          ? maxConcurrentSessions
          : typeof previousLimits.maxConcurrentSessions === "number"
          ? previousLimits.maxConcurrentSessions
          : null,
    };

    await tenantRef.set(
      {
        active: true,
        limits: nextLimits,
        billing: {
          planType,
          billingCycle,
          planStartDate: planStartDateIso,
          planEndDate: planEndDateIso,
          status: "ACTIVE",
          reminderSentForEndDate: null,
          expirySentForEndDate: null,
          lastPaymentAt: nowIso,
          lastPaymentId: paymentId,
          updatedAt: nowIso,
        },
        usage: {
          ...(typeof tenantData.usage === "object" && tenantData.usage !== null
            ? (tenantData.usage as Record<string, unknown>)
            : {}),
          transcriptionHours: 0,
          transcriptionSeconds: 0,
          transcriptionCount: 0,
          openaiTokens: 0,
          openaiPromptTokens: 0,
          openaiCompletionTokens: 0,
          openaiCalls: 0,
        },
        usageLifetime: {
          ...previousUsageLifetime,
          totalTranscriptionCount: preservedLifetimeTranscriptionCount,
          transcriptionCount: preservedLifetimeTranscriptionCount,
        },
        updatedAt: nowIso,
      },
      { merge: true }
    );

    await writeAuditLog({
      action: "company.payment.update",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId,
      target: {
        type: "company",
        id: tenantId,
        label: tenantName,
      },
      metadata: {
        paymentId,
        planType,
        billingCycle,
        periodStartDate: planStartDateIso,
        periodEndDate: planEndDateIso,
        amountInr,
        billingHistoryId: historyRef.id,
        limits: nextLimits,
        usageReset: {
          transcriptionHours: true,
          transcriptionSeconds: true,
          transcriptionCount: true,
          openaiTokens: true,
          openaiPromptTokens: true,
          openaiCompletionTokens: true,
          openaiCalls: true,
        },
      },
    });

    return NextResponse.json({
      message: "Payment recorded and company access reactivated.",
      payment: {
        id: paymentId,
        tenantId,
        tenantName,
        planType,
        billingCycle,
        periodStartDate: planStartDateIso,
        periodEndDate: planEndDateIso,
        amountInr,
        screenshotUrl,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Create payment error:", error);
    return NextResponse.json({ error: "Failed to save payment" }, { status: 500 });
  }
}
