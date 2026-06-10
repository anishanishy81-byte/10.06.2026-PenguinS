import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { google } from "googleapis";

const SPREADSHEET_ID = (process.env.GOOGLE_SHEETS_PRICING_SPREADSHEET_ID || "").trim();
const STARTER_SHEET_NAME = (process.env.GOOGLE_SHEETS_PRICING_STARTER_SHEET_NAME || "Starter").trim();
const PRO_SHEET_NAME = (process.env.GOOGLE_SHEETS_PRICING_PRO_SHEET_NAME || "Pro").trim();
const ENTERPRISE_SHEET_NAME = (process.env.GOOGLE_SHEETS_PRICING_ENTERPRISE_SHEET_NAME || "Enterprise").trim();
const DEMO_START_FREE_SHEET_NAME = (process.env.GOOGLE_SHEETS_PRICING_DEMO_START_FREE_SHEET_NAME || "DemoStartFree").trim();
const ROOT_EMAIL = (process.env.ROOT_SUPERADMIN_EMAIL || "").trim().toLowerCase();

const SHEET_HEADERS = [
  "submittedAt",
  "submissionType",
  "leadIntent",
  "plan",
  "billingCycle",
  "fullName",
  "workEmail",
  "organizationName",
  "jobTitle",
  "teamSize",
  "monthlyVolume",
  "tenantCount",
  "heardFrom",
  "notes",
  "sourcePage",
  "ip",
  "userAgent",
];

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const clean = (value: unknown, max = 5000) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const sanitizeSmtpCredential = (value?: string) => value?.trim().replace(/\s+/g, "");

const getTransporter = () => {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || "587");
  const user = sanitizeSmtpCredential(process.env.SMTP_USER);
  const pass = sanitizeSmtpCredential(process.env.SMTP_PASS);

  if (!host || !user || !pass) return null;

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
};

type LeadPayload = {
  submissionType: "starter-pro" | "enterprise" | "demo-start-free";
  leadIntent: "starter" | "pro" | "enterprise" | "demo" | "start-free";
  plan: "starter" | "pro" | "enterprise" | "demo" | "start-free";
  billingCycle: "monthly" | "annual" | "custom";
  fullName: string;
  workEmail: string;
  organizationName: string;
  jobTitle: string;
  teamSize: string;
  monthlyVolume: string;
  tenantCount: string;
  notes: string;
  heardFrom: string;
  sourcePage: string;
  submittedAt: string;
  userAgent: string;
  ip: string;
};

const getPlanSheetName = (plan: LeadPayload["plan"]) => {
  if (plan === "demo" || plan === "start-free") return DEMO_START_FREE_SHEET_NAME;
  if (plan === "enterprise") return ENTERPRISE_SHEET_NAME;
  if (plan === "pro") return PRO_SHEET_NAME;
  return STARTER_SHEET_NAME;
};

const ensureSheetWithHeaders = async (
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
  sheetName: string
) => {
  const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId });
  const existingTitles = new Set(
    (spreadsheet.data.sheets || [])
      .map((sheet) => sheet.properties?.title)
      .filter((title): title is string => Boolean(title))
  );

  if (!existingTitles.has(sheetName)) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: sheetName } } }],
      },
    });
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `${sheetName}!A1:Q1`,
    valueInputOption: "RAW",
    requestBody: {
      values: [SHEET_HEADERS],
    },
  });
};

const saveLeadToGoogleSheets = async (lead: LeadPayload) => {
  if (!SPREADSHEET_ID) {
    throw new Error("GOOGLE_SHEETS_PRICING_SPREADSHEET_ID is not configured.");
  }

  const serviceAccountRaw = (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "").trim();
  if (!serviceAccountRaw) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY is required for Google Sheets API access.");
  }

  let serviceAccount: { client_email?: string; private_key?: string } = {};
  try {
    serviceAccount = JSON.parse(serviceAccountRaw);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY is not valid JSON.");
  }

  const clientEmail = serviceAccount.client_email;
  const privateKey = serviceAccount.private_key?.replace(/\\n/g, "\n");

  if (!clientEmail || !privateKey) {
    throw new Error("Service account credentials are incomplete (missing client_email/private_key).");
  }

  const auth = new google.auth.JWT({
    email: clientEmail,
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });

  const sheets = google.sheets({ version: "v4", auth });
  const targetSheetName = getPlanSheetName(lead.plan);

  const row = [
    lead.submittedAt,
    lead.submissionType,
    lead.leadIntent,
    lead.plan,
    lead.billingCycle,
    lead.fullName,
    lead.workEmail,
    lead.organizationName,
    lead.jobTitle,
    lead.teamSize,
    lead.monthlyVolume,
    lead.tenantCount,
    lead.heardFrom,
    lead.notes,
    lead.sourcePage,
    lead.ip,
    lead.userAgent,
  ];

  try {
    await ensureSheetWithHeaders(sheets, SPREADSHEET_ID, targetSheetName);

    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `${targetSheetName}!A:Q`,
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: {
        values: [row],
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown Sheets API error";
    throw new Error(
      `Failed to save to Google Sheets API. ${message}. Ensure the sheet is shared with ${clientEmail}.`
    );
  }
};

