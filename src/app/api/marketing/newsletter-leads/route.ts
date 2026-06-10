import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { google } from "googleapis";

const NEWSLETTER_SPREADSHEET_ID = (process.env.GOOGLE_SHEETS_BLOG_SPREADSHEET_ID || "").trim();
const NEWSLETTER_SHEET_NAME = (process.env.GOOGLE_SHEETS_BLOG_NEWSLETTER_SHEET_NAME || "").trim();
const ROOT_EMAIL = (process.env.ROOT_SUPERADMIN_EMAIL || "").trim().toLowerCase();

const NEWSLETTER_HEADERS = [
  "submittedAt",
  "email",
  "sourcePage",
  "ip",
  "userAgent",
];

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const clean = (value: unknown, max = 5000) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const sanitizeSmtpCredential = (value?: string) => value?.trim().replace(/\s+/g, "");

type NewsletterLeadPayload = {
  email: string;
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
  if (!NEWSLETTER_SPREADSHEET_ID) {
    throw new Error("GOOGLE_SHEETS_BLOG_SPREADSHEET_ID is not configured.");
  }

  if (!NEWSLETTER_SHEET_NAME) {
    throw new Error("GOOGLE_SHEETS_BLOG_NEWSLETTER_SHEET_NAME is not configured.");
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
    spreadsheetId: NEWSLETTER_SPREADSHEET_ID,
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
    range: `${sheetName}!A1:E1`,
    valueInputOption: "RAW",
    requestBody: {
      values: [NEWSLETTER_HEADERS],
    },
  });
};

const saveNewsletterLeadToGoogleSheets = async (lead: NewsletterLeadPayload) => {
  const { sheets, spreadsheetId, clientEmail } = await getSheetsClient();

  const row = [lead.submittedAt, lead.email, lead.sourcePage, lead.ip, lead.userAgent];

  try {
    await ensureSheetWithHeaders(sheets, spreadsheetId, NEWSLETTER_SHEET_NAME);

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${NEWSLETTER_SHEET_NAME}!A:E`,
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: {
        values: [row],
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown Sheets API error";
    throw new Error(
      `Failed to save newsletter subscription to Google Sheets API. ${message}. Ensure the sheet is shared with ${clientEmail}.`
    );
  }
};

const sendNewsletterEmails = async (lead: NewsletterLeadPayload) => {
  const transporter = getTransporter();
  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();

  if (!transporter || !from || !ROOT_EMAIL) {
    return;
  }

  await transporter.sendMail({
    from,
    to: ROOT_EMAIL,
    subject: `[Blog Newsletter] New subscriber • ${lead.email}`,
    text: [
      "New blog newsletter subscription received.",
      `Email: ${lead.email}`,
      `Submitted At: ${lead.submittedAt}`,
      `Source Page: ${lead.sourcePage}`,
    ].join("\n"),
  });

  await transporter.sendMail({
    from,
    to: lead.email,
    subject: "You are subscribed to PenguinScribe blog updates",
    text: [
      "Hi,",
      "",
      "You are subscribed. We will only send you content worth reading.",
      "",
      "Regards,",
      "PenguinScribe Team",
    ].join("\n"),
  });
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const email = clean(body?.email, 160).toLowerCase();

    if (!email) {
      return NextResponse.json({ error: "Email is required." }, { status: 400 });
    }

    if (!isEmail(email)) {
      return NextResponse.json({ error: "Invalid email address." }, { status: 400 });
    }

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    const lead: NewsletterLeadPayload = {
      email,
      sourcePage: "/marketing/blog.html",
      submittedAt: new Date().toISOString(),
      userAgent: clean(request.headers.get("user-agent"), 300),
      ip,
    };

    await saveNewsletterLeadToGoogleSheets(lead);

    let emailWarning: string | null = null;
    try {
      await sendNewsletterEmails(lead);
    } catch (error: unknown) {
      emailWarning = "Failed to send newsletter emails.";
      console.warn("Newsletter email send warning:", error);
    }

    return NextResponse.json({
      ok: true,
      message: "Newsletter subscription saved.",
      emailWarning,
    });
  } catch (error: unknown) {
    console.error("Newsletter subscription error:", error);
    return NextResponse.json(
      { error: "Failed to submit newsletter subscription." },
      { status: 500 }
    );
  }
}
