import { adminDb } from "@/lib/firebase-admin";
import { sendCompanyBillingAlertEmail } from "@/lib/company-onboarding-mail";

export type PlanType = "STARTER" | "PRO" | "ENTERPRISE";
export type BillingCycle = "MONTHLY" | "YEARLY";
export type BillingStatus = "ACTIVE" | "EXPIRED";

type TenantBillingRecord = {
  planType?: unknown;
  billingCycle?: unknown;
  planStartDate?: unknown;
  planEndDate?: unknown;
  status?: unknown;
  lastPaymentAt?: unknown;
  reminderSentForEndDate?: unknown;
  expirySentForEndDate?: unknown;
};

type EvaluateBillingParams = {
  tenantId: string;
  tenantData: Record<string, unknown>;
};

type BillingEvaluation = {
  expired: boolean;
  planType: PlanType;
  billingCycle: BillingCycle;
  planStartDateIso: string;
  planEndDateIso: string;
  daysLeft: number;
};

const DEFAULT_PLAN_TYPE: PlanType = "STARTER";
const DEFAULT_BILLING_CYCLE: BillingCycle = "MONTHLY";
const REMINDER_DAYS_BEFORE_EXPIRY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

const PRICING_INR: Record<Exclude<PlanType, "ENTERPRISE">, Record<BillingCycle, number>> = {
  STARTER: {
    MONTHLY: 2799,
    YEARLY: 26870,
  },
  PRO: {
    MONTHLY: 4599,
    YEARLY: 44150,
  },
};

const normalizePlanType = (value: unknown): PlanType => {
  if (value === "STARTER" || value === "PRO" || value === "ENTERPRISE") {
    return value;
  }
  return DEFAULT_PLAN_TYPE;
};

const normalizeBillingCycle = (value: unknown): BillingCycle => {
  if (value === "MONTHLY" || value === "YEARLY") {
    return value;
  }
  return DEFAULT_BILLING_CYCLE;
};

const asIsoDate = (value: unknown): string | null => {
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
  const start = new Date(planStartDateIso);
  const end = new Date(start);

  if (billingCycle === "YEARLY") {
    end.setFullYear(end.getFullYear() + 1);
  } else {
    end.setMonth(end.getMonth() + 1);
  }

  return end.toISOString();
};

const getReadableBillingType = (billingCycle: BillingCycle) =>
  billingCycle === "YEARLY" ? "Yearly" : "Monthly";

const getPaymentLine = (planType: PlanType, billingCycle: BillingCycle) => {
  if (planType === "ENTERPRISE") {
    return "Enterprise custom billing applies as per your contract.";
  }

  const amount = PRICING_INR[planType][billingCycle];
  const cycleLabel = billingCycle === "YEARLY" ? "year" : "month";
  return `Current ${planType} ${getReadableBillingType(billingCycle)} payment: INR ${amount} per ${cycleLabel}.`;
};

const buildBillingEvaluation = (
  tenantData: Record<string, unknown>
): BillingEvaluation => {
  const billingRaw = (tenantData.billing || {}) as TenantBillingRecord;

  const planType = normalizePlanType(billingRaw.planType);
  const billingCycle = normalizeBillingCycle(billingRaw.billingCycle);

  const createdAtIso =
    asIsoDate(tenantData.createdAt) ||
    new Date().toISOString();

  const planStartDateIso = asIsoDate(billingRaw.planStartDate) || createdAtIso;
  const planEndDateIso =
    asIsoDate(billingRaw.planEndDate) ||
    computePlanEndDate(planStartDateIso, billingCycle);

  const now = Date.now();
  const endTs = new Date(planEndDateIso).getTime();
  const msLeft = endTs - now;
  const daysLeft = Math.ceil(msLeft / DAY_MS);

  return {
    expired: msLeft < 0,
    planType,
    billingCycle,
    planStartDateIso,
    planEndDateIso,
    daysLeft,
  };
};

