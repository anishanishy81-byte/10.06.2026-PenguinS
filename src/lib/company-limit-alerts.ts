import { adminDb } from "@/lib/firebase-admin";
import { sendCompanyLimitAlertEmail } from "@/lib/company-onboarding-mail";

export type CompanyLimitFeature =
  | "transcriptionHours"
  | "openaiTokens"
  | "adminCount"
  | "userCount";

type AlertLevel = 0 | 80 | 90 | 100;

type NotifyCompanyLimitParams = {
  tenantId: string;
  tenantData: Record<string, unknown>;
  feature: CompanyLimitFeature;
  currentValue: number;
  limitValue: number | null;
  actorName?: string | null;
  actorEmail?: string | null;
  eventLabel?: string;
};

const FEATURE_LABELS: Record<CompanyLimitFeature, string> = {
  transcriptionHours: "Transcription Hours",
  openaiTokens: "Formatting (OpenAI Tokens)",
  adminCount: "Admin Accounts",
  userCount: "User Accounts",
};

const FEATURE_UNITS: Record<CompanyLimitFeature, string> = {
  transcriptionHours: "hours",
  openaiTokens: "tokens",
  adminCount: "admins",
  userCount: "users",
};

const getAlertLevel = (currentValue: number, limitValue: number): AlertLevel => {
  if (limitValue <= 0) return 0;

  const ratio = currentValue / limitValue;
  if (ratio >= 1) return 100;
  if (ratio >= 0.9) return 90;
  if (ratio >= 0.8) return 80;
  return 0;
};

const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const formatValue = (feature: CompanyLimitFeature, value: number) => {
  if (feature === "transcriptionHours") {
    return value.toFixed(2);
  }
  return String(Math.max(0, Math.round(value)));
};

export const notifyCompanyLimitIfNeeded = async (
  params: NotifyCompanyLimitParams
) => {
  const {
    tenantId,
    tenantData,
    feature,
    currentValue,
    limitValue,
    actorName,
    actorEmail,
    eventLabel,
  } = params;

  if (limitValue === null || !Number.isFinite(limitValue) || limitValue <= 0) {
    return;
  }

  const companyEmail =
    typeof tenantData.companyEmail === "string" ? tenantData.companyEmail.trim() : "";
  if (!companyEmail) {
    return;
  }

  const usage =
    tenantData.usage && typeof tenantData.usage === "object"
      ? (tenantData.usage as Record<string, unknown>)
      : {};
  const limitAlerts =
    usage.limitAlerts && typeof usage.limitAlerts === "object"
      ? (usage.limitAlerts as Record<string, unknown>)
      : {};
  const previousStateRaw =
    limitAlerts[feature] && typeof limitAlerts[feature] === "object"
      ? (limitAlerts[feature] as Record<string, unknown>)
      : {};

  const previousLevelRaw = toNumber(previousStateRaw.lastLevel);
  const previousLevel: AlertLevel =
    previousLevelRaw === 80 || previousLevelRaw === 90 || previousLevelRaw === 100
      ? previousLevelRaw
      : 0;
  const previousLimitValue = toNumber(previousStateRaw.lastLimitValue);

  const currentLevel = getAlertLevel(currentValue, limitValue);
  const shouldNotify =
    currentLevel > 0 &&
    (currentLevel > previousLevel || previousLimitValue !== limitValue);

  if (shouldNotify) {
    const companyName =
      typeof tenantData.name === "string" && tenantData.name.trim()
        ? tenantData.name
        : tenantId;
    const unit = FEATURE_UNITS[feature];
    const featureLabel = FEATURE_LABELS[feature];
    const safeActorName = actorName || actorEmail || "System";
    const safeActorEmail = actorEmail || "system@penguinscribe.local";
    const severity: 80 | 90 | 100 =
      currentLevel === 100 || currentLevel === 90 ? currentLevel : 80;

    await sendCompanyLimitAlertEmail({
      companyEmail,
      companyName,
      companyId: tenantId,
      actorName: safeActorName,
      actorEmail: safeActorEmail,
      featureLabel,
      severity,
      usageValue: `${formatValue(feature, currentValue)} ${unit}`,
      limitValue: `${formatValue(feature, limitValue)} ${unit}`,
      eventLabel:
        eventLabel ||
        (currentLevel >= 100 ? "Limit exceeded" : `Reached ${currentLevel}% threshold`),
    }).catch((error) => {
      console.warn("Company limit alert email failed:", error);
    });
  }

  await adminDb
    .collection("tenants")
    .doc(tenantId)
    .set(
      {
        usage: {
          limitAlerts: {
            [feature]: {
              lastLevel: currentLevel,
              lastLimitValue: limitValue,
              lastCurrentValue: currentValue,
              lastEvaluatedAt: new Date().toISOString(),
              lastNotifiedAt: shouldNotify
                ? new Date().toISOString()
                : previousStateRaw.lastNotifiedAt || null,
            },
          },
        },
      },
      { merge: true }
    );
};
