import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { google } from "googleapis";
import { randomUUID } from "crypto";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";

const REFERRAL_SPREADSHEET_ID = (
  process.env.GOOGLE_SHEETS_REFERRAL_SPREADSHEET_ID ||
  process.env.GOOGLE_SHEETS_CONTACT_SPREADSHEET_ID ||
  process.env.GOOGLE_SHEETS_PRICING_SPREADSHEET_ID ||
  ""
).trim();
const REFERRAL_SHEET_NAME =
  (process.env.GOOGLE_SHEETS_REFERRAL_SHEET_NAME || "Referral Leads").trim();
const REFERRAL_ALERT_EMAIL = (
  process.env.REFERRAL_ALERT_EMAIL || "hello@penguinscribe.com"
).trim();

const REFERRAL_HEADERS = [
  "referralId",
  "submittedAt",
  "tenantId",
  "submittedByName",
  "submittedByEmail",
  "submittedByRole",
  "personalEmail",
  "clientName",
  "clientCompanyName",
  "clientEmail",
  "clientPhone",
  "notes",
  "policySummary",
  "sourcePage",
  "ip",
  "userAgent",
];

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const clean = (value: unknown, max = 5000) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const sanitizeSmtpCredential = (value?: string) =>
  value?.trim().replace(/\s+/g, "");

type ReferralLead = {
  id: string;
  tenantId: string;
  submittedBy: {
    uid: string;
    name: string | null;
    email: string | null;
    role: "USER" | "ADMIN";
  };
  personalEmail: string;
  clientName: string;
  clientCompanyName: string;
  clientEmail: string;
  clientPhone: string;
  notes: string;
  policySnapshot: {
    globalSharePercent: number;
    globalAnnualCapInr: number;
    perLeadAnnualCapInr: number;
    recurringUntilClientExit: boolean;
    summary: string;
  };
  sourcePage: string;
  submittedAt: string;
  userAgent: string;
  ip: string;
};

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

const getSheetsClient = async () => {
  if (!REFERRAL_SPREADSHEET_ID) {
    throw new Error(
      "GOOGLE_SHEETS_REFERRAL_SPREADSHEET_ID is not configured (and no fallback spreadsheet id found)."
    );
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

  return {
    sheets: google.sheets({ version: "v4", auth }),
    spreadsheetId: REFERRAL_SPREADSHEET_ID,
    clientEmail,
  };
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
    range: `${sheetName}!A1:P1`,
    valueInputOption: "RAW",
    requestBody: {
      values: [REFERRAL_HEADERS],
    },
  });
};

