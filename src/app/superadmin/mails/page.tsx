"use client";

import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type Company = {
  id: string;
  name: string;
  companyEmail: string | null;
};

type TemplateKey = "aurora" | "midnight" | "pearl";

const TEMPLATE_OPTIONS: Array<{
  key: TemplateKey;
  name: string;
  description: string;
  previewClass: string;
}> = [
  {
    key: "aurora",
    name: "Aurora Glow",
    description: "Dark premium gradient with emerald accent.",
    previewClass: "from-emerald-500/30 via-cyan-500/20 to-slate-800",
  },
  {
    key: "midnight",
    name: "Midnight Glass",
    description: "Professional navy tone for alerts and updates.",
    previewClass: "from-sky-500/25 via-blue-500/20 to-slate-900",
  },
  {
    key: "pearl",
    name: "Pearl Light",
    description: "Bright elegant style for announcements.",
    previewClass: "from-violet-300/40 via-indigo-300/30 to-cyan-200/30",
  },
];

export default function SuperadminMailCenterPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [companies, setCompanies] = useState<Company[]>([]);
  const [loadingCompanies, setLoadingCompanies] = useState(true);

  const [template, setTemplate] = useState<TemplateKey>("aurora");
  const [subject, setSubject] = useState("");
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [message, setMessage] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [customEmails, setCustomEmails] = useState("");
  const [ccEmails, setCcEmails] = useState("");
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);
  const [selectedLeadEmails, setSelectedLeadEmails] = useState<string[]>([]);
  const [pricingLeadEmails, setPricingLeadEmails] = useState<string[]>([]);
  const [contactLeadEmails, setContactLeadEmails] = useState<string[]>([]);
  const [loadingLeadEmails, setLoadingLeadEmails] = useState(true);
  const [attachments, setAttachments] = useState<File[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (profile.role !== "SUPERADMIN") {
      router.replace("/dashboard");
      return;
    }

    const loadCompanies = async () => {
      setLoadingCompanies(true);
      setError("");
      try {
        const token = await user.getIdToken();
        const response = await fetch("/api/tenants", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || "Failed to fetch companies");
        }

        const rows = Array.isArray(data.tenants) ? data.tenants : [];
        const mapped: Company[] = rows.map((item: any) => ({
          id: item.id,
          name: item.name || item.id,
          companyEmail:
            typeof item.companyEmail === "string" && item.companyEmail.trim()
              ? item.companyEmail.trim()
              : null,
        }));
        setCompanies(mapped);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to fetch companies");
      } finally {
        setLoadingCompanies(false);
      }
    };

    const loadLeadEmails = async () => {
      setLoadingLeadEmails(true);
      try {
        const token = await user.getIdToken();
        const response = await fetch("/api/superadmin/custom-mail", {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || "Failed to fetch lead emails");
        }

        setPricingLeadEmails(
          Array.isArray(data.pricingEmails)
            ? data.pricingEmails.filter((value: unknown): value is string => typeof value === "string")
            : []
        );
        setContactLeadEmails(
          Array.isArray(data.contactEmails)
            ? data.contactEmails.filter((value: unknown): value is string => typeof value === "string")
            : []
        );
      } catch {
        setPricingLeadEmails([]);
        setContactLeadEmails([]);
      } finally {
        setLoadingLeadEmails(false);
      }
    };

    void loadCompanies();
    void loadLeadEmails();
  }, [loading, profile, router, user]);

  const companyRecipientCount = selectedCompanyIds.length;
  const parsedCustomEmails = useMemo(
    () =>
      customEmails
        .split(/[\n,;]+/)
        .map((entry) => entry.trim())
        .filter(Boolean),
    [customEmails]
  );
  const parsedCcEmails = useMemo(
    () =>
      ccEmails
        .split(/[\n,;]+/)
        .map((entry) => entry.trim())
        .filter(Boolean),
    [ccEmails]
  );

  const totalPrimaryRecipientCount = useMemo(
    () => selectedCompanyIds.length + selectedLeadEmails.length + parsedCustomEmails.length,
    [parsedCustomEmails.length, selectedCompanyIds.length, selectedLeadEmails.length]
  );

  const isCcEnabled = useMemo(
    () => parsedCustomEmails.length === 0 && totalPrimaryRecipientCount === 1,
    [parsedCustomEmails.length, totalPrimaryRecipientCount]
  );

  const pricingLeadSelectedCount = useMemo(
    () => selectedLeadEmails.filter((email) => pricingLeadEmails.includes(email)).length,
    [pricingLeadEmails, selectedLeadEmails]
  );
  const contactLeadSelectedCount = useMemo(
    () => selectedLeadEmails.filter((email) => contactLeadEmails.includes(email)).length,
    [contactLeadEmails, selectedLeadEmails]
  );

  const toggleCompanySelection = (companyId: string) => {
    setSelectedCompanyIds((current) =>
      current.includes(companyId)
        ? current.filter((id) => id !== companyId)
        : [...current, companyId]
    );
  };

  const selectAllCompaniesWithEmail = () => {
    setSelectedCompanyIds(
      companies
        .filter((item) => !!item.companyEmail)
        .map((item) => item.id)
    );
  };

  const clearCompanySelection = () => {
    setSelectedCompanyIds([]);
  };

  const toggleLeadEmailSelection = (email: string) => {
    setSelectedLeadEmails((current) =>
      current.includes(email)
        ? current.filter((item) => item !== email)
        : [...current, email]
    );
  };

  const selectAllLeadEmails = () => {
    const allEmails = Array.from(new Set([...pricingLeadEmails, ...contactLeadEmails]));
    setSelectedLeadEmails(allEmails);
  };

  const clearLeadEmailSelection = () => {
    setSelectedLeadEmails([]);
  };

  const handleSend = async () => {
    if (!user) return;

    setError("");
    setSuccess("");

    if (!subject.trim() || !title.trim() || !message.trim()) {
      setError("Subject, title and message are required.");
      return;
    }

    if (
      selectedCompanyIds.length === 0 &&
      parsedCustomEmails.length === 0 &&
      selectedLeadEmails.length === 0
    ) {
      setError("Select at least one company, sheet lead email, or custom email ID.");
      return;
    }

    const maxAttachments = 5;
    const maxTotalAttachmentBytes = 15 * 1024 * 1024;
    if (attachments.length > maxAttachments) {
      setError(`Maximum ${maxAttachments} attachments are allowed.`);
      return;
    }

    const totalAttachmentBytes = attachments.reduce((sum, file) => sum + file.size, 0);
    if (totalAttachmentBytes > maxTotalAttachmentBytes) {
      setError("Total attachment size must be 15MB or less.");
      return;
    }

    setSubmitting(true);

    try {
      const token = await user.getIdToken();
      const formData = new FormData();
      formData.set("template", template);
      formData.set("subject", subject.trim());
      formData.set("title", title.trim());
      formData.set("subtitle", subtitle.trim());
      formData.set("message", message.trim());
      formData.set("ctaLabel", ctaLabel.trim());
      formData.set("ctaUrl", ctaUrl.trim());
      formData.set("tenantIds", JSON.stringify(selectedCompanyIds));
      formData.set("customEmails", JSON.stringify(parsedCustomEmails));
      formData.set("leadEmails", JSON.stringify(selectedLeadEmails));
      formData.set("ccEmails", JSON.stringify(isCcEnabled ? parsedCcEmails : []));
      attachments.forEach((file) => {
        formData.append("attachments", file, file.name);
      });

      const response = await fetch("/api/superadmin/custom-mail", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to send mail");
      }

      setSuccess(data.message || "Mail sent successfully.");
      if (Array.isArray(data.failed) && data.failed.length > 0) {
        const failedList = data.failed
          .map((item: { email: string; error?: string }) =>
            `${item.email}${item.error ? ` (${item.error})` : ""}`
          )
          .join(", ");
        setError(`Some emails failed: ${failedList}`);
      }
      if (!Array.isArray(data.failed) || data.failed.length === 0) {
        setAttachments([]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send mail");
    } finally {
      setSubmitting(false);
    }
  };

  const onAttachmentSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(event.target.files || []);
    if (incoming.length === 0) return;

    const merged = [...attachments, ...incoming];
    const deduped: File[] = [];
    const seen = new Set<string>();

    for (const file of merged) {
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(file);
    }

    setAttachments(deduped.slice(0, 5));
    event.target.value = "";
  };

  const removeAttachment = (targetKey: string) => {
    setAttachments((current) =>
      current.filter(
        (file) => `${file.name}:${file.size}:${file.lastModified}` !== targetKey
      )
    );
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-700">
        Loading...
      </div>
    );
  }

  if (profile.role !== "SUPERADMIN") {
    return null;
  }

  return (
    <div className="mails-theme p-4 sm:p-8 space-y-6 bg-white min-h-screen text-slate-900">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
        <h1 className="text-2xl sm:text-3xl font-bold">Mail Center</h1>
        <p className="mt-1 text-sm text-slate-600">
          Send custom branded mails to company inboxes or custom email IDs.
        </p>
      </section>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-900/40 p-3 text-sm text-red-200">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-900/40 p-3 text-sm text-emerald-200">
          {success}
        </div>
      )}

      <section className="grid xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div>
            <h2 className="text-lg font-semibold">Template Options</h2>
            <div className="mt-3 grid sm:grid-cols-3 gap-3">
              {TEMPLATE_OPTIONS.map((option) => {
                const selected = template === option.key;
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setTemplate(option.key)}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      selected
                        ? "border-emerald-500/60 bg-emerald-500/10"
                        : "border-slate-700 bg-slate-800/40 hover:border-slate-600"
                    }`}
                  >
                    <div
                      className={`h-14 w-full rounded-md bg-gradient-to-r ${option.previewClass}`}
                    />
                    <div className="mt-2 text-sm font-medium">{option.name}</div>
                    <div className="text-xs text-slate-400">{option.description}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="sm:col-span-2 block text-sm">
              <span className="text-slate-300">Subject</span>
              <input
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Important update from PenguinScribe"
              />
            </label>

            <label className="sm:col-span-2 block text-sm">
              <span className="text-slate-300">Title</span>
              <input
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Service Update"
              />
            </label>

            <label className="sm:col-span-2 block text-sm">
              <span className="text-slate-300">Subtitle (optional)</span>
              <input
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Here is what changed and what action is needed"
              />
            </label>

            <label className="sm:col-span-2 block text-sm">
              <span className="text-slate-300">Message</span>
              <textarea
                className="mt-1 min-h-[170px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write your complete message here..."
              />
            </label>

            <label className="block text-sm">
              <span className="text-slate-300">CTA Label (optional)</span>
              <input
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                placeholder="Open Dashboard"
              />
            </label>

            <label className="block text-sm">
              <span className="text-slate-300">CTA URL (optional)</span>
              <input
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="https://your-domain.com"
              />
            </label>

            <label className="sm:col-span-2 block text-sm">
              <span className="text-slate-300">CC Emails (optional)</span>
              <input
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed"
                value={ccEmails}
                onChange={(e) => setCcEmails(e.target.value)}
                placeholder="manager@company.com, ops@company.com"
                disabled={!isCcEnabled}
              />
              <p className="mt-1 text-xs text-slate-500">
                Comma-separated CC recipients. CC works only when exactly one non-custom recipient is selected.
              </p>
              {!isCcEnabled && (
                <p className="mt-1 text-xs text-amber-300">
                  CC is disabled when using custom email input or sending to multiple recipients.
                </p>
              )}
            </label>

            <div className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-800/40 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-200">Attachments</p>
                  <p className="text-xs text-slate-400">Up to 5 files, total 15MB.</p>
                </div>
                <label className="inline-flex cursor-pointer rounded-md border border-slate-600 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700">
                  Add files
                  <input
                    type="file"
                    multiple
                    className="hidden"
                    onChange={onAttachmentSelect}
                  />
                </label>
              </div>

              {attachments.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {attachments.map((file) => {
                    const key = `${file.name}:${file.size}:${file.lastModified}`;
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-3 rounded-md border border-slate-700 bg-slate-900/70 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs text-slate-200">{file.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {(file.size / 1024 / 1024).toFixed(2)} MB
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeAttachment(key)}
                          className="rounded border border-slate-600 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                        >
                          Remove
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500">No attachments selected.</p>
              )}
            </div>
          </div>
        </div>

        <div className="xl:col-span-5 space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Recipient Companies</h2>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAllCompaniesWithEmail}
                  className="rounded-md border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={clearCompanySelection}
                  className="rounded-md border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="mt-3 max-h-72 overflow-y-auto space-y-2 pr-1">
              {loadingCompanies ? (
                <p className="text-sm text-emerald-400">Loading companies...</p>
              ) : companies.length === 0 ? (
                <p className="text-sm text-slate-500">No companies found.</p>
              ) : (
                companies.map((company) => {
                  const checked = selectedCompanyIds.includes(company.id);
                  const disabled = !company.companyEmail;
                  return (
                    <label
                      key={company.id}
                      className={`flex items-start gap-3 rounded-lg border p-3 ${
                        checked
                          ? "border-emerald-500/40 bg-emerald-500/10"
                          : "border-slate-700 bg-slate-800/50"
                      } ${disabled ? "opacity-60" : ""}`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleCompanySelection(company.id)}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{company.name}</p>
                        <p className="text-xs text-slate-400 truncate">
                          {company.companyEmail || "No company email configured"}
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div>
            <h2 className="text-lg font-semibold">Custom Email IDs</h2>
            <p className="text-xs text-slate-400 mt-1">
              Add comma or line-separated email IDs.
            </p>
            <textarea
              className="mt-2 min-h-[120px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              value={customEmails}
              onChange={(e) => setCustomEmails(e.target.value)}
              placeholder="contact@company.com, team@company.com"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Google Sheets Lead Emails</h2>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAllLeadEmails}
                  className="rounded-md border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={clearLeadEmailSelection}
                  className="rounded-md border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  Clear
                </button>
              </div>
            </div>

            {loadingLeadEmails ? (
              <p className="mt-2 text-sm text-emerald-400">Loading sheet leads...</p>
            ) : (
              <div className="mt-3 space-y-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                    Pricing Leads ({pricingLeadEmails.length})
                  </p>
                  <div className="mt-2 max-h-32 overflow-y-auto space-y-2 pr-1">
                    {pricingLeadEmails.length === 0 ? (
                      <p className="text-xs text-slate-500">No pricing lead emails found.</p>
                    ) : (
                      pricingLeadEmails.map((email) => {
                        const checked = selectedLeadEmails.includes(email);
                        return (
                          <label
                            key={`pricing-${email}`}
                            className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs ${
                              checked
                                ? "border-emerald-500/40 bg-emerald-500/10"
                                : "border-slate-700 bg-slate-800/40"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleLeadEmailSelection(email)}
                            />
                            <span className="truncate">{email}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                    Contact Leads ({contactLeadEmails.length})
                  </p>
                  <div className="mt-2 max-h-32 overflow-y-auto space-y-2 pr-1">
                    {contactLeadEmails.length === 0 ? (
                      <p className="text-xs text-slate-500">No contact lead emails found.</p>
                    ) : (
                      contactLeadEmails.map((email) => {
                        const checked = selectedLeadEmails.includes(email);
                        return (
                          <label
                            key={`contact-${email}`}
                            className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs ${
                              checked
                                ? "border-emerald-500/40 bg-emerald-500/10"
                                : "border-slate-700 bg-slate-800/40"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleLeadEmailSelection(email)}
                            />
                            <span className="truncate">{email}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3 text-xs text-slate-300">
            <div>Company recipients: {companyRecipientCount}</div>
            <div>Pricing lead recipients: {pricingLeadSelectedCount}</div>
            <div>Contact lead recipients: {contactLeadSelectedCount}</div>
            <div>Custom entries: {parsedCustomEmails.length}</div>
            <div>CC entries: {isCcEnabled ? parsedCcEmails.length : 0}</div>
            <div>Attachments: {attachments.length}</div>
          </div>

          <button
            type="button"
            onClick={handleSend}
            disabled={submitting}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
          >
            {submitting ? "Sending..." : "Send Mail"}
          </button>
        </div>
      </section>

      <style jsx global>{`
        .mails-theme .bg-slate-900 {
          background-color: #ffffff !important;
        }

        .mails-theme .bg-slate-950,
        .mails-theme .bg-slate-900\/70,
        .mails-theme .bg-slate-800,
        .mails-theme .bg-slate-800\/50,
        .mails-theme .bg-slate-800\/40 {
          background-color: #f8fafc !important;
        }

        .mails-theme .border-slate-800,
        .mails-theme .border-slate-700,
        .mails-theme .border-slate-600 {
          border-color: #e2e8f0 !important;
        }

        .mails-theme .text-white,
        .mails-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .mails-theme .text-slate-200,
        .mails-theme .text-slate-300,
        .mails-theme .text-slate-400 {
          color: #475569 !important;
        }

        .mails-theme .text-slate-500 {
          color: #64748b !important;
        }

        .mails-theme .text-emerald-200 {
          color: #047857 !important;
        }

        .mails-theme .text-red-200 {
          color: #b91c1c !important;
        }

        .mails-theme .text-amber-300 {
          color: #92400e !important;
        }

        .mails-theme .bg-emerald-500\/10,
        .mails-theme .bg-emerald-900\/40 {
          background-color: #ecfdf5 !important;
        }

        .mails-theme .bg-red-900\/40 {
          background-color: #fef2f2 !important;
        }

        .mails-theme .border-emerald-500\/60,
        .mails-theme .border-emerald-500\/40 {
          border-color: #a7f3d0 !important;
        }

        .mails-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .mails-theme input,
        .mails-theme select,
        .mails-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .mails-theme input::placeholder,
        .mails-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .mails-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .mails-theme input:-webkit-autofill,
        .mails-theme input:-webkit-autofill:hover,
        .mails-theme input:-webkit-autofill:focus,
        .mails-theme textarea:-webkit-autofill,
        .mails-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }

        .mails-theme button.bg-white,
        .mails-theme button.bg-slate-50,
        .mails-theme button.bg-slate-100 {
          border: 1px solid #0f172a !important;
        }
      `}</style>
    </div>
  );
}