const sendLeadEmails = async (lead: LeadPayload) => {
  const transporter = getTransporter();
  if (!transporter) {
    throw new Error("SMTP is not configured.");
  }

  if (!ROOT_EMAIL) {
    throw new Error("ROOT_SUPERADMIN_EMAIL is not configured.");
  }

  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();
  const planLabel =
    lead.plan === "enterprise"
      ? "Enterprise"
      : lead.plan === "demo"
      ? "Demo"
      : lead.plan === "start-free"
      ? "Start Free"
      : lead.plan === "pro"
      ? "Pro"
      : "Starter";

  const adminSubject = `[Pricing Lead] ${planLabel} • ${lead.organizationName}`;
  const adminText = [
    `New pricing lead received.`,
    `Submission Type: ${lead.submissionType}`,
    `Lead Intent: ${lead.leadIntent}`,
    `Plan: ${planLabel}`,
    `Billing: ${lead.billingCycle}`,
    `Name: ${lead.fullName}`,
    `Work Email: ${lead.workEmail}`,
    `Organization: ${lead.organizationName}`,
    `Job Title: ${lead.jobTitle || "—"}`,
    `Team Size: ${lead.teamSize || "—"}`,
    `Expected Monthly Volume: ${lead.monthlyVolume || "—"}`,
    `Tenant Count: ${lead.tenantCount || "—"}`,
    `Heard From: ${lead.heardFrom || "—"}`,
    `Notes: ${lead.notes || "—"}`,
    `Submitted At: ${lead.submittedAt}`,
    `Source Page: ${lead.sourcePage}`,
  ].join("\n");

  const applicantSubject = `We received your PenguinScribe ${planLabel} request`;
  const applicantText = [
    `Hi ${lead.fullName},`,
    "",
    `Thank you for your interest in PenguinScribe (${planLabel} plan).`,
    "We have received your request and our team will get back to you within 1 business day.",
    "",
    `Organization: ${lead.organizationName}`,
    `Billing preference: ${lead.billingCycle}`,
    "",
    "Regards,",
    "PenguinScribe Team",
  ].join("\n");

  await transporter.sendMail({
    from,
    to: ROOT_EMAIL,
    subject: adminSubject,
    text: adminText,
  });

  await transporter.sendMail({
    from,
    to: lead.workEmail,
    subject: applicantSubject,
    text: applicantText,
  });
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const submissionTypeRaw = clean(body?.submissionType, 40).toLowerCase();
    const submissionType: LeadPayload["submissionType"] =
      submissionTypeRaw === "enterprise"
        ? "enterprise"
        : submissionTypeRaw === "demo-start-free"
        ? "demo-start-free"
        : "starter-pro";

    const planRaw = clean(body?.plan, 20).toLowerCase();
    const plan: LeadPayload["plan"] =
      planRaw === "enterprise"
        ? "enterprise"
        : planRaw === "pro"
        ? "pro"
        : planRaw === "demo"
        ? "demo"
        : planRaw === "start-free"
        ? "start-free"
        : "starter";

    const leadIntentRaw = clean(body?.leadIntent, 30).toLowerCase();
    const leadIntent: LeadPayload["leadIntent"] =
      leadIntentRaw === "enterprise"
        ? "enterprise"
        : leadIntentRaw === "pro"
        ? "pro"
        : leadIntentRaw === "demo"
        ? "demo"
        : leadIntentRaw === "start-free"
        ? "start-free"
        : plan === "enterprise"
        ? "enterprise"
        : plan === "pro"
        ? "pro"
        : plan === "demo"
        ? "demo"
        : plan === "start-free"
        ? "start-free"
        : "starter";

    const billingRaw = clean(body?.billingCycle, 20).toLowerCase();
    const billingCycle: LeadPayload["billingCycle"] =
      billingRaw === "annual" ? "annual" : billingRaw === "custom" ? "custom" : "monthly";

    const fullName = clean(body?.fullName, 120);
    const workEmail = clean(body?.workEmail, 160).toLowerCase();
    const organizationName = clean(body?.organizationName, 180);
    const jobTitle = clean(body?.jobTitle, 120);
    const teamSize = clean(body?.teamSize, 40);
    const monthlyVolume = clean(body?.monthlyVolume, 80);
    const tenantCount = clean(body?.tenantCount, 40);
    const notes = clean(body?.notes, 4000);
    const heardFrom = clean(body?.heardFrom, 160);

    if (!fullName || !workEmail || !organizationName || !teamSize || !monthlyVolume) {
      return NextResponse.json(
        { error: "Missing required fields." },
        { status: 400 }
      );
    }

    if (!isEmail(workEmail)) {
      return NextResponse.json({ error: "Invalid work email." }, { status: 400 });
    }

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    const lead: LeadPayload = {
      submissionType,
      leadIntent,
      plan,
      billingCycle,
      fullName,
      workEmail,
      organizationName,
      jobTitle,
      teamSize,
      monthlyVolume,
      tenantCount,
      notes,
      heardFrom,
      sourcePage: "/marketing/pricing.html",
      submittedAt: new Date().toISOString(),
      userAgent: clean(request.headers.get("user-agent"), 300),
      ip,
    };

    await saveLeadToGoogleSheets(lead);

    let emailWarning: string | null = null;
    try {
      await sendLeadEmails(lead);
    } catch (error: unknown) {
      emailWarning = "Failed to send pricing lead emails.";
      console.warn("Pricing lead email send warning:", error);
    }

    return NextResponse.json({
      ok: true,
      message: "Lead submitted successfully.",
      emailWarning,
    });
  } catch (error: unknown) {
    console.error("Pricing lead submission error:", error);
    return NextResponse.json(
      { error: "Failed to submit pricing lead." },
      { status: 500 }
    );
  }
}