const saveReferralToGoogleSheets = async (lead: ReferralLead) => {
  const { sheets, spreadsheetId, clientEmail } = await getSheetsClient();

  const row = [
    lead.id,
    lead.submittedAt,
    lead.tenantId,
    lead.submittedBy.name || "",
    lead.submittedBy.email || "",
    lead.submittedBy.role,
    lead.personalEmail,
    lead.clientName,
    lead.clientCompanyName,
    lead.clientEmail,
    lead.clientPhone,
    lead.notes,
    lead.policySnapshot.summary,
    lead.sourcePage,
    lead.ip,
    lead.userAgent,
  ];

  try {
    await ensureSheetWithHeaders(sheets, spreadsheetId, REFERRAL_SHEET_NAME);

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${REFERRAL_SHEET_NAME}!A:P`,
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: {
        values: [row],
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown Sheets API error";
    throw new Error(
      `Failed to save referral lead to Google Sheets API. ${message}. Ensure the sheet is shared with ${clientEmail}.`
    );
  }
};

const sendReferralEmails = async (lead: ReferralLead) => {
  const transporter = getTransporter();
  if (!transporter) {
    throw new Error("SMTP is not configured.");
  }

  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();

  const adminSubject = `[Referral Program] Lead received • ${lead.clientCompanyName || lead.clientName}`;
  const adminText = [
    "Referral lead received from Refer and Earn program.",
    `Referral ID: ${lead.id}`,
    `Submitted By: ${lead.submittedBy.name || "Unknown"} <${lead.submittedBy.email || "N/A"}> (${lead.submittedBy.role})`,
    `Personal Email Entered: ${lead.personalEmail}`,
    `Client Name: ${lead.clientName}`,
    `Client Company: ${lead.clientCompanyName}`,
    `Client Email: ${lead.clientEmail}`,
    `Client Phone: ${lead.clientPhone || "—"}`,
    `Notes: ${lead.notes || "—"}`,
    `Submitted At: ${lead.submittedAt}`,
    "",
    `Policy Snapshot: ${lead.policySnapshot.summary}`,
  ].join("\n");

  const referrerSubject = `Referral received • ${lead.id}`;
  const referrerText = [
    `Hi ${lead.submittedBy.name || "there"},`,
    "",
    "We have received your referral lead under PenguinScribe Refer and Earn program.",
    `Referral ID: ${lead.id}`,
    "",
    "Submitted Lead Details:",
    `- Client Name: ${lead.clientName}`,
    `- Company: ${lead.clientCompanyName}`,
    `- Client Email: ${lead.clientEmail}`,
    `- Client Phone: ${lead.clientPhone || "—"}`,
    `- Notes: ${lead.notes || "—"}`,
    "",
    `Benefit Policy: ${lead.policySnapshot.summary}`,
    "",
    "Support contact: hello@penguinscribe.com",
    "",
    "Regards,",
    "PenguinScribe Team",
  ].join("\n");

  await transporter.sendMail({
    from,
    to: REFERRAL_ALERT_EMAIL,
    subject: adminSubject,
    text: adminText,
  });

  await transporter.sendMail({
    from,
    to: lead.personalEmail,
    subject: referrerSubject,
    text: referrerText,
  });
};

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (profile.role !== "USER" && profile.role !== "ADMIN") {
      return NextResponse.json(
        { error: "Only USER and ADMIN can submit referral leads." },
        { status: 403 }
      );
    }

    if (!profile.tenantId) {
      return NextResponse.json({ error: "No tenant assigned." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));

    const clientName = clean(body?.clientName, 160);
    const clientCompanyName = clean(body?.clientCompanyName, 180);
    const clientEmail = clean(body?.clientEmail, 160).toLowerCase();
    const clientPhone = clean(body?.clientPhone, 60);
    const personalEmail = clean(body?.personalEmail, 160).toLowerCase();
    const notes = clean(body?.notes, 4000);

    if (!clientName || !clientCompanyName || !clientEmail || !clientPhone || !personalEmail) {
      return NextResponse.json(
        { error: "Missing required fields." },
        { status: 400 }
      );
    }

    if (!isEmail(clientEmail)) {
      return NextResponse.json({ error: "Invalid client email." }, { status: 400 });
    }

    if (!isEmail(personalEmail)) {
      return NextResponse.json({ error: "Invalid personal email." }, { status: 400 });
    }

    const duplicateByEmailSnapshot = await adminDb
      .collection("referralLeads")
      .where("tenantId", "==", profile.tenantId)
      .where("clientEmail", "==", clientEmail)
      .limit(1)
      .get();

    if (!duplicateByEmailSnapshot.empty) {
      return NextResponse.json(
        { error: "A referral with this client email already exists." },
        { status: 409 }
      );
    }

    const duplicateByPhoneSnapshot = await adminDb
      .collection("referralLeads")
      .where("tenantId", "==", profile.tenantId)
      .where("clientPhone", "==", clientPhone)
      .limit(1)
      .get();

    if (!duplicateByPhoneSnapshot.empty) {
      return NextResponse.json(
        { error: "A referral with this client phone already exists." },
        { status: 409 }
      );
    }

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    const nowIso = new Date().toISOString();
    const referralId = `REF-${randomUUID().slice(0, 8).toUpperCase()}`;

    const policySummary =
      "30% of subscription amount, max INR 50,000 per year across all leads; per lead max INR 10,000 per year, recurring annually until client exits.";

    const lead: ReferralLead = {
      id: referralId,
      tenantId: profile.tenantId,
      submittedBy: {
        uid: profile.uid,
        name: profile.name || null,
        email: profile.email || null,
        role: profile.role,
      },
      personalEmail,
      clientName,
      clientCompanyName,
      clientEmail,
      clientPhone,
      notes,
      policySnapshot: {
        globalSharePercent: 30,
        globalAnnualCapInr: 50000,
        perLeadAnnualCapInr: 10000,
        recurringUntilClientExit: true,
        summary: policySummary,
      },
      sourcePage: "/refer-and-earn",
      submittedAt: nowIso,
      userAgent: clean(request.headers.get("user-agent"), 300),
      ip,
    };

    await adminDb.collection("referralLeads").doc(referralId).set(lead);
    await saveReferralToGoogleSheets(lead);

    let emailWarning: string | null = null;
    try {
      await sendReferralEmails(lead);
    } catch (error: unknown) {
      emailWarning = "Failed to send referral emails.";
      console.warn("Referral email send warning:", error);
    }

    return NextResponse.json({
      ok: true,
      message: "Referral lead submitted successfully.",
      referralId,
      emailWarning,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Referral submission error:", error);
    return NextResponse.json(
      {
        error: "Failed to submit referral lead.",
      },
      { status: 500 }
    );
  }
}
