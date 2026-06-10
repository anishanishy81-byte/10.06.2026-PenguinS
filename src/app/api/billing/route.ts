import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { sendPlanUpgradeRequestEmail } from "@/lib/support-mail";
import { writeAuditLog } from "@/lib/audit";

const PLAN_TYPES = ["STARTER", "PRO", "ENTERPRISE"] as const;
const BILLING_CYCLES = ["MONTHLY", "YEARLY"] as const;

type PlanType = (typeof PLAN_TYPES)[number];
type BillingCycle = (typeof BILLING_CYCLES)[number];

const PRICING_INR: Record<Exclude<PlanType, "ENTERPRISE">, Record<BillingCycle, number>> = {
  STARTER: { MONTHLY: 2799, YEARLY: 26870 },
  PRO: { MONTHLY: 4599, YEARLY: 44150 },
};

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

const normalizeIsoDate = (value: unknown): string | null => {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
};

const getMonthlyEquivalent = (planType: PlanType, billingCycle: BillingCycle): number | null => {
  if (planType === "ENTERPRISE") {
    return null;
  }

  const amount = PRICING_INR[planType][billingCycle];
  if (billingCycle === "YEARLY") {
    return Math.round((amount / 12) * 100) / 100;
  }
  return amount;
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, {
      includeTenantName: true,
      skipBillingCheck: true,
    });

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (profile.role !== "ADMIN") {
      return NextResponse.json(
        { error: "This endpoint is for company admin accounts only." },
        { status: 403 }
      );
    }

    if (!profile.tenantId) {
      return NextResponse.json({ error: "No tenant associated with this account." }, { status: 400 });
    }

    const tenantRef = adminDb.collection("tenants").doc(profile.tenantId);
    const tenantDoc = await tenantRef.get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const billingRaw = (tenantData.billing || {}) as Record<string, unknown>;

    const planType = normalizePlanType(billingRaw.planType);
    const billingCycle = normalizeBillingCycle(billingRaw.billingCycle);
    const planStartDate =
      normalizeIsoDate(billingRaw.planStartDate) || normalizeIsoDate(tenantData.createdAt) || new Date().toISOString();
    const planEndDate = normalizeIsoDate(billingRaw.planEndDate);
    const status = billingRaw.status === "EXPIRED" ? "EXPIRED" : "ACTIVE";

    const paymentSnapshot = await tenantRef
      .collection("payments")
      .orderBy("createdAt", "desc")
      .limit(24)
      .get();

    const payments = paymentSnapshot.docs.map((doc) => {
      const data = doc.data() as Record<string, unknown>;
      return {
        id: doc.id,
        planType: normalizePlanType(data.planType),
        billingCycle: normalizeBillingCycle(data.billingCycle),
        periodStartDate: normalizeIsoDate(data.periodStartDate),
        periodEndDate: normalizeIsoDate(data.periodEndDate),
        amountInr: typeof data.amountInr === "number" ? data.amountInr : null,
        createdAt: normalizeIsoDate(data.createdAt),
      };
    });

    return NextResponse.json({
      company: {
        tenantId: profile.tenantId,
        tenantName: profile.tenantName || tenantData.name || profile.tenantId,
        companyEmail:
          typeof tenantData.companyEmail === "string" && tenantData.companyEmail.trim()
            ? tenantData.companyEmail.trim()
            : null,
      },
      billing: {
        planType,
        billingCycle,
        planStartDate,
        planEndDate,
        status,
        monthlyEquivalentInr: getMonthlyEquivalent(planType, billingCycle),
      },
      payments,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Billing details fetch error:", error);
    return NextResponse.json({ error: "Failed to fetch billing details" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, {
      includeTenantName: true,
      skipBillingCheck: true,
    });

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (profile.role !== "ADMIN") {
      return NextResponse.json(
        { error: "This endpoint is for company admin accounts only." },
        { status: 403 }
      );
    }

    if (!profile.tenantId) {
      return NextResponse.json({ error: "No tenant associated with this account." }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));

    const requestedPlanType = normalizePlanType(body.requestedPlanType);
    const requestedBillingCycle = normalizeBillingCycle(body.requestedBillingCycle);
    const note =
      typeof body.note === "string" && body.note.trim()
        ? body.note.trim().slice(0, 2000)
        : null;

    const tenantRef = adminDb.collection("tenants").doc(profile.tenantId);
    const tenantDoc = await tenantRef.get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const billingRaw = (tenantData.billing || {}) as Record<string, unknown>;

    const currentPlanType = normalizePlanType(billingRaw.planType);
    const currentBillingCycle = normalizeBillingCycle(billingRaw.billingCycle);

    const requestId = randomUUID();
    const nowIso = new Date().toISOString();

    await tenantRef.collection("upgrade_requests").doc(requestId).set({
      id: requestId,
      tenantId: profile.tenantId,
      tenantName:
        (typeof tenantData.name === "string" && tenantData.name.trim())
          ? tenantData.name.trim()
          : profile.tenantName || profile.tenantId,
      requesterUid: profile.uid,
      requesterName: profile.name || profile.email || "Unknown",
      requesterEmail: profile.email || null,
      requesterRole: profile.role,
      currentPlanType,
      currentBillingCycle,
      requestedPlanType,
      requestedBillingCycle,
      note,
      status: "PENDING",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await sendPlanUpgradeRequestEmail({
      tenantName:
        (typeof tenantData.name === "string" && tenantData.name.trim())
          ? tenantData.name.trim()
          : profile.tenantName || profile.tenantId,
      tenantId: profile.tenantId,
      requesterName: profile.name || profile.email || "Unknown",
      requesterEmail: profile.email || "unknown@unknown",
      currentPlanType,
      currentBillingCycle,
      requestedPlanType,
      requestedBillingCycle,
      note,
    }).catch((error) => {
      console.warn("Failed to send plan upgrade request email:", error);
    });

    await writeAuditLog({
      action: "company.plan.upgrade.request",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: profile.tenantId,
      target: {
        type: "company",
        id: profile.tenantId,
        label:
          (typeof tenantData.name === "string" && tenantData.name.trim())
            ? tenantData.name.trim()
            : profile.tenantId,
      },
      metadata: {
        requestId,
        currentPlanType,
        currentBillingCycle,
        requestedPlanType,
        requestedBillingCycle,
      },
    });

    return NextResponse.json({
      message: "Upgrade request sent to superadmin successfully.",
      requestId,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Billing upgrade request error:", error);
    return NextResponse.json({ error: "Failed to send upgrade request" }, { status: 500 });
  }
}
