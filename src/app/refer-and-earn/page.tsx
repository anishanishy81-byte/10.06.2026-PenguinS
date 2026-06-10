"use client";

import Navbar from "@/components/Navbar";
import { useAuth } from "@/lib/auth-context";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { Gift, SendHorizonal, Sparkles } from "lucide-react";

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

type FormState = {
  clientName: string;
  clientCompanyName: string;
  clientEmail: string;
  clientPhone: string;
  personalEmail: string;
  notes: string;
};

const INITIAL_FORM: FormState = {
  clientName: "",
  clientCompanyName: "",
  clientEmail: "",
  clientPhone: "",
  personalEmail: "",
  notes: "",
};

export default function ReferAndEarnPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [referralId, setReferralId] = useState("");

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (profile.role !== "USER" && profile.role !== "ADMIN") {
      router.replace("/dashboard");
    }
  }, [loading, profile, router, user]);

  useEffect(() => {
    if (profile?.email && !form.personalEmail) {
      setForm((prev) => ({ ...prev, personalEmail: profile.email || "" }));
    }
  }, [form.personalEmail, profile?.email]);

  const policyLines = useMemo(
    () => [
      "Earn 30% share on every active referred subscription.",
      "Recurring payouts continue while your client stays active.",
      "Higher client plans can generate higher annual payouts.",
      "Payouts are transferred based on each client's billing structure.",
    ],
    []
  );

  const faqs = useMemo(
    () => [
      {
        q: "How do I maximize earnings?",
        a: "Refer long-term clients and teams with larger usage needs. Since earnings are a percentage of paid plans, higher-value and longer-retained clients increase your payout potential.",
      },
      {
        q: "When do I get paid?",
        a: "Your referral amount is transferred according to the referred client's billing structure (for example monthly or annual billing cycles).",
      },
      {
        q: "Do earnings continue after the first payment?",
        a: "Yes. Earnings are recurring while the referred client remains active on a paid PenguinScribe plan.",
      },
      {
        q: "Are there any policy limits?",
        a: "Yes. Current policy includes a maximum of INR 10,000 per lead per year and INR 50,000 total per year across all referred leads.",
      },
    ],
    []
  );

  const validate = () => {
    if (
      !form.clientName.trim() ||
      !form.clientCompanyName.trim() ||
      !form.clientEmail.trim() ||
      !form.clientPhone.trim() ||
      !form.personalEmail.trim()
    ) {
      return "Please fill all required fields.";
    }

    if (!isEmail(form.clientEmail.trim())) {
      return "Client email is invalid.";
    }

    if (!isEmail(form.personalEmail.trim())) {
      return "Personal email is invalid.";
    }

    return "";
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;

    setError("");
    setSuccess("");
    setReferralId("");

    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/referrals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(form),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to submit referral lead.");
      }

      setReferralId(typeof data.referralId === "string" ? data.referralId : "");
      setSuccess(
        data.emailWarning
          ? `Referral submitted. ${data.emailWarning}`
          : "Referral submitted successfully. Confirmation email sent to your personal email."
      );
      setForm((prev) => ({
        ...INITIAL_FORM,
        personalEmail: prev.personalEmail,
      }));
    } catch (err: any) {
      setError(err?.message || "Failed to submit referral lead.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="animate-pulse text-slate-700 text-xl">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-slate-900 marketing-dashboard-theme pt-24">
      <Navbar />
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-slate-400">Referral Program</p>
              <h1 className="mt-2 text-2xl sm:text-3xl font-bold text-white inline-flex items-center gap-2">
                <Gift className="h-7 w-7 text-emerald-400" />
                Refer and Earn
              </h1>
              <p className="mt-2 text-slate-200 text-sm sm:text-base">
                Submit client leads and build recurring referral income as those clients continue using PenguinScribe.
              </p>
            </div>
            <div className="rounded-xl border border-emerald-300 bg-white px-4 py-3 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-emerald-700 inline-flex items-center gap-1.5 font-semibold">
                <Sparkles className="h-3.5 w-3.5" />
                Earning Potential
              </p>
              <ul className="mt-2 space-y-1 text-xs text-slate-800">
                {policyLines.map((line) => (
                  <li key={line}>• {line}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 text-red-700 px-4 py-3 text-sm">
            {error}
          </div>
        )}

        {success && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-700 px-4 py-3 text-sm">
            <p>{success}</p>
            {referralId && <p className="mt-1 font-semibold">Referral ID: {referralId}</p>}
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Client Name *</label>
                <input
                  value={form.clientName}
                  onChange={(e) => setForm((prev) => ({ ...prev, clientName: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Client full name"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Company Name *</label>
                <input
                  value={form.clientCompanyName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, clientCompanyName: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Client company"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Client Email *</label>
                <input
                  type="email"
                  value={form.clientEmail}
                  onChange={(e) => setForm((prev) => ({ ...prev, clientEmail: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="client@company.com"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Client Phone *</label>
                <input
                  value={form.clientPhone}
                  onChange={(e) => setForm((prev) => ({ ...prev, clientPhone: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Client phone number"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">Your Personal Email *</label>
              <input
                type="email"
                value={form.personalEmail}
                onChange={(e) => setForm((prev) => ({ ...prev, personalEmail: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="you@example.com"
              />
              <p className="mt-1 text-xs text-slate-500">
                Confirmation and referral id will be sent to this email.
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">Notes</label>
              <textarea
                value={form.notes}
                onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                rows={4}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Any context about this lead"
              />
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-400 text-white px-4 py-2.5 text-sm font-semibold"
              >
                <SendHorizonal className="h-4 w-4" />
                {submitting ? "Sending..." : "Send Referral"}
              </button>
              <p className="mt-2 text-xs text-slate-600">
                Terms &amp; Conditions apply. Read the referral policy{" "}
                <Link
                  href="/refer-and-earn/terms-and-conditions"
                  className="font-semibold text-emerald-700 hover:text-emerald-800 underline"
                >
                  here
                </Link>
                .
              </p>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">Referral Q&amp;A</h2>
          <p className="mt-1 text-sm text-slate-600">
            Everything you need to understand your earning flow and payout timing.
          </p>
          <div className="mt-4 grid gap-3">
            {faqs.map((item) => (
              <div key={item.q} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-sm font-semibold text-slate-900">Q: {item.q}</p>
                <p className="mt-1 text-sm text-slate-700">A: {item.a}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
