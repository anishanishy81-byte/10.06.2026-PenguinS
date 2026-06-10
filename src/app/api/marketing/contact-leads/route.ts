import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { google } from "googleapis";

const CONTACT_SPREADSHEET_ID = (
  process.env.GOOGLE_SHEETS_CONTACT_SPREADSHEET_ID ||
  process.env.GOOGLE_SHEETS_PRICING_SPREADSHEET_ID ||
  ""
).trim();
const CONTACT_SHEET_NAME = (process.env.GOOGLE_SHEETS_CONTACT_SHEET_NAME || "ContactLeads").trim();
const ROOT_EMAIL = (process.env.ROOT_SUPERADMIN_EMAIL || "").trim().toLowerCase();

const CONTACT_HEADERS = [
  "submittedAt",
  "fullName",
  "workEmail",
  "phoneNumber",
  "organizationName",
  "enquiryType",
  "message",
  "heardFrom",
  "sourcePage",
  "ip",
  "userAgent",
];

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const clean = (value: unknown, max = 5000) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const sanitizeSmtpCredential = (value?: string) => value?.trim().replace(/\s+/g, "");

type ContactLeadPayload = {
  fullName: string;
  workEmail: string;
  phoneNumber: string;
  organizationName: string;
  enquiryType: string;
  message: string;
  heardFrom: string;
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
  if (!CONTACT_SPREADSHEET_ID) {
    throw new Error(
      "GOOGLE_SHEETS_CONTACT_SPREADSHEET_ID is not configured (or fallback pricing spreadsheet id is missing)."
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
    spreadsheetId: CONTACT_SPREADSHEET_ID,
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
    range: `${sheetName}!A1:K1`,
    valueInputOption: "RAW",
    requestBody: {
      values: [CONTACT_HEADERS],
    },
  });
};

const saveContactLeadToGoogleSheets = async (lead: ContactLeadPayload) => {
  const { sheets, spreadsheetId, clientEmail } = await getSheetsClient();

  const row = [
    lead.submittedAt,
    lead.fullName,
    lead.workEmail,
    lead.phoneNumber,
    lead.organizationName,
    lead.enquiryType,
    lead.message,
    lead.heardFrom,
    lead.sourcePage,
    lead.ip,
    lead.userAgent,
  ];

  try {
    await ensureSheetWithHeaders(sheets, spreadsheetId, CONTACT_SHEET_NAME);

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${CONTACT_SHEET_NAME}!A:K`,
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: {
        values: [row],
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown Sheets API error";
    throw new Error(
      `Failed to save contact lead to Google Sheets API. ${message}. Ensure the sheet is shared with ${clientEmail}.`
    );
  }
};

const sendContactLeadEmails = async (lead: ContactLeadPayload) => {
  const transporter = getTransporter();
  if (!transporter) {
    throw new Error("SMTP is not configured.");
  }

  if (!ROOT_EMAIL) {
    throw new Error("ROOT_SUPERADMIN_EMAIL is not configured.");
  }

  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();

  const adminSubject = `[Contact Enquiry] ${lead.enquiryType} • ${lead.fullName}`;
  const adminText = [
    "New contact enquiry received.",
    `Name: ${lead.fullName}`,
    `Work Email: ${lead.workEmail}`,
    `Phone: ${lead.phoneNumber || "—"}`,
    `Organization: ${lead.organizationName || "—"}`,
    `Enquiry Type: ${lead.enquiryType}`,
    `Heard From: ${lead.heardFrom || "—"}`,
    `Message: ${lead.message || "—"}`,
    `Submitted At: ${lead.submittedAt}`,
    `Source Page: ${lead.sourcePage}`,
  ].join("\n");

  const applicantSubject = "We received your PenguinScribe enquiry";
  const applicantText = [
    `Hi ${lead.fullName},`,
    "",
    "Thank you for contacting PenguinScribe.",
    "Your message has been received, and our team will get back to you within 1 business day.",
    "",
    `Enquiry Type: ${lead.enquiryType}`,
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

    const fullName = clean(body?.fullName, 120);
    const workEmail = clean(body?.workEmail, 160).toLowerCase();
    const phoneNumber = clean(body?.phoneNumber, 60);
    const organizationName = clean(body?.organizationName, 180);
    const enquiryType = clean(body?.enquiryType, 80);
    const message = clean(body?.message, 4000);
    const heardFrom = clean(body?.heardFrom, 120);

    if (!fullName || !workEmail || !enquiryType || !message) {
      return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
    }

    if (!isEmail(workEmail)) {
      return NextResponse.json({ error: "Invalid work email." }, { status: 400 });
    }

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    const lead: ContactLeadPayload = {
      fullName,
      workEmail,
      phoneNumber,
      organizationName,
      enquiryType,
      message,
      heardFrom,
      sourcePage: "/marketing/contact.html",
      submittedAt: new Date().toISOString(),
      userAgent: clean(request.headers.get("user-agent"), 300),
      ip,
    };

    await saveContactLeadToGoogleSheets(lead);

    let emailWarning: string | null = null;
    try {
      await sendContactLeadEmails(lead);
    } catch (error: unknown) {
      emailWarning = "Failed to send contact enquiry emails.";
      console.warn("Contact enquiry email send warning:", error);
    }

    return NextResponse.json({
      ok: true,
      message: "Contact enquiry submitted successfully.",
      emailWarning,
    });
  } catch (error: unknown) {
    console.error("Contact enquiry submission error:", error);
    return NextResponse.json(
      { error: "Failed to submit contact enquiry." },
      { status: 500 }
    );
  }
}
