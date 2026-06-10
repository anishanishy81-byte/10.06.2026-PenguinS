import { NextRequest, NextResponse } from "next/server";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { adminDb } from "@/lib/firebase-admin";
import { google } from "googleapis";
import {
  CustomMailTemplate,
  sendSuperadminCustomMail,
} from "@/lib/superadmin-custom-mail";
import { writeAuditLog } from "@/lib/audit";

type Recipient = {
  email: string;
  name: string | null;
  companyId: string | null;
};

type IncomingPayload = {
  template: string;
  subject: string;
  title: string;
  subtitle: string;
  message: string;
  ctaLabel: string;
  ctaUrl: string;
  tenantIds: string[];
  customEmails: string[];
  leadEmails: string[];
  ccEmails: string[];
};

const MAX_ATTACHMENTS = 5;
const MAX_TOTAL_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const MAX_RECIPIENTS = 200;
const MAX_CC_RECIPIENTS = 30;

const PRICING_SPREADSHEET_ID = (process.env.GOOGLE_SHEETS_PRICING_SPREADSHEET_ID || "").trim();
const CONTACT_SPREADSHEET_ID = (
  process.env.GOOGLE_SHEETS_CONTACT_SPREADSHEET_ID ||
  process.env.GOOGLE_SHEETS_PRICING_SPREADSHEET_ID ||
  ""
).trim();
const PRICING_SHEET_NAMES = [
  (process.env.GOOGLE_SHEETS_PRICING_STARTER_SHEET_NAME || "Starter").trim(),
  (process.env.GOOGLE_SHEETS_PRICING_PRO_SHEET_NAME || "Pro").trim(),
  (process.env.GOOGLE_SHEETS_PRICING_ENTERPRISE_SHEET_NAME || "Enterprise").trim(),
  (process.env.GOOGLE_SHEETS_PRICING_DEMO_START_FREE_SHEET_NAME || "DemoStartFree").trim(),
].filter(Boolean);
const CONTACT_SHEET_NAME = (process.env.GOOGLE_SHEETS_CONTACT_SHEET_NAME || "ContactLeads").trim();

const isValidEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const isTemplate = (value: string): value is CustomMailTemplate =>
  value === "aurora" || value === "midnight" || value === "pearl";

const parseServiceAccount = () => {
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

  return { clientEmail, privateKey };
};

const getSheetsClient = () => {
  const { clientEmail, privateKey } = parseServiceAccount();
  const auth = new google.auth.JWT({
    email: clientEmail,
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });

  return google.sheets({ version: "v4", auth });
};

const extractEmailsFromRows = (rows: string[][], fallbackEmailIndex: number) => {
  if (!rows || rows.length === 0) return [] as string[];

  const header = rows[0] || [];
  const workEmailIndex = header.findIndex(
    (item) => typeof item === "string" && item.trim().toLowerCase() === "workemail"
  );
  const emailIndex = workEmailIndex >= 0 ? workEmailIndex : fallbackEmailIndex;

  const emails = new Set<string>();
  for (let i = 1; i < rows.length; i += 1) {
    const value = typeof rows[i]?.[emailIndex] === "string" ? rows[i][emailIndex].trim() : "";
    if (!value || !isValidEmail(value)) continue;
    emails.add(value.toLowerCase());
  }

  return Array.from(emails).sort((a, b) => a.localeCompare(b));
};

