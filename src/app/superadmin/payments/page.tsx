"use client";

import { useAuth } from "@/lib/auth-context";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type Company = {
  id: string;
  name: string;
  limits?: {
    maxAdmins?: number | null;
    maxUsers?: number | null;
    maxTranscriptionHours?: number | null;
    maxOpenAITokens?: number | null;
    maxConcurrentSessions?: number | null;
  } | null;
  billing?: {
    planType?: "STARTER" | "PRO" | "ENTERPRISE";
    billingCycle?: "MONTHLY" | "YEARLY";
    planStartDate?: string;
    planEndDate?: string;
    status?: "ACTIVE" | "EXPIRED";
  } | null;
};

type PaymentRow = {
  id: string;
  planType: "STARTER" | "PRO" | "ENTERPRISE";
  billingCycle: "MONTHLY" | "YEARLY";
  periodStartDate: string;
  periodEndDate: string;
  amountInr: number | null;
  screenshotUrl: string;
  createdAt: string;
  createdBy?: {
    email?: string | null;
    name?: string | null;
  };
};

const PLAN_OPTIONS = ["STARTER", "PRO", "ENTERPRISE"] as const;
const CYCLE_OPTIONS = ["MONTHLY", "YEARLY"] as const;

export default function SuperadminPaymentsPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [loadingCompanies, setLoadingCompanies] = useState(true);

  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);

  const [planType, setPlanType] = useState<(typeof PLAN_OPTIONS)[number]>("STARTER");
  const [billingCycle, setBillingCycle] = useState<(typeof CYCLE_OPTIONS)[number]>("MONTHLY");
  const [planStartDate, setPlanStartDate] = useState("");
  const [amountInr, setAmountInr] = useState("");
  const [notes, setNotes] = useState("");
  const [screenshot, setScreenshot] = useState<File | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmMaxAdmins, setConfirmMaxAdmins] = useState("");
  const [confirmMaxUsers, setConfirmMaxUsers] = useState("");
  const [confirmMaxTranscriptionHours, setConfirmMaxTranscriptionHours] = useState("");
  const [confirmMaxOpenAITokens, setConfirmMaxOpenAITokens] = useState("");
  const [confirmMaxConcurrentSessions, setConfirmMaxConcurrentSessions] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const toLimitString = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value) ? String(value) : "";

  const syncConfirmLimitsFromCompany = (company: Company | null) => {
    const limits = company?.limits || {};
    setConfirmMaxAdmins(toLimitString(limits.maxAdmins));
    setConfirmMaxUsers(toLimitString(limits.maxUsers));
    setConfirmMaxTranscriptionHours(toLimitString(limits.maxTranscriptionHours));
    setConfirmMaxOpenAITokens(toLimitString(limits.maxOpenAITokens));
    setConfirmMaxConcurrentSessions(toLimitString(limits.maxConcurrentSessions));
  };

  const loadCompanies = async (currentUser: NonNullable<typeof user>) => {
    setLoadingCompanies(true);
    try {
      const token = await currentUser.getIdToken();
      const response = await fetch("/api/tenants", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch companies");
      }

      const tenants = Array.isArray(data.tenants) ? (data.tenants as Company[]) : [];
      setCompanies(tenants);

      const selected =
        tenants.find((item) => item.id === selectedTenantId) ||
        (tenants.length > 0 ? tenants[0] : null);

      if (selected) {
        setSelectedTenantId(selected.id);
        const billing = selected.billing || {};
        if (billing.planType) setPlanType(billing.planType);
        if (billing.billingCycle) setBillingCycle(billing.billingCycle);
        if (billing.planStartDate) {
          setPlanStartDate(String(billing.planStartDate).slice(0, 10));
        } else {
          setPlanStartDate(new Date().toISOString().slice(0, 10));
        }
        syncConfirmLimitsFromCompany(selected);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to fetch companies");
    } finally {
      setLoadingCompanies(false);
    }
  };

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

    void loadCompanies(user);
  }, [loading, profile, router, user]);

  const selectedCompany = useMemo(
    () => companies.find((item) => item.id === selectedTenantId) || null,
    [companies, selectedTenantId]
  );

  useEffect(() => {
    const loadPayments = async () => {
      if (!user || !selectedTenantId) {
        setPayments([]);
        return;
      }

      setLoadingPayments(true);
      try {
        const token = await user.getIdToken();
        const response = await fetch(`/api/superadmin/payments?tenantId=${encodeURIComponent(selectedTenantId)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || "Failed to fetch payments");
        }

        setPayments(Array.isArray(data.payments) ? data.payments : []);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to fetch payments");
      } finally {
        setLoadingPayments(false);
      }
    };

    void loadPayments();
  }, [selectedTenantId, user]);

  const handleCompanyChange = (tenantId: string) => {
    setSelectedTenantId(tenantId);

    const tenant = companies.find((item) => item.id === tenantId);
    const billing = tenant?.billing || {};

    if (billing.planType) setPlanType(billing.planType);
    if (billing.billingCycle) setBillingCycle(billing.billingCycle);
    if (billing.planStartDate) {
      setPlanStartDate(String(billing.planStartDate).slice(0, 10));
    }

    syncConfirmLimitsFromCompany(tenant || null);
  };

  const openConfirmModal = (event: React.FormEvent) => {
    event.preventDefault();

    if (!user || !selectedTenantId) return;

    setError("");
    setSuccess("");

    if (!planStartDate) {
      setError("Plan start date is required.");
      return;
    }

    if (!screenshot) {
      setError("Payment screenshot is required.");
      return;
    }

    setConfirmOpen(true);
  };

  const handleSubmit = async () => {
    if (!user || !selectedTenantId) return;

    setError("");
    setSuccess("");
    if (!screenshot) return;

    setSubmitting(true);
    try {
      const token = await user.getIdToken();
      const formData = new FormData();
      formData.set("tenantId", selectedTenantId);
      formData.set("planType", planType);
      formData.set("billingCycle", billingCycle);
      formData.set("planStartDate", new Date(planStartDate).toISOString());
      formData.set("amountInr", amountInr.trim());
      formData.set("notes", notes.trim());
      formData.set("maxAdmins", confirmMaxAdmins.trim());
      formData.set("maxUsers", confirmMaxUsers.trim());
      formData.set("maxTranscriptionHours", confirmMaxTranscriptionHours.trim());
      formData.set("maxOpenAITokens", confirmMaxOpenAITokens.trim());
      formData.set("maxConcurrentSessions", confirmMaxConcurrentSessions.trim());
      formData.set("screenshot", screenshot, screenshot.name);

      const response = await fetch("/api/superadmin/payments", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to update payment");
      }

      setSuccess(data.message || "Payment updated successfully.");
      setConfirmOpen(false);
      setScreenshot(null);
      setNotes("");

      const paymentsResponse = await fetch(
        `/api/superadmin/payments?tenantId=${encodeURIComponent(selectedTenantId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }
      );
      const paymentsData = await paymentsResponse.json().catch(() => ({}));
      if (paymentsResponse.ok) {
        setPayments(Array.isArray(paymentsData.payments) ? paymentsData.payments : []);
      }

      await loadCompanies(user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update payment");
    } finally {
      setSubmitting(false);
    }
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
    <div className="payments-theme p-4 sm:p-8 space-y-6 bg-white min-h-screen text-slate-900">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
        <h1 className="text-2xl sm:text-3xl font-bold">Payments</h1>
        <p className="mt-1 text-sm text-slate-600">
          Renew company billing periods and reactivate access by uploading payment proof.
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
        <form onSubmit={openConfirmModal} className="xl:col-span-7 space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="text-lg font-semibold">Update Company Payment</h2>

          <label className="block text-sm">
            <span className="text-slate-300">Company</span>
            <select
              value={selectedTenantId}
              onChange={(e) => handleCompanyChange(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              disabled={loadingCompanies}
            >
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
          </label>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="text-slate-300">Plan Type</span>
              <select
                value={planType}
                onChange={(e) => setPlanType(e.target.value as (typeof PLAN_OPTIONS)[number])}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              >
                {PLAN_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              <span className="text-slate-300">Billing Type</span>
              <select
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value as (typeof CYCLE_OPTIONS)[number])}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              >
                {CYCLE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="text-slate-300">Plan Start Date</span>
              <input
                type="date"
                value={planStartDate}
                onChange={(e) => setPlanStartDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              />
            </label>

            <label className="block text-sm">
              <span className="text-slate-300">Amount (INR)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amountInr}
                onChange={(e) => setAmountInr(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              />
            </label>
          </div>

          <label className="block text-sm">
            <span className="text-slate-300">Payment Screenshot</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => setScreenshot(e.target.files?.[0] || null)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
          </label>

          <label className="block text-sm">
            <span className="text-slate-300">Notes</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 min-h-[96px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              placeholder="Optional reference, transaction ID, remarks..."
            />
          </label>

          <button
            type="submit"
            disabled={submitting || !selectedTenantId}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:bg-slate-400 disabled:cursor-not-allowed text-white text-sm font-semibold"
          >
            {submitting ? "Updating payment..." : "Continue To Confirm Limits"}
          </button>
        </form>

        <aside className="xl:col-span-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
          <h2 className="text-lg font-semibold">Recent Payments</h2>

          {selectedCompany && (
            <div className="rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm text-slate-300">
              <p>
                <span className="text-slate-400">Company:</span> {selectedCompany.name}
              </p>
              <p>
                <span className="text-slate-400">Current Status:</span>{" "}
                {selectedCompany.billing?.status || "ACTIVE"}
              </p>
              <p>
                <span className="text-slate-400">Plan Ends:</span>{" "}
                {selectedCompany.billing?.planEndDate
                  ? String(selectedCompany.billing.planEndDate).slice(0, 10)
                  : "-"}
              </p>
            </div>
          )}

          {loadingPayments ? (
            <div className="text-sm text-slate-400">Loading payments...</div>
          ) : payments.length === 0 ? (
            <div className="text-sm text-slate-400">No payment records yet.</div>
          ) : (
            <div className="space-y-3 max-h-[520px] overflow-auto pr-1">
              {payments.map((payment) => (
                <article key={payment.id} className="rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm text-slate-300">
                  <p>
                    <span className="text-slate-400">Plan:</span> {payment.planType} ({payment.billingCycle})
                  </p>
                  <p>
                    <span className="text-slate-400">Period:</span> {String(payment.periodStartDate).slice(0, 10)} to {String(payment.periodEndDate).slice(0, 10)}
                  </p>
                  <p>
                    <span className="text-slate-400">Amount:</span> {payment.amountInr !== null ? `INR ${payment.amountInr}` : "-"}
                  </p>
                  <p>
                    <span className="text-slate-400">Updated:</span> {String(payment.createdAt).slice(0, 10)}
                  </p>
                  {payment.screenshotUrl && (
                    <a
                      href={payment.screenshotUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex mt-2 text-blue-700 hover:text-blue-800"
                    >
                      View Screenshot
                    </a>
                  )}
                </article>
              ))}
            </div>
          )}
        </aside>
      </section>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-5 sm:p-6">
            <h3 className="text-lg font-semibold text-white">Confirm Limits Before Reactivation</h3>
            <p className="text-sm text-slate-400 mt-1 mb-4">
              Review or edit company limits, then confirm payment reactivation. Transcription and formatting usage counters will reset to zero.
            </p>

            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="text-slate-300">Max Admins</span>
                <input
                  type="number"
                  min="0"
                  value={confirmMaxAdmins}
                  onChange={(e) => setConfirmMaxAdmins(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  placeholder="No limit"
                />
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Max Users</span>
                <input
                  type="number"
                  min="0"
                  value={confirmMaxUsers}
                  onChange={(e) => setConfirmMaxUsers(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  placeholder="No limit"
                />
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Max Transcription Hours</span>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={confirmMaxTranscriptionHours}
                  onChange={(e) => setConfirmMaxTranscriptionHours(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  placeholder="No limit"
                />
              </label>

              <label className="block text-sm">
                <span className="text-slate-300">Max OpenAI Tokens</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={confirmMaxOpenAITokens}
                  onChange={(e) => setConfirmMaxOpenAITokens(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  placeholder="No limit"
                />
              </label>

              <label className="block text-sm sm:col-span-2">
                <span className="text-slate-300">Max Concurrent Sessions</span>
                <input
                  type="number"
                  min="0"
                  value={confirmMaxConcurrentSessions}
                  onChange={(e) => setConfirmMaxConcurrentSessions(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  placeholder="No limit"
                />
              </label>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-700 text-slate-200 hover:border-slate-500"
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:bg-slate-400 disabled:cursor-not-allowed text-white font-semibold"
              >
                {submitting ? "Reactivating..." : "Confirm And Reactivate"}
              </button>
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        .payments-theme .bg-slate-900,
        .payments-theme .bg-slate-950 {
          background-color: #ffffff !important;
        }

        .payments-theme .bg-red-900\/40 {
          background-color: #fef2f2 !important;
        }

        .payments-theme .bg-emerald-900\/40,
        .payments-theme .bg-emerald-500\/10 {
          background-color: #ecfdf5 !important;
        }

        .payments-theme .border-slate-800,
        .payments-theme .border-slate-700,
        .payments-theme .border-slate-600,
        .payments-theme .border-slate-500 {
          border-color: #e2e8f0 !important;
        }

        .payments-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .payments-theme .border-emerald-500\/40 {
          border-color: #a7f3d0 !important;
        }

        .payments-theme .text-white,
        .payments-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .payments-theme .text-slate-200,
        .payments-theme .text-slate-300,
        .payments-theme .text-slate-400 {
          color: #475569 !important;
        }

        .payments-theme .text-slate-500 {
          color: #64748b !important;
        }

        .payments-theme .text-emerald-200 {
          color: #047857 !important;
        }

        .payments-theme .text-red-200 {
          color: #b91c1c !important;
        }

        .payments-theme input,
        .payments-theme select,
        .payments-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .payments-theme input::placeholder,
        .payments-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .payments-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .payments-theme input:-webkit-autofill,
        .payments-theme input:-webkit-autofill:hover,
        .payments-theme input:-webkit-autofill:focus,
        .payments-theme textarea:-webkit-autofill,
        .payments-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }

        .payments-theme button.bg-white,
        .payments-theme button.bg-slate-50,
        .payments-theme button.bg-slate-100 {
          border: 1px solid #0f172a !important;
        }
      `}</style>
    </div>
  );
}
