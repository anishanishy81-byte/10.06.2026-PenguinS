import nodemailer from "nodemailer";

const getSupportEmail = () =>
  (
    process.env.SUPPORT_ALERT_EMAIL ||
    process.env.ROOT_SUPERADMIN_EMAIL ||
    ""
  ).trim();

const MAIL_FOOTER_URL =
  process.env.MAIL_FOOTER_URL?.trim() ||
  "https://www.penguinscribe.com/Mail_bottom_template_image.png";

const sanitizeSmtpCredential = (value?: string) => value?.trim().replace(/\s+/g, "");

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const buildSupportHtml = (payload: {
  title: string;
  subtitle: string;
  companyName: string;
  companyId: string;
  senderName: string;
  senderEmail: string;
  messageType: string;
  message: string;
  highlight: string;
}) => {
  const body = escapeHtml(payload.message || "").replace(/\n/g, "<br />");

  return `
  <div style="background:#0b1220;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#e2e8f0;">
    <div style="max-width:680px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:16px;overflow:hidden;">
      <div style="padding:24px 24px 18px;background:linear-gradient(135deg,#111827,#1f2937);border-bottom:1px solid #1f2937;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#94a3b8;margin-bottom:8px;">PenguinScribe Support</div>
        <h1 style="margin:0;font-size:22px;line-height:1.3;color:#f8fafc;">${escapeHtml(payload.title)}</h1>
        <p style="margin:10px 0 0;color:#cbd5e1;font-size:14px;">${escapeHtml(payload.subtitle)}</p>
      </div>

      <div style="padding:20px 24px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;background:#0f172a;border:1px solid #1e293b;border-radius:12px;padding:14px 16px;margin-bottom:16px;">
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Company</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.companyName)}</div></div>
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Company ID</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.companyId)}</div></div>
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Sender</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.senderName)}</div></div>
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Sender Email</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.senderEmail)}</div></div>
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Type</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.messageType)}</div></div>
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Status</div><div style="margin-top:4px;font-size:14px;color:#86efac;">${escapeHtml(payload.highlight)}</div></div>
        </div>

        <div style="background:#020617;border:1px solid #1e293b;border-radius:12px;padding:14px 16px;">
          <div style="font-size:12px;color:#94a3b8;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.06em;">Message</div>
          <div style="font-size:14px;line-height:1.6;color:#e2e8f0;white-space:normal;">${body}</div>
        </div>
      </div>

      <div style="padding:0 0 18px;">
        <img src="${MAIL_FOOTER_URL}" alt="PenguinScribe footer" style="display:block;width:100%;height:auto;border:0;" />
      </div>
    </div>
  </div>`;
};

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
    auth: {
      user,
      pass,
    },
  });
};

export const sendSupportAlertEmail = async (payload: {
  tenantName: string;
  tenantId: string;
  senderName: string;
  senderEmail: string;
  message: string;
  messageType: "message" | "task";
}) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("Support alert email skipped: SMTP env vars are not configured.");
    return;
  }

  const to = getSupportEmail();
  if (!to) {
    console.warn(
      "Support alert email skipped: SUPPORT_ALERT_EMAIL (or ROOT_SUPERADMIN_EMAIL) is not configured."
    );
    return;
  }
  const subject = `[Support Chat] ${payload.tenantName} • ${payload.messageType === "task" ? "Task" : "Message"}`;

  const text = [
    `Company: ${payload.tenantName} (${payload.tenantId})`,
    `Sender: ${payload.senderName} <${payload.senderEmail}>`,
    `Type: ${payload.messageType}`,
    "",
    "Message:",
    payload.message,
  ].join("\n");

  const html = buildSupportHtml({
    title: "New Support Request Received",
    subtitle: "A company user/admin raised a support message that needs attention.",
    companyName: payload.tenantName,
    companyId: payload.tenantId,
    senderName: payload.senderName,
    senderEmail: payload.senderEmail,
    messageType: payload.messageType,
    message: payload.message,
    highlight: payload.messageType === "task" ? "Task Raised" : "Pending Support Reply",
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim(),
    to,
    subject,
    text,
    html,
  });
};

export const sendCompanySupportEmail = async (payload: {
  companyEmail: string;
  tenantName: string;
  tenantId: string;
  senderName: string;
  senderEmail: string;
  message: string;
  messageType: "message" | "task";
  direction: "support-raised" | "support-reply";
}) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("Company support email skipped: SMTP env vars are not configured.");
    return;
  }

  const subject =
    payload.direction === "support-raised"
      ? `[Support Confirmation] ${payload.tenantName}`
      : `[Support Reply] ${payload.tenantName}`;

  const text = [
    `Company: ${payload.tenantName} (${payload.tenantId})`,
    `From: ${payload.senderName} <${payload.senderEmail}>`,
    `Type: ${payload.messageType}`,
    "",
    payload.direction === "support-raised"
      ? "Your support request has been received."
      : "Support has replied to your request.",
    "",
    "Message:",
    payload.message,
  ].join("\n");

  const html = buildSupportHtml({
    title:
      payload.direction === "support-raised"
        ? "Support Request Confirmation"
        : "Support Team Reply",
    subtitle:
      payload.direction === "support-raised"
        ? "Your support request has been logged. Our team will respond shortly."
        : "Your support request has been replied to by the support team.",
    companyName: payload.tenantName,
    companyId: payload.tenantId,
    senderName: payload.senderName,
    senderEmail: payload.senderEmail,
    messageType: payload.messageType,
    message: payload.message,
    highlight: payload.direction === "support-raised" ? "Request Received" : "Replied",
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim(),
    to: payload.companyEmail,
    subject,
    text,
    html,
  });
};

export const sendPlanUpgradeRequestEmail = async (payload: {
  tenantName: string;
  tenantId: string;
  requesterName: string;
  requesterEmail: string;
  currentPlanType: string;
  currentBillingCycle: string;
  requestedPlanType: string;
  requestedBillingCycle: string;
  note?: string | null;
}) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("Plan upgrade request email skipped: SMTP env vars are not configured.");
    return;
  }

  const to = getSupportEmail();
  if (!to) {
    console.warn(
      "Plan upgrade request email skipped: SUPPORT_ALERT_EMAIL (or ROOT_SUPERADMIN_EMAIL) is not configured."
    );
    return;
  }

  const noteText = payload.note?.trim() || "No additional note provided.";
  const subject = `[Plan Upgrade Request] ${payload.tenantName} (${payload.requestedPlanType})`;

  const text = [
    `Company: ${payload.tenantName} (${payload.tenantId})`,
    `Requester: ${payload.requesterName} <${payload.requesterEmail}>`,
    `Current Plan: ${payload.currentPlanType} (${payload.currentBillingCycle})`,
    `Requested Plan: ${payload.requestedPlanType} (${payload.requestedBillingCycle})`,
    "",
    "Note:",
    noteText,
  ].join("\n");

  const html = buildSupportHtml({
    title: "New Plan Upgrade Request",
    subtitle: "A company member requested a billing plan upgrade.",
    companyName: payload.tenantName,
    companyId: payload.tenantId,
    senderName: payload.requesterName,
    senderEmail: payload.requesterEmail,
    messageType: "task",
    message: [
      `Current Plan: ${payload.currentPlanType} (${payload.currentBillingCycle})`,
      `Requested Plan: ${payload.requestedPlanType} (${payload.requestedBillingCycle})`,
      "",
      `Note: ${noteText}`,
    ].join("\n"),
    highlight: "Upgrade Request Pending",
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim(),
    to,
    subject,
    text,
    html,
  });
};