const readSheetRows = async (
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
  sheetName: string
) => {
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetName}!A:Z`,
  });

  return (response.data.values || []) as string[][];
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sheets = getSheetsClient();

    let pricingEmails: string[] = [];
    let contactEmails: string[] = [];

    if (PRICING_SPREADSHEET_ID && PRICING_SHEET_NAMES.length > 0) {
      const pricingRows = await Promise.all(
        PRICING_SHEET_NAMES.map(async (sheetName) => {
          try {
            return await readSheetRows(sheets, PRICING_SPREADSHEET_ID, sheetName);
          } catch {
            return [] as string[][];
          }
        })
      );

      const mergedPricing = new Set<string>();
      pricingRows.forEach((rows) => {
        extractEmailsFromRows(rows, 6).forEach((email) => mergedPricing.add(email));
      });
      pricingEmails = Array.from(mergedPricing).sort((a, b) => a.localeCompare(b));
    }

    if (CONTACT_SPREADSHEET_ID && CONTACT_SHEET_NAME) {
      try {
        const contactRows = await readSheetRows(sheets, CONTACT_SPREADSHEET_ID, CONTACT_SHEET_NAME);
        contactEmails = extractEmailsFromRows(contactRows, 2);
      } catch {
        contactEmails = [];
      }
    }

    return NextResponse.json({
      pricingEmails,
      contactEmails,
      total: pricingEmails.length + contactEmails.length,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Superadmin custom mail GET error:", error);
    return NextResponse.json({ error: "Failed to load lead emails" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const contentType = request.headers.get("content-type") || "";

    let parsedPayload: IncomingPayload;
    let uploadedAttachments: Array<{
      filename: string;
      contentType?: string;
      content: Buffer;
    }> = [];

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const parseJsonStringArray = (value: FormDataEntryValue | null): string[] => {
        if (typeof value !== "string") return [];
        try {
          const parsed = JSON.parse(value);
          return Array.isArray(parsed)
            ? parsed.filter((item): item is string => typeof item === "string")
            : [];
        } catch {
          return [];
        }
      };

      parsedPayload = {
        template: typeof form.get("template") === "string" ? String(form.get("template")) : "",
        subject: typeof form.get("subject") === "string" ? String(form.get("subject")) : "",
        title: typeof form.get("title") === "string" ? String(form.get("title")) : "",
        subtitle: typeof form.get("subtitle") === "string" ? String(form.get("subtitle")) : "",
        message: typeof form.get("message") === "string" ? String(form.get("message")) : "",
        ctaLabel: typeof form.get("ctaLabel") === "string" ? String(form.get("ctaLabel")) : "",
        ctaUrl: typeof form.get("ctaUrl") === "string" ? String(form.get("ctaUrl")) : "",
        tenantIds: parseJsonStringArray(form.get("tenantIds")),
        customEmails: parseJsonStringArray(form.get("customEmails")),
        leadEmails: parseJsonStringArray(form.get("leadEmails")),
        ccEmails: parseJsonStringArray(form.get("ccEmails")),
      };

      const files = form.getAll("attachments").filter((item): item is File => item instanceof File);
      if (files.length > MAX_ATTACHMENTS) {
        return NextResponse.json(
          { error: `Maximum ${MAX_ATTACHMENTS} attachments are allowed.` },
          { status: 400 }
        );
      }

      let totalSize = 0;
      uploadedAttachments = [];

      for (const file of files) {
        if (!file.name) continue;
        const buffer = Buffer.from(await file.arrayBuffer());
        totalSize += buffer.length;
        if (totalSize > MAX_TOTAL_ATTACHMENT_BYTES) {
          return NextResponse.json(
            { error: "Total attachment size must be 15MB or less." },
            { status: 400 }
          );
        }

        uploadedAttachments.push({
          filename: file.name,
          contentType: file.type || undefined,
          content: buffer,
        });
      }
    } else {
      const body = await request.json();
      parsedPayload = {
        template: typeof body.template === "string" ? body.template : "",
        subject: typeof body.subject === "string" ? body.subject : "",
        title: typeof body.title === "string" ? body.title : "",
        subtitle: typeof body.subtitle === "string" ? body.subtitle : "",
        message: typeof body.message === "string" ? body.message : "",
        ctaLabel: typeof body.ctaLabel === "string" ? body.ctaLabel : "",
        ctaUrl: typeof body.ctaUrl === "string" ? body.ctaUrl : "",
        tenantIds: Array.isArray(body.tenantIds)
          ? body.tenantIds.filter((value: unknown): value is string => typeof value === "string")
          : [],
        customEmails: Array.isArray(body.customEmails)
          ? body.customEmails.filter((value: unknown): value is string => typeof value === "string")
          : [],
        leadEmails: Array.isArray(body.leadEmails)
          ? body.leadEmails.filter((value: unknown): value is string => typeof value === "string")
          : [],
        ccEmails: Array.isArray(body.ccEmails)
          ? body.ccEmails.filter((value: unknown): value is string => typeof value === "string")
          : [],
      };
    }

    const template = parsedPayload.template;
    const subject = parsedPayload.subject.trim();
    const title = parsedPayload.title.trim();
    const subtitle = parsedPayload.subtitle.trim();
    const message = parsedPayload.message.trim();
    const ctaLabel = parsedPayload.ctaLabel.trim();
    const ctaUrl = parsedPayload.ctaUrl.trim();
    const tenantIds: string[] = parsedPayload.tenantIds
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    const customEmails: string[] = parsedPayload.customEmails
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    const leadEmails: string[] = parsedPayload.leadEmails
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    const ccEmails: string[] = parsedPayload.ccEmails
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    if (!isTemplate(template)) {
      return NextResponse.json({ error: "Invalid template selected" }, { status: 400 });
    }

    if (!subject || !title || !message) {
      return NextResponse.json(
        { error: "Subject, title and message are required" },
        { status: 400 }
      );
    }

    if (ctaLabel && !ctaUrl) {
      return NextResponse.json(
        { error: "CTA URL is required when CTA label is provided" },
        { status: 400 }
      );
    }

    if (ctaUrl && !/^https?:\/\//i.test(ctaUrl)) {
      return NextResponse.json(
        { error: "CTA URL must start with http:// or https://" },
        { status: 400 }
      );
    }

    const recipientsMap = new Map<string, Recipient>();

    if (tenantIds.length > 0) {
      const tenantSnapshots = await Promise.all(
        tenantIds.map((tenantId: string) =>
          adminDb.collection("tenants").doc(tenantId).get()
        )
      );

      tenantSnapshots.forEach((doc, index) => {
        if (!doc.exists) return;
        const data = doc.data() || {};
        const companyEmail =
          typeof data.companyEmail === "string" ? data.companyEmail.trim() : "";
        if (!companyEmail || !isValidEmail(companyEmail)) return;

        recipientsMap.set(companyEmail.toLowerCase(), {
          email: companyEmail,
          name: typeof data.name === "string" ? data.name : null,
          companyId: tenantIds[index] || doc.id,
        });
      });
    }

    customEmails.forEach((email) => {
      const normalized = email.trim();
      if (!isValidEmail(normalized)) return;

      const key = normalized.toLowerCase();
      if (!recipientsMap.has(key)) {
        recipientsMap.set(key, {
          email: normalized,
          name: null,
          companyId: null,
        });
      }
    });

    leadEmails.forEach((email) => {
      const normalized = email.trim();
      if (!isValidEmail(normalized)) return;

      const key = normalized.toLowerCase();
      if (!recipientsMap.has(key)) {
        recipientsMap.set(key, {
          email: normalized,
          name: null,
          companyId: null,
        });
      }
    });

    const ccAllowed = customEmails.length === 0 && recipientsMap.size === 1;

    const ccRecipientMap = new Map<string, string>();
    ccEmails.forEach((email) => {
      const normalized = email.trim();
      if (!isValidEmail(normalized)) return;
      ccRecipientMap.set(normalized.toLowerCase(), normalized);
    });

    const ccRecipients = ccAllowed ? Array.from(ccRecipientMap.values()) : [];
    if (ccRecipients.length > MAX_CC_RECIPIENTS) {
      return NextResponse.json(
        { error: `Too many CC recipients. Maximum ${MAX_CC_RECIPIENTS} CC recipients per request.` },
        { status: 400 }
      );
    }

    const recipients = Array.from(recipientsMap.values());

    if (recipients.length === 0) {
      return NextResponse.json(
        { error: "No valid recipient email addresses found" },
        { status: 400 }
      );
    }

    if (recipients.length > MAX_RECIPIENTS) {
      return NextResponse.json(
        { error: `Too many recipients. Maximum ${MAX_RECIPIENTS} recipients per request.` },
        { status: 400 }
      );
    }

    const senderName = profile.name || profile.email || "Superadmin";
    const senderEmail = profile.email || "unknown@unknown";

    const results = await Promise.all(
      recipients.map(async (recipient) => {
        try {
          await sendSuperadminCustomMail({
            toEmail: recipient.email,
            ccEmails: ccRecipients,
            toName: recipient.name,
            companyId: recipient.companyId,
            template,
            subject,
            title,
            subtitle: subtitle || null,
            message,
            ctaLabel: ctaLabel || null,
            ctaUrl: ctaUrl || null,
            senderName,
            senderEmail,
            attachments: uploadedAttachments,
          });
          return { email: recipient.email, ok: true as const };
        } catch (error) {
          return {
            email: recipient.email,
            ok: false as const,
            error: "Failed to send",
          };
        }
      })
    );

    const sentCount = results.filter((item) => item.ok).length;
    const failed = results.filter((item) => !item.ok);

    await writeAuditLog({
      action: "superadmin.custom-mail.send",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: null,
      target: {
        type: "mail-broadcast",
        id: null,
        label: subject,
      },
      metadata: {
        template,
        sentCount,
        failedCount: failed.length,
        recipientCount: recipients.length,
        ccCount: ccRecipients.length,
        tenantIds,
        attachmentCount: uploadedAttachments.length,
      },
    });

    return NextResponse.json({
      message:
        failed.length === 0
          ? `Mail sent to ${sentCount} recipients.`
          : `Mail sent to ${sentCount} recipients. ${failed.length} failed.`,
      sentCount,
      failed,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Superadmin custom mail error:", error);
    return NextResponse.json({ error: "Failed to send custom mail" }, { status: 500 });
  }
}