export const evaluateAndSyncTenantBilling = async (
  params: EvaluateBillingParams
): Promise<BillingEvaluation> => {
  const { tenantId, tenantData } = params;

  const evaluation = buildBillingEvaluation(tenantData);

  const companyEmail =
    typeof tenantData.companyEmail === "string" ? tenantData.companyEmail.trim() : "";
  const companyName =
    typeof tenantData.name === "string" && tenantData.name.trim()
      ? tenantData.name.trim()
      : tenantId;

  const billingRaw = (tenantData.billing || {}) as TenantBillingRecord;
  const prevReminderForEndDate =
    typeof billingRaw.reminderSentForEndDate === "string"
      ? billingRaw.reminderSentForEndDate
      : null;
  const prevExpiryForEndDate =
    typeof billingRaw.expirySentForEndDate === "string"
      ? billingRaw.expirySentForEndDate
      : null;

  const status: BillingStatus = evaluation.expired ? "EXPIRED" : "ACTIVE";

  let reminderSentForEndDate = prevReminderForEndDate;
  let expirySentForEndDate = prevExpiryForEndDate;

  if (
    companyEmail &&
    evaluation.planType !== "ENTERPRISE" &&
    !evaluation.expired &&
    evaluation.daysLeft > 0 &&
    evaluation.daysLeft <= REMINDER_DAYS_BEFORE_EXPIRY &&
    prevReminderForEndDate !== evaluation.planEndDateIso
  ) {
    await sendCompanyBillingAlertEmail({
      companyEmail,
      companyName,
      companyId: tenantId,
      subjectTag: "Plan Expiry Reminder",
      title: "Your PenguinScribe Plan Is Expiring Soon",
      subtitle: `Your ${evaluation.planType} (${getReadableBillingType(
        evaluation.billingCycle
      )}) plan will expire in ${evaluation.daysLeft} day(s).`,
      sections: [
        { label: "Plan", value: evaluation.planType },
        { label: "Billing", value: getReadableBillingType(evaluation.billingCycle) },
        { label: "Plan Start", value: evaluation.planStartDateIso.slice(0, 10) },
        { label: "Plan End", value: evaluation.planEndDateIso.slice(0, 10) },
        { label: "Payment Details", value: getPaymentLine(evaluation.planType, evaluation.billingCycle) },
      ],
    }).catch((error) => {
      console.warn("Billing reminder email failed:", error);
    });

    reminderSentForEndDate = evaluation.planEndDateIso;
  }

  if (
    companyEmail &&
    evaluation.planType !== "ENTERPRISE" &&
    evaluation.expired &&
    prevExpiryForEndDate !== evaluation.planEndDateIso
  ) {
    await sendCompanyBillingAlertEmail({
      companyEmail,
      companyName,
      companyId: tenantId,
      subjectTag: "Plan Expired",
      title: "Your PenguinScribe Plan Has Expired",
      subtitle:
        "Feature access is paused. Please contact your administrator after payment update to continue service.",
      sections: [
        { label: "Plan", value: evaluation.planType },
        { label: "Billing", value: getReadableBillingType(evaluation.billingCycle) },
        { label: "Expired On", value: evaluation.planEndDateIso.slice(0, 10) },
        { label: "Payment Details", value: getPaymentLine(evaluation.planType, evaluation.billingCycle) },
        {
          label: "Next Step",
          value:
            "Ask your superadmin to update payment in Superadmin > Payments and upload proof screenshot.",
        },
      ],
    }).catch((error) => {
      console.warn("Billing expiry email failed:", error);
    });

    expirySentForEndDate = evaluation.planEndDateIso;
  }

  const currentStatus =
    billingRaw.status === "ACTIVE" || billingRaw.status === "EXPIRED"
      ? billingRaw.status
      : null;
  const currentStart = asIsoDate(billingRaw.planStartDate);
  const currentEnd = asIsoDate(billingRaw.planEndDate);

  const needsSync =
    currentStatus !== status ||
    currentStart !== evaluation.planStartDateIso ||
    currentEnd !== evaluation.planEndDateIso ||
    prevReminderForEndDate !== reminderSentForEndDate ||
    prevExpiryForEndDate !== expirySentForEndDate ||
    (typeof tenantData.active === "boolean" ? tenantData.active : true) !== !evaluation.expired;

  if (needsSync) {
    await adminDb
      .collection("tenants")
      .doc(tenantId)
      .set(
        {
          active: !evaluation.expired,
          billing: {
            planType: evaluation.planType,
            billingCycle: evaluation.billingCycle,
            planStartDate: evaluation.planStartDateIso,
            planEndDate: evaluation.planEndDateIso,
            status,
            reminderSentForEndDate,
            expirySentForEndDate,
            updatedAt: new Date().toISOString(),
          },
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
  }

  return evaluation;
};
