"use client";

import Navbar from "@/components/Navbar";
import { useAuth } from "@/lib/auth-context";
import { hasPageAccess } from "@/lib/permissions";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type BillingPayload = {
  company: {
    tenantId: string;
    tenantName: string;
    companyEmail: string | null;
  };
  billing: {
    planType: "STARTER" | "PRO" | "ENTERPRISE";
    billingCycle: "MONTHLY" | "YEARLY";
    planStartDate: string;
    planEndDate: string | null;
    status: "ACTIVE" | "EXPIRED";
    monthlyEquivalentInr: number | null;
  };
  payments: Array<{
    id: string;
    planType: "STARTER" | "PRO" | "ENTERPRISE";
    billingCycle: "MONTHLY" | "YEARLY";
    periodStartDate: string | null;
    periodEndDate: string | null;
    amountInr: number | null;
    createdAt: string | null;
  }>;
};

const PLAN_OPTIONS = ["STARTER", "PRO", "ENTERPRISE"] as const;
const CYCLE_OPTIONS = ["MONTHLY", "YEARLY"] as const;

export default function BillingPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [data, setData] = useState<BillingPayload | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [sending, setSending] = useState(false);

  const [requestedPlanType, setRequestedPlanType] = useState<(typeof PLAN_OPTIONS)[number]>("PRO");
  const [requestedBillingCycle, setRequestedBillingCycle] = useState<(typeof CYCLE_OPTIONS)[number]>("MONTHLY");
  const [note, setNote] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (loading) return;

    if (!user || !profile) {
      router.replace("/login");
      return;
    }

    if (profile.role !== "ADMIN") {
      router.replace("/dashboard");
      return;
    }

    if (!hasPageAccess(profile.role, profile.permissions, "billing")) {
      router.replace("/dashboard");
      return;
    }

    const loadData = async () => {
      setLoadingData(true);
      setError("");
      try {
        const token = await user.getIdToken();
        const response = await fetch("/api/billing", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });

        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload.error || "Failed to load billing details");
        }

        setData(payload as BillingPayload);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to load billing details");
      } finally {
        setLoadingData(false);
      }
    };

    void loadData();
  }, [loading, profile, router, user]);

  const monthlyText = useMemo(() => {
    if (!data?.billing) return "-";
    if (data.billing.planType === "ENTERPRISE") {
      return "Custom enterprise pricing";
    }
    if (typeof data.billing.monthlyEquivalentInr === "number") {
      return `INR ${data.billing.monthlyEquivalentInr.toLocaleString("en-IN")}`;
    }
    return "-";
  }, [data]);

  const sendUpgradeRequest = async () => {
    if (!user) return;

    setError("");
    setSuccess("");
    setSending(true);

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/billing", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          requestedPlanType,
          requestedBillingCycle,
          note,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || "Failed to send upgrade request");
      }

      setSuccess(payload.message || "Upgrade request sent successfully.");
      setNote("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send upgrade request");
    } finally {
      setSending(false);
    }
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="animate-pulse text-slate-700 text-xl">Loading...</div>
      </div>
    );
  }

  if (profile.role !== "ADMIN") {
    return null;
  }

  return (
    <div className="min-h-screen bg-white text-slate-900 marketing-dashboard-theme pt-24">
      <Navbar />
      <main className="max-w-7xl mx-auto p-4 sm:p-8 space-y-5">
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Billing & Plan</h1>
          <p className="text-slate-400 mt-1 text-sm">
            View your current plan details and request an upgrade.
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

        <section className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            <article className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              {loadingData || !data ? (
                <div className="text-slate-400 text-sm">Loading billing details...</div>
              ) : (
                <div className="space-y-4 text-sm">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-slate-400 text-xs">Company</p>
                      <p className="text-white font-medium mt-1">{data.company.tenantName}</p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-slate-400 text-xs">Status</p>
                      <p className={`font-semibold mt-1 ${data.billing.status === "EXPIRED" ? "text-red-300" : "text-emerald-300"}`}>
                        {data.billing.status}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-slate-400 text-xs">Current Plan</p>
                      <p className="text-white font-medium mt-1">{data.billing.planType}</p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-slate-400 text-xs">Billing Type</p>
                      <p className="text-white font-medium mt-1">{data.billing.billingCycle}</p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-slate-400 text-xs">Plan Start Date</p>
                      <p className="text-white font-medium mt-1">{String(data.billing.planStartDate).slice(0, 10)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
                      <p className="text-slate-400 text-xs">Plan End Date</p>
                      <p className="text-white font-medium mt-1">
                        {data.billing.planEndDate ? String(data.billing.planEndDate).slice(0, 10) : "-"}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3 sm:col-span-2">
                      <p className="text-slate-400 text-xs">Monthly Payment (Reference)</p>
                      <p className="text-white font-medium mt-1">{monthlyText}</p>
                    </div>
                  </div>
                </div>
              )}
            </article>

            <article className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <h2 className="text-white text-lg font-semibold mb-3">Monthly Payments / Recent History</h2>
              {loadingData ? (
                <div className="text-slate-400 text-sm">Loading payments...</div>
              ) : !data || data.payments.length === 0 ? (
                <div className="text-slate-400 text-sm">No payments found yet.</div>
              ) : (
                <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                  {data.payments.map((row) => (
                    <div key={row.id} className="rounded-lg border border-slate-700 bg-slate-800/60 p-3 text-sm">
                      <p className="text-white font-medium">
                        {row.planType} ({row.billingCycle})
                      </p>
                      <p className="text-slate-300 text-xs mt-1">
                        Period: {row.periodStartDate ? row.periodStartDate.slice(0, 10) : "-"} to {row.periodEndDate ? row.periodEndDate.slice(0, 10) : "-"}
                      </p>
                      <p className="text-slate-300 text-xs mt-1">
                        Amount: {typeof row.amountInr === "number" ? `INR ${row.amountInr.toLocaleString("en-IN")}` : "-"}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>

          <aside className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
            <h2 className="text-white text-lg font-semibold">Request Plan Upgrade</h2>
            <p className="text-slate-400 text-sm">
              Select your preferred plan and billing cycle. Request will be sent to superadmin email.
            </p>

            <label className="block text-sm">
              <span className="text-slate-300">Requested Plan</span>
              <select
                value={requestedPlanType}
                onChange={(e) => setRequestedPlanType(e.target.value as (typeof PLAN_OPTIONS)[number])}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
              >
                {PLAN_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              <span className="text-slate-300">Requested Billing Type</span>
              <select
                value={requestedBillingCycle}
                onChange={(e) => setRequestedBillingCycle(e.target.value as (typeof CYCLE_OPTIONS)[number])}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
              >
                {CYCLE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              <span className="text-slate-300">Note (optional)</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="mt-1 min-h-[100px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                placeholder="Any context for superadmin (team size, expected usage, etc.)"
              />
            </label>

            <button
              type="button"
              onClick={sendUpgradeRequest}
              disabled={sending}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800 disabled:cursor-not-allowed text-white text-sm font-semibold"
            >
              {sending ? "Sending request..." : "Send Upgrade Request"}
            </button>
          </aside>
        </section>
      </main>
    </div>
  );
}
