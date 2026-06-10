import nodemailer from "nodemailer";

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

const buildCompanyEmailHtml = (payload: {
  title: string;
  subtitle: string;
  companyName: string;
  companyId: string;
  primaryEmail: string;
  actorName: string;
  actorEmail: string;
  sections: Array<{ label: string; value: string }>;
}) => {
  return `
  <div style="background:#0b1220;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#e2e8f0;">
    <div style="max-width:720px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:16px;overflow:hidden;">
      <div style="padding:24px 24px 18px;background:linear-gradient(135deg,#111827,#1f2937);border-bottom:1px solid #1f2937;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#94a3b8;margin-bottom:8px;">PenguinScribe Onboarding</div>
        <h1 style="margin:0;font-size:22px;line-height:1.3;color:#f8fafc;">${escapeHtml(payload.title)}</h1>
        <p style="margin:10px 0 0;color:#cbd5e1;font-size:14px;">${escapeHtml(payload.subtitle)}</p>
      </div>

      <div style="padding:20px 24px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;background:#0f172a;border:1px solid #1e293b;border-radius:12px;padding:14px 16px;margin-bottom:16px;">
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Company</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.companyName)}</div></div>
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Company ID</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.companyId)}</div></div>
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Company Email</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.primaryEmail)}</div></div>
          <div><div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Action By</div><div style="margin-top:4px;font-size:14px;color:#f8fafc;">${escapeHtml(payload.actorName)} (${escapeHtml(payload.actorEmail)})</div></div>
        </div>

        <div style="background:#020617;border:1px solid #1e293b;border-radius:12px;padding:14px 16px;">
          <div style="font-size:12px;color:#94a3b8;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.06em;">Details</div>
          ${payload.sections
            .map(
              (item) =>
                `<div style="margin-bottom:8px;"><span style="color:#94a3b8;font-size:12px;">${escapeHtml(item.label)}:</span> <span style="color:#e2e8f0;font-size:14px;">${escapeHtml(item.value)}</span></div>`
            )
            .join("")}
        </div>
      </div>

      <div style="padding:0 0 18px;">
        <img src="${MAIL_FOOTER_URL}" alt="PenguinScribe footer" style="display:block;width:100%;height:auto;border:0;" />
      </div>
    </div>
  </div>`;
};

export const sendCompanyCreatedEmail = async (payload: {
  companyEmail: string;
  companyName: string;
  companyId: string;
  actorName: string;
  actorEmail: string;
  industry?: string | null;
  phone?: string | null;
  website?: string | null;
}) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("Company onboarding email skipped: SMTP env vars are not configured.");
    return;
  }

  const subject = `[Company Created] ${payload.companyName}`;

  const text = [
    `Company '${payload.companyName}' has been created in PenguinScribe.`,
    `Company ID: ${payload.companyId}`,
    `Company Email: ${payload.companyEmail}`,
    `Action By: ${payload.actorName} <${payload.actorEmail}>`,
    "",
    `Industry: ${payload.industry || "—"}`,
    `Phone: ${payload.phone || "—"}`,
    `Website: ${payload.website || "—"}`,
  ].join("\n");

  const html = buildCompanyEmailHtml({
    title: "Your Company Has Been Created",
    subtitle:
      "Your organization is now onboarded in PenguinScribe. You can proceed with user and admin setup.",
    companyName: payload.companyName,
    companyId: payload.companyId,
    primaryEmail: payload.companyEmail,
    actorName: payload.actorName,
    actorEmail: payload.actorEmail,
    sections: [
      { label: "Industry", value: payload.industry || "—" },
      { label: "Phone", value: payload.phone || "—" },
      { label: "Website", value: payload.website || "—" },
      { label: "Status", value: "Company Created Successfully" },
    ],
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: payload.companyEmail,
    subject,
    text,
    html,
  });
};

export const sendCompanyAdminCreatedEmail = async (payload: {
  companyEmail: string;
  companyName: string;
  companyId: string;
  adminName: string;
  adminEmail: string;
  actorName: string;
  actorEmail: string;
}) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("Company admin onboarding email skipped: SMTP env vars are not configured.");
    return;
  }

  const subject = `[Admin Created] ${payload.companyName}`;

  const text = [
    `A new company admin has been created for '${payload.companyName}'.`,
    `Company ID: ${payload.companyId}`,
    `Admin Name: ${payload.adminName}`,
    `Admin Email: ${payload.adminEmail}`,
    `Action By: ${payload.actorName} <${payload.actorEmail}>`,
  ].join("\n");

  const html = buildCompanyEmailHtml({
    title: "A New Company Admin Was Created",
    subtitle:
      "An administrator account has been added for your company in PenguinScribe.",
    companyName: payload.companyName,
    companyId: payload.companyId,
    primaryEmail: payload.companyEmail,
    actorName: payload.actorName,
    actorEmail: payload.actorEmail,
    sections: [
      { label: "Admin Name", value: payload.adminName },
      { label: "Admin Email", value: payload.adminEmail },
      { label: "Next Step", value: "Admin can sign in and begin company setup" },
      { label: "Status", value: "Admin Created Successfully" },
    ],
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: payload.companyEmail,
    subject,
    text,
    html,
  });
};

