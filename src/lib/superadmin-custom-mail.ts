import nodemailer from "nodemailer";

export type CustomMailTemplate = "aurora" | "midnight" | "pearl";

export type SuperadminCustomMailPayload = {
  toEmail: string;
  ccEmails?: string[];
  toName?: string | null;
  companyId?: string | null;
  template: CustomMailTemplate;
  subject: string;
  title: string;
  subtitle?: string | null;
  message: string;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  senderName: string;
  senderEmail: string;
  attachments?: Array<{
    filename: string;
    contentType?: string;
    content: Buffer;
  }>;
};

const MAIL_FOOTER_URL =
  process.env.MAIL_FOOTER_URL?.trim() ||
  "https://www.penguinscribe.com/Mail_bottom_template_image.png";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const getTransporter = () => {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || "587");
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user,
      pass,
    },
  });
};

const templateTheme = (template: CustomMailTemplate) => {
  if (template === "midnight") {
    return {
      shell: "#020617",
      card: "#0f172a",
      border: "#1e293b",
      heading: "#f8fafc",
      body: "#cbd5e1",
      accent: "#38bdf8",
      hero: "linear-gradient(135deg,#0f172a,#1e293b)",
    };
  }

  if (template === "pearl") {
    return {
      shell: "#f8fafc",
      card: "#ffffff",
      border: "#e2e8f0",
      heading: "#0f172a",
      body: "#334155",
      accent: "#7c3aed",
      hero: "linear-gradient(135deg,#ede9fe,#dbeafe)",
    };
  }

  return {
    shell: "#0b1120",
    card: "#111827",
    border: "#1f2937",
    heading: "#f8fafc",
    body: "#d1d5db",
    accent: "#10b981",
    hero: "linear-gradient(135deg,#111827,#0f766e)",
  };
};

const buildCustomMailHtml = (payload: SuperadminCustomMailPayload) => {
  const theme = templateTheme(payload.template);
  const content = escapeHtml(payload.message).replace(/\n/g, "<br />");
  const toName = payload.toName?.trim() || "there";

  return `
  <div style="background:${theme.shell};padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:${theme.body};">
    <div style="max-width:720px;margin:0 auto;background:${theme.card};border:1px solid ${theme.border};border-radius:16px;overflow:hidden;">
      <div style="padding:24px;background:${theme.hero};border-bottom:1px solid ${theme.border};">
        <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${theme.body};opacity:.85;margin-bottom:8px;">PenguinScribe Communication</div>
        <h1 style="margin:0;font-size:24px;line-height:1.25;color:${theme.heading};">${escapeHtml(payload.title)}</h1>
        ${payload.subtitle ? `<p style="margin:10px 0 0;font-size:14px;color:${theme.body};">${escapeHtml(payload.subtitle)}</p>` : ""}
      </div>

      <div style="padding:20px 24px;">
        <div style="background:${payload.template === "pearl" ? "#f8fafc" : "#0b1220"};border:1px solid ${theme.border};border-radius:12px;padding:14px 16px;margin-bottom:14px;">
          <div style="font-size:14px;color:${theme.body};margin-bottom:8px;">Hello ${escapeHtml(toName)},</div>
          <div style="font-size:15px;line-height:1.7;color:${theme.body};">${content}</div>
        </div>

        ${
          payload.ctaLabel && payload.ctaUrl
            ? `<div style="margin:16px 0 8px;"><a href="${escapeHtml(payload.ctaUrl)}" style="display:inline-block;padding:11px 18px;background:${theme.accent};color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;">${escapeHtml(payload.ctaLabel)}</a></div>`
            : ""
        }

        <div style="margin-top:18px;font-size:12px;color:${theme.body};opacity:.85;line-height:1.5;">
          <div>Sent by: ${escapeHtml(payload.senderName)} (${escapeHtml(payload.senderEmail)})</div>
          ${payload.companyId ? `<div>Company ID: ${escapeHtml(payload.companyId)}</div>` : ""}
        </div>
      </div>

      <div style="padding:0 0 18px;">
        <img src="${MAIL_FOOTER_URL}" alt="PenguinScribe footer" style="display:block;width:100%;height:auto;border:0;" />
      </div>
    </div>
  </div>`;
};

export const sendSuperadminCustomMail = async (payload: SuperadminCustomMailPayload) => {
  const transporter = getTransporter();
  if (!transporter) {
    throw new Error("SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS.");
  }

  const plainText = [
    payload.title,
    payload.subtitle || "",
    "",
    payload.message,
    "",
    `Sent by: ${payload.senderName} <${payload.senderEmail}>`,
  ].join("\n");

  const fileAttachments = Array.isArray(payload.attachments)
    ? payload.attachments.map((item) => ({
        filename: item.filename,
        content: item.content,
        contentType: item.contentType,
      }))
    : [];

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: payload.toEmail,
    cc: Array.isArray(payload.ccEmails) && payload.ccEmails.length > 0 ? payload.ccEmails : undefined,
    subject: payload.subject,
    text: plainText,
    html: buildCustomMailHtml(payload),
    attachments: fileAttachments,
  });
};
