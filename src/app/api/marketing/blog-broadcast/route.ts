import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { google } from "googleapis";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { isRootControllerEmail } from "@/lib/superadmin-security";

const NEWSLETTER_SPREADSHEET_ID = (process.env.GOOGLE_SHEETS_BLOG_SPREADSHEET_ID || "").trim();
const NEWSLETTER_SHEET_NAME = (process.env.GOOGLE_SHEETS_BLOG_NEWSLETTER_SHEET_NAME || "").trim();
const BLOG_BROADCAST_SECRET = (process.env.BLOG_BROADCAST_SECRET || "").trim();

const sanitizeSmtpCredential = (value?: string) => value?.trim().replace(/\s+/g, "");

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const getTransporter = () => {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || "587");
  const user = sanitizeSmtpCredential(process.env.SMTP_USER);
  const pass = sanitizeSmtpCredential(process.env.SMTP_PASS);

  if (!host || !user || !pass) {
    return null;
  }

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
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });

  return {
    sheets: google.sheets({ version: "v4", auth }),
    spreadsheetId: NEWSLETTER_SPREADSHEET_ID,
  };
};

const getSubscribers = async () => {
  const { sheets, spreadsheetId } = await getSheetsClient();

  const result = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${NEWSLETTER_SHEET_NAME}!A:E`,
  });

  const rows = result.data.values || [];
  if (rows.length <= 1) {
    return [] as string[];
  }

  const unique = new Set<string>();

  for (const row of rows.slice(1)) {
    const rawEmail = (row?.[1] || "").toString().trim().toLowerCase();
    if (isEmail(rawEmail)) {
      unique.add(rawEmail);
    }
  }

  return Array.from(unique);
};

const chunkArray = <T,>(items: T[], chunkSize: number): T[][] => {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");

const buildHtml = (payload: {
  title: string;
  excerpt: string;
  blogUrl: string;
  ctaLabel: string;
}) => `
<div style="background:#f4f7fb;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
    <div style="padding:22px 22px 16px;background:linear-gradient(135deg,#0f172a,#1f2937);">
      <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#cbd5e1;margin-bottom:8px;">PenguinScribe Blog Update</div>
      <h1 style="margin:0;font-size:22px;line-height:1.3;color:#ffffff;">${escapeHtml(payload.title)}</h1>
    </div>
    <div style="padding:18px 22px 22px;">
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(payload.excerpt)}</p>
      <a href="${escapeHtml(payload.blogUrl)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 14px;border-radius:10px;">${escapeHtml(payload.ctaLabel)}</a>
      <p style="margin:16px 0 0;font-size:12px;color:#64748b;">You are receiving this because you subscribed to PenguinScribe blog updates.</p>
    </div>
  </div>
</div>`;

export async function POST(request: NextRequest) {
  try {
    const providedSecret = (request.headers.get("x-blog-broadcast-key") || "").trim();
    const automationAuthorized =
      !!BLOG_BROADCAST_SECRET && !!providedSecret && BLOG_BROADCAST_SECRET === providedSecret;

    if (!automationAuthorized) {
      const profile = await verifyAuth(request);

      if (!profile || profile.role !== "SUPERADMIN") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      if (!isRootControllerEmail(profile.email)) {
        return NextResponse.json(
          { error: "Only root controller can broadcast blog updates" },
          { status: 403 }
        );
      }
    }

    const body = await request.json().catch(() => ({}));
    const title =
      typeof body?.title === "string" && body.title.trim()
        ? body.title.trim().slice(0, 180)
        : "New blog update from PenguinScribe";
    const excerpt =
      typeof body?.excerpt === "string" && body.excerpt.trim()
        ? body.excerpt.trim().slice(0, 1000)
        : "We just published new content on the PenguinScribe blog. Read the latest product updates, workflow insights, and practical guides.";
    const blogUrl =
      typeof body?.blogUrl === "string" && body.blogUrl.trim()
        ? body.blogUrl.trim()
        : "https://penguinscribe.com/blog";
    const ctaLabel =
      typeof body?.ctaLabel === "string" && body.ctaLabel.trim()
        ? body.ctaLabel.trim().slice(0, 60)
        : "Read the latest update";

    const subscribers = await getSubscribers();
    if (subscribers.length === 0) {
      return NextResponse.json({ ok: true, message: "No subscribers found.", sentCount: 0 });
    }

    const transporter = getTransporter();
    const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();

    if (!transporter || !from) {
      return NextResponse.json(
        { error: "SMTP is not configured for outbound blog broadcasts." },
        { status: 500 }
      );
    }

    const html = buildHtml({ title, excerpt, blogUrl, ctaLabel });
    const text = [
      title,
      "",
      excerpt,
      "",
      `${ctaLabel}: ${blogUrl}`,
      "",
      "You are receiving this because you subscribed to PenguinScribe blog updates.",
    ].join("\n");

    const chunks = chunkArray(subscribers, 50);

    for (const group of chunks) {
      await transporter.sendMail({
        from,
        bcc: group.join(","),
        subject: `PenguinScribe Blog Update: ${title}`,
        text,
        html,
      });
    }

    return NextResponse.json({
      ok: true,
      message: "Blog update broadcast sent.",
      sentCount: subscribers.length,
      batchCount: chunks.length,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;

    console.error("Blog broadcast error:", error);
    return NextResponse.json(
      { error: "Failed to send blog broadcast." },
      { status: 500 }
    );
  }
}