export const sendCompanyDeletionOtpEmail = async (payload: {
  companyName: string;
  companyId: string;
  actorName: string;
  actorEmail: string;
  otp: string;
  expiresInMinutes: number;
  toEmail?: string;
}) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("Company deletion OTP email skipped: SMTP env vars are not configured.");
    return;
  }

  const to = (
    payload.toEmail ||
    process.env.ROOT_SUPERADMIN_EMAIL ||
    ""
  ).trim();
  if (!to) {
    console.warn(
      "Company deletion OTP email skipped: ROOT_SUPERADMIN_EMAIL (or payload.toEmail) is not configured."
    );
    return;
  }
  const subject = `[Security OTP] Confirm Company Deletion • ${payload.companyName}`;

  const text = [
    `OTP for deleting company '${payload.companyName}' (${payload.companyId}).`,
    `Requested by: ${payload.actorName} <${payload.actorEmail}>`,
    `OTP: ${payload.otp}`,
    `Expires in: ${payload.expiresInMinutes} minutes`,
    "",
    "If you did not request this deletion, do not share this OTP.",
  ].join("\n");

  const html = buildCompanyEmailHtml({
    title: "Company Deletion OTP",
    subtitle:
      "Use this one-time password to authorize irreversible company deletion.",
    companyName: payload.companyName,
    companyId: payload.companyId,
    primaryEmail: to,
    actorName: payload.actorName,
    actorEmail: payload.actorEmail,
    sections: [
      { label: "One-Time Password", value: payload.otp },
      { label: "Expires In", value: `${payload.expiresInMinutes} minutes` },
      { label: "Action", value: "Delete Company and All Company Data" },
      { label: "Warning", value: "This action is irreversible" },
    ],
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    html,
  });
};

export const sendCompanyLimitAlertEmail = async (payload: {
  companyEmail: string;
  companyName: string;
  companyId: string;
  actorName: string;
  actorEmail: string;
  featureLabel: string;
  severity: 80 | 90 | 100;
  usageValue: string;
  limitValue: string;
  eventLabel: string;
}) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("Company limit alert email skipped: SMTP env vars are not configured.");
    return;
  }

  const severityTag =
    payload.severity >= 100
      ? "LIMIT EXCEEDED"
      : payload.severity >= 90
      ? "CRITICAL"
      : "WARNING";

  const subject = `[Limit Alert • ${severityTag}] ${payload.companyName} • ${payload.featureLabel}`;

  const text = [
    `Limit alert for company '${payload.companyName}'.`,
    `Company ID: ${payload.companyId}`,
    `Feature: ${payload.featureLabel}`,
    `Current usage: ${payload.usageValue}`,
    `Configured limit: ${payload.limitValue}`,
    `Status: ${payload.eventLabel}`,
    `Triggered by: ${payload.actorName} <${payload.actorEmail}>`,
  ].join("\n");

  const html = buildCompanyEmailHtml({
    title: "Company Limit Alert",
    subtitle:
      "A company usage/capacity limit is approaching or has been exceeded. Please review and adjust limits if required.",
    companyName: payload.companyName,
    companyId: payload.companyId,
    primaryEmail: payload.companyEmail,
    actorName: payload.actorName,
    actorEmail: payload.actorEmail,
    sections: [
      { label: "Feature", value: payload.featureLabel },
      { label: "Current Usage", value: payload.usageValue },
      { label: "Configured Limit", value: payload.limitValue },
      { label: "Status", value: `${severityTag} • ${payload.eventLabel}` },
    ],
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: payload.companyEmail,
    subject,
    text,
    html,
  });
};

export const sendCompanyBillingAlertEmail = async (payload: {
  companyEmail: string;
  companyName: string;
  companyId: string;
  subjectTag: string;
  title: string;
  subtitle: string;
  sections: Array<{ label: string; value: string }>;
}) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("Company billing email skipped: SMTP env vars are not configured.");
    return;
  }

  const subject = `[${payload.subjectTag}] ${payload.companyName}`;
  const text = [
    `${payload.title}`,
    `${payload.subtitle}`,
    "",
    `Company: ${payload.companyName}`,
    `Company ID: ${payload.companyId}`,
    ...payload.sections.map((item) => `${item.label}: ${item.value}`),
  ].join("\n");

  const html = buildCompanyEmailHtml({
    title: payload.title,
    subtitle: payload.subtitle,
    companyName: payload.companyName,
    companyId: payload.companyId,
    primaryEmail: payload.companyEmail,
    actorName: "PenguinScribe Billing",
    actorEmail: process.env.SMTP_FROM || process.env.SMTP_USER || "billing@penguinscribe.com",
    sections: payload.sections,
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: payload.companyEmail,
    subject,
    text,
    html,
  });
};
