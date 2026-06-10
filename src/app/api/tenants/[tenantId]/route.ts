import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { normalizeTenantAccessPolicy } from "@/lib/permissions";
import { resolveTenantLogo } from "@/lib/tenant-logo";
import { BillingCycle, PlanType } from "@/lib/company-billing";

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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ tenantId: string }> }
) {
  try {
    const profile = await verifyAuth(request);

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { tenantId } = await params;
    if (!tenantId) {
      return NextResponse.json({ error: "Missing company id" }, { status: 400 });
    }
    const tenantDoc = await adminDb.collection("tenants").doc(tenantId).get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const data = tenantDoc.data() || {};
    const usage = data.usage || {};
    const usageLifetime =
      typeof data.usageLifetime === "object" && data.usageLifetime !== null
        ? (data.usageLifetime as Record<string, unknown>)
        : {};
    const currentPeriodTranscriptionCount =
      typeof usage.transcriptionCount === "number" ? usage.transcriptionCount : 0;
    const lifetimeCountFromField =
      typeof usageLifetime.totalTranscriptionCount === "number"
        ? usageLifetime.totalTranscriptionCount
        : typeof usageLifetime.transcriptionCount === "number"
        ? usageLifetime.transcriptionCount
        : 0;

    let historicalCount = 0;
    const historySnapshot = await adminDb
      .collection("tenants")
      .doc(tenantId)
      .collection("billingHistory")
      .get();

    for (const historyDoc of historySnapshot.docs) {
      const historyData = historyDoc.data() || {};
      const previousUsage =
        typeof historyData.previousUsageSnapshot === "object" &&
        historyData.previousUsageSnapshot !== null
          ? (historyData.previousUsageSnapshot as Record<string, unknown>)
          : typeof historyData.previousUsage === "object" &&
            historyData.previousUsage !== null
          ? (historyData.previousUsage as Record<string, unknown>)
          : {};
      const previousCount =
        typeof previousUsage.transcriptionCount === "number"
          ? previousUsage.transcriptionCount
          : 0;
      historicalCount += previousCount;
    }

    const recoveredLifetimeCount = currentPeriodTranscriptionCount + historicalCount;
    const totalTranscriptions = Math.max(lifetimeCountFromField, recoveredLifetimeCount);

    if (totalTranscriptions !== lifetimeCountFromField) {
      await adminDb
        .collection("tenants")
        .doc(tenantId)
        .set(
          {
            usageLifetime: {
              ...usageLifetime,
              totalTranscriptionCount: totalTranscriptions,
              transcriptionCount:
                typeof usageLifetime.transcriptionCount === "number"
                  ? Math.max(usageLifetime.transcriptionCount, totalTranscriptions)
                  : totalTranscriptions,
            },
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
    }
    const transcriptionSeconds =
      typeof usage.transcriptionSeconds === "number"
        ? usage.transcriptionSeconds
        : Math.round(
            (typeof usage.transcriptionHours === "number"
              ? usage.transcriptionHours
              : 0) * 3600
          );

    return NextResponse.json({
      tenant: {
        id: tenantDoc.id,
        name: data.name,
        slug: data.slug,
        logo: data.logo || null,
        companyEmail: data.companyEmail || null,
        industry: data.industry || null,
        address: data.address || null,
        phone: data.phone || null,
        website: data.website || null,
        active: data.active !== false,
        limits: data.limits || null,
        billing: data.billing || null,
        accessPolicy: normalizeTenantAccessPolicy(data.accessPolicy),
        usage: {
          ...usage,
          transcriptionCount:
            typeof usage.transcriptionCount === "number" ? usage.transcriptionCount : 0,
          transcriptionSeconds,
          transcriptionHours: transcriptionSeconds / 3600,
          openaiTokens:
            typeof usage.openaiTokens === "number" ? usage.openaiTokens : 0,
          openaiPromptTokens:
            typeof usage.openaiPromptTokens === "number"
              ? usage.openaiPromptTokens
              : 0,
          openaiCompletionTokens:
            typeof usage.openaiCompletionTokens === "number"
              ? usage.openaiCompletionTokens
              : 0,
          openaiCalls:
            typeof usage.openaiCalls === "number" ? usage.openaiCalls : 0,
        },
        usageLifetime: {
          ...usageLifetime,
          totalTranscriptionCount: totalTranscriptions,
          transcriptionCount:
            typeof usageLifetime.transcriptionCount === "number"
              ? Math.max(usageLifetime.transcriptionCount, totalTranscriptions)
              : totalTranscriptions,
        },
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      },
    });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Fetch company error:", error);
    return NextResponse.json(
      { error: "Failed to fetch company" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ tenantId: string }> }
) {
  try {
    const profile = await verifyAuth(request);

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { tenantId } = await params;
    if (!tenantId) {
      return NextResponse.json({ error: "Missing company id" }, { status: 400 });
    }
    const body = await request.json();
    const {
      name,
      logo,
      companyEmail,
      industry,
      address,
      phone,
      website,
      active,
      limits,
      accessPolicy,
      billing,
    } = body;

    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };

    if (typeof name === "string") updates.name = name;
    if (logo !== undefined) {
      try {
        updates.logo = await resolveTenantLogo(logo, tenantId);
      } catch {
        return NextResponse.json({ error: "Invalid logo payload" }, { status: 400 });
      }
    }
    if (companyEmail !== undefined) {
      updates.companyEmail =
        typeof companyEmail === "string" ? companyEmail.trim() || null : null;
    }
    if (industry !== undefined) updates.industry = industry || null;
    if (address !== undefined) updates.address = address || null;
    if (phone !== undefined) updates.phone = phone || null;
    if (website !== undefined) updates.website = website || null;
    if (typeof active === "boolean") updates.active = active;

    if (limits && typeof limits === "object") {
      updates.limits = {
        maxAdmins:
          typeof limits.maxAdmins === "number" ? limits.maxAdmins : null,
        maxUsers: typeof limits.maxUsers === "number" ? limits.maxUsers : null,
        maxTranscriptionHours:
          typeof limits.maxTranscriptionHours === "number"
            ? limits.maxTranscriptionHours
            : null,
        maxOpenAITokens:
          typeof limits.maxOpenAITokens === "number"
            ? limits.maxOpenAITokens
            : null,
        maxConcurrentSessions:
          typeof limits.maxConcurrentSessions === "number"
            ? limits.maxConcurrentSessions
            : null,
      };
    }

    if (accessPolicy !== undefined) {
      updates.accessPolicy = normalizeTenantAccessPolicy(accessPolicy);
    }

    if (billing && typeof billing === "object") {
      const resolvedPlanType = normalizePlanType((billing as Record<string, unknown>).planType);
      const resolvedBillingCycle = normalizeBillingCycle((billing as Record<string, unknown>).billingCycle);
      const resolvedPlanStartDate =
        normalizeIsoDate((billing as Record<string, unknown>).planStartDate) ||
        new Date().toISOString();

      const resolvedPlanEndDate =
        normalizeIsoDate((billing as Record<string, unknown>).planEndDate) ||
        computePlanEndDate(resolvedPlanStartDate, resolvedBillingCycle);

      const resolvedStatus =
        (billing as Record<string, unknown>).status === "EXPIRED"
          ? "EXPIRED"
          : "ACTIVE";

      updates.billing = {
        ...(typeof (billing as Record<string, unknown>).lastPaymentAt === "string"
          ? { lastPaymentAt: (billing as Record<string, unknown>).lastPaymentAt }
          : {}),
        planType: resolvedPlanType,
        billingCycle: resolvedBillingCycle,
        planStartDate: resolvedPlanStartDate,
        planEndDate: resolvedPlanEndDate,
        status: resolvedStatus,
        updatedAt: new Date().toISOString(),
      };

      if (resolvedStatus === "EXPIRED") {
        updates.active = false;
      }
    }

    await adminDb.collection("tenants").doc(tenantId).set(updates, {
      merge: true,
    });

    return NextResponse.json({ message: "Company updated successfully" });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Update company error:", error);
    return NextResponse.json(
      { error: "Failed to update company" },
      { status: 500 }
    );
  }
}
