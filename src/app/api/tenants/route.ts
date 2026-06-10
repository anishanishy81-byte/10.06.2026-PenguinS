import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import { normalizeTenantAccessPolicy } from "@/lib/permissions";
import { sendCompanyCreatedEmail } from "@/lib/company-onboarding-mail";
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

// Create a new company (tenant)
export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      companyName,
      logo, // base64 data URL string
      companyEmail,
      industry,
      address,
      phone,
      website,
      maxAdmins,
      maxUsers,
      maxTranscriptionHours,
      maxOpenAITokens,
      maxConcurrentSessions,
      accessPolicy,
      planType,
      billingCycle,
      planStartDate,
    } = body;

    if (!companyName) {
      return NextResponse.json(
        { error: "Company name is required" },
        { status: 400 }
      );
    }

    const normalizeLimit = (value: any) => {
      if (value === null || value === undefined || value === "") return null;
      const parsed = Number(value);
      if (Number.isNaN(parsed) || parsed < 0) return null;
      return parsed;
    };

    const limits = {
      maxAdmins: normalizeLimit(maxAdmins),
      maxUsers: normalizeLimit(maxUsers),
      maxTranscriptionHours: normalizeLimit(maxTranscriptionHours),
      maxOpenAITokens: normalizeLimit(maxOpenAITokens),
      maxConcurrentSessions: normalizeLimit(maxConcurrentSessions),
    };

    const resolvedPlanType = normalizePlanType(planType);
    const resolvedBillingCycle = normalizeBillingCycle(billingCycle);
    const resolvedPlanStartDate = normalizeIsoDate(planStartDate) || new Date().toISOString();
    const resolvedPlanEndDate = computePlanEndDate(
      resolvedPlanStartDate,
      resolvedBillingCycle
    );

    const normalizedAccessPolicy = normalizeTenantAccessPolicy(accessPolicy);
    const tenantDocId = adminDb.collection("tenants").doc().id;

    let resolvedLogo: string | null = null;
    try {
      resolvedLogo = await resolveTenantLogo(logo, tenantDocId);
    } catch {
      return NextResponse.json({ error: "Invalid company logo." }, { status: 400 });
    }

    const slug = companyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

    // Check if company already exists (by slug)
    const existingTenant = await adminDb
      .collection("tenants")
      .where("slug", "==", slug)
      .limit(1)
      .get();

    if (!existingTenant.empty) {
      return NextResponse.json(
        { error: "A company with this name already exists" },
        { status: 400 }
      );
    }

    // Create company (tenant) document
    const tenantRef = adminDb.collection("tenants").doc(tenantDocId);
    await tenantRef.set({
      name: companyName,
      slug,
      logo: resolvedLogo,
      companyEmail: typeof companyEmail === "string" ? companyEmail.trim() || null : null,
      industry: industry || null,
      address: address || null,
      phone: phone || null,
      website: website || null,
      active: true,
      limits,
      billing: {
        planType: resolvedPlanType,
        billingCycle: resolvedBillingCycle,
        planStartDate: resolvedPlanStartDate,
        planEndDate: resolvedPlanEndDate,
        status: "ACTIVE",
        reminderSentForEndDate: null,
        expirySentForEndDate: null,
        lastPaymentAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      accessPolicy: normalizedAccessPolicy,
      usage: {
        transcriptionHours: 0,
        openaiTokens: 0,
        openaiPromptTokens: 0,
        openaiCompletionTokens: 0,
        openaiCalls: 0,
        transcriptionCount: 0,
        userCount: 0,
        adminCount: 0,
        transcriptionSeconds: 0,
      },
      usageLifetime: {
        totalTranscriptionCount: 0,
        transcriptionCount: 0,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await writeAuditLog({
      action: "company.create",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: tenantRef.id,
      target: {
        type: "company",
        id: tenantRef.id,
        label: companyName,
      },
      metadata: {
        slug,
      },
    });

    const normalizedCompanyEmail =
      typeof companyEmail === "string" ? companyEmail.trim() : "";
    if (normalizedCompanyEmail) {
      await sendCompanyCreatedEmail({
        companyEmail: normalizedCompanyEmail,
        companyName,
        companyId: tenantRef.id,
        actorName: profile.name || profile.email || "Superadmin",
        actorEmail: profile.email || "unknown@unknown",
        industry: typeof industry === "string" ? industry : null,
        phone: typeof phone === "string" ? phone : null,
        website: typeof website === "string" ? website : null,
      }).catch((emailError) => {
        console.warn("Company created email failed:", emailError);
      });
    }

    return NextResponse.json({
      message: "Company created successfully",
      company: {
        id: tenantRef.id,
        name: companyName,
        slug,
        logo: resolvedLogo,
        industry: industry || null,
      },
    });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Company creation error:", error);
    return NextResponse.json(
      { error: "Failed to create company" },
      { status: 500 }
    );
  }
}

// List all companies
export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const tenantsSnapshot = await adminDb
      .collection("tenants")
      .orderBy("createdAt", "desc")
      .get();

    const [userRoleSnapshot, adminRoleSnapshot] = await Promise.all([
      adminDb.collection("users").where("role", "==", "USER").get(),
      adminDb.collection("users").where("role", "==", "ADMIN").get(),
    ]);

    const tenantUserCounts = new Map<string, { users: number; admins: number }>();

    const bumpCount = (tenantId: string, role: "USER" | "ADMIN") => {
      const current = tenantUserCounts.get(tenantId) || { users: 0, admins: 0 };
      if (role === "USER") {
        current.users += 1;
      } else {
        current.admins += 1;
      }
      tenantUserCounts.set(tenantId, current);
    };

    for (const doc of userRoleSnapshot.docs) {
      const data = doc.data() || {};
      const tenantId = typeof data.tenantId === "string" ? data.tenantId : "";
      if (!tenantId) continue;
      bumpCount(tenantId, "USER");
    }

    for (const doc of adminRoleSnapshot.docs) {
      const data = doc.data() || {};
      const tenantId = typeof data.tenantId === "string" ? data.tenantId : "";
      if (!tenantId) continue;
      bumpCount(tenantId, "ADMIN");
    }

    const tenants = await Promise.all(tenantsSnapshot.docs.map(async (doc) => {
      const data = doc.data();
      const usage = data.usage || {};
      const usageLifetime =
        typeof data.usageLifetime === "object" && data.usageLifetime !== null
          ? (data.usageLifetime as Record<string, unknown>)
          : {};
      const aggregatedCounts = tenantUserCounts.get(doc.id) || { users: 0, admins: 0 };
      const userCount =
        typeof usage.userCount === "number"
          ? Math.max(usage.userCount, aggregatedCounts.users)
          : aggregatedCounts.users;
      const adminCount =
        typeof usage.adminCount === "number"
          ? Math.max(usage.adminCount, aggregatedCounts.admins)
          : aggregatedCounts.admins;
      const currentPeriodCount =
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
        .doc(doc.id)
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

      const recoveredLifetimeCount = currentPeriodCount + historicalCount;
      const transcriptionCount = Math.max(lifetimeCountFromField, recoveredLifetimeCount);

      if (transcriptionCount !== lifetimeCountFromField) {
        await adminDb
          .collection("tenants")
          .doc(doc.id)
          .set(
            {
              usageLifetime: {
                ...usageLifetime,
                totalTranscriptionCount: transcriptionCount,
                transcriptionCount:
                  typeof usageLifetime.transcriptionCount === "number"
                    ? Math.max(usageLifetime.transcriptionCount, transcriptionCount)
                    : transcriptionCount,
              },
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
      }

      return {
        id: doc.id,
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
        accessPolicy: normalizeTenantAccessPolicy(data.accessPolicy),
        billing: data.billing || null,
        usage: usage || null,
        usageLifetime: {
          ...usageLifetime,
          totalTranscriptionCount: transcriptionCount,
          transcriptionCount:
            typeof usageLifetime.transcriptionCount === "number"
              ? Math.max(usageLifetime.transcriptionCount, transcriptionCount)
              : transcriptionCount,
        },
        createdAt: data.createdAt,
        _count: {
          users: userCount + adminCount,
          transcriptions: transcriptionCount,
        },
      };
    }));

    return NextResponse.json({ tenants });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    return NextResponse.json(
      { error: "Failed to fetch companies" },
      { status: 500 }
    );
  }
}
