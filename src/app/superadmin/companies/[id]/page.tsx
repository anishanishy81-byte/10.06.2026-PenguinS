"use client";

import { use, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FULL_ACCESS_PERMISSIONS, UserPermissions } from "@/lib/permissions";
import { BillingCycle, PlanType } from "@/lib/company-billing";

const INDUSTRIES = [
  "Technology",
  "Healthcare",
  "Finance",
  "Education",
  "Manufacturing",
  "Retail",
  "Hospitality",
  "Transportation",
  "Construction",
  "Energy",
  "Real Estate",
  "Media",
  "Telecommunications",
  "Government",
  "Nonprofit",
  "Agriculture",
  "Automotive",
  "Legal",
  "Consulting",
  "Entertainment",
  "Logistics",
  "Aerospace",
  "Insurance",
  "Pharmaceuticals",
  "Biotechnology",
];

interface CompanyDetails {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  companyEmail: string | null;
  industry: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  active: boolean;
  billing?: {
    planType?: PlanType;
    billingCycle?: BillingCycle;
    planStartDate?: string;
    planEndDate?: string;
    status?: "ACTIVE" | "EXPIRED";
  } | null;
  limits: {
    maxAdmins: number | null;
    maxUsers: number | null;
    maxTranscriptionHours: number | null;
    maxOpenAITokens: number | null;
    maxConcurrentSessions: number | null;
  } | null;
  accessPolicy: UserPermissions;
  usage: {
    transcriptionHours: number;
    openaiTokens: number;
    openaiPromptTokens: number;
    openaiCompletionTokens: number;
    openaiCalls: number;
  } | null;
  usageLifetime?: {
    totalTranscriptionCount?: number;
    transcriptionCount?: number;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export default function CompanyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { user } = useAuth();
  const router = useRouter();
  const [company, setCompany] = useState<CompanyDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [companyEmail, setCompanyEmail] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [active, setActive] = useState(true);
  const [maxAdmins, setMaxAdmins] = useState("");
  const [maxUsers, setMaxUsers] = useState("");
  const [maxTranscriptionHours, setMaxTranscriptionHours] = useState("");
  const [maxOpenAITokens, setMaxOpenAITokens] = useState("");
  const [maxConcurrentSessions, setMaxConcurrentSessions] = useState("");
  const [planType, setPlanType] = useState<PlanType>("STARTER");
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("MONTHLY");
  const [planStartDate, setPlanStartDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const buildFullAccessPolicy = (): UserPermissions => ({
    pages: { ...FULL_ACCESS_PERMISSIONS.pages },
    features: { ...FULL_ACCESS_PERMISSIONS.features },
  });
  const [accessPolicy, setAccessPolicy] = useState<UserPermissions>(
    buildFullAccessPolicy()
  );

  const hydrateForm = (data: CompanyDetails) => {
    setName(data.name || "");
    setIndustry(data.industry || "");
    setCompanyEmail(data.companyEmail || "");
    setAddress(data.address || "");
    setPhone(data.phone || "");
    setWebsite(data.website || "");
    setLogoPreview(data.logo || null);
    setActive(data.active !== false);
    setMaxAdmins(
      typeof data.limits?.maxAdmins === "number"
        ? String(data.limits.maxAdmins)
        : ""
    );
    setMaxUsers(
      typeof data.limits?.maxUsers === "number"
        ? String(data.limits.maxUsers)
        : ""
    );
    setMaxTranscriptionHours(
      typeof data.limits?.maxTranscriptionHours === "number"
        ? String(data.limits.maxTranscriptionHours)
        : ""
    );
    setMaxOpenAITokens(
      typeof data.limits?.maxOpenAITokens === "number"
        ? String(data.limits.maxOpenAITokens)
        : ""
    );
    setMaxConcurrentSessions(
      typeof data.limits?.maxConcurrentSessions === "number"
        ? String(data.limits.maxConcurrentSessions)
        : ""
    );
    setPlanType(
      data.billing?.planType === "PRO" || data.billing?.planType === "ENTERPRISE"
        ? data.billing.planType
        : "STARTER"
    );
    setBillingCycle(data.billing?.billingCycle === "YEARLY" ? "YEARLY" : "MONTHLY");
    setPlanStartDate(
      typeof data.billing?.planStartDate === "string" && data.billing.planStartDate
        ? new Date(data.billing.planStartDate).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10)
    );
    setAccessPolicy(
      data.accessPolicy
        ? {
            pages: { ...data.accessPolicy.pages },
            features: { ...data.accessPolicy.features },
          }
        : buildFullAccessPolicy()
    );
  };

  useEffect(() => {
    const fetchCompany = async () => {
      if (!user) return;
      setLoading(true);
      try {
        const token = await user.getIdToken();
        const res = await fetch(`/api/tenants/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error("Failed to load company");
        }
        const data = await res.json();
        setCompany(data.tenant);
        hydrateForm(data.tenant);
      } catch (err: any) {
        setError(err.message || "Failed to load company");
      } finally {
        setLoading(false);
      }
    };

    fetchCompany();
  }, [user, id]);

  const handleLogoFile = (file: File) => {
    const allowedTypes = [
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/svg+xml",
    ];

    if (
      !allowedTypes.includes(file.type) &&
      !file.name.match(/\.(png|jpe?g|webp|svg)$/i)
    ) {
      setError("Logo must be a PNG, JPG, WEBP, or SVG file");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setError("Logo file must be under 2MB");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setLogoPreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    handleLogoFile(file);
  };

  const handleLogoDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    handleLogoFile(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setError("");
    setSuccess("");
    setSaving(true);

    try {
      const normalizeLimit = (value: string) => {
        if (!value) return null;
        const parsed = Number(value);
        if (Number.isNaN(parsed) || parsed < 0) return null;
        return parsed;
      };

      const safePlanStartDate = planStartDate
        ? new Date(planStartDate).toISOString()
        : new Date().toISOString();

      const token = await user.getIdToken();
      const res = await fetch(`/api/tenants/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name,
          logo: logoPreview,
          companyEmail,
          industry,
          address,
          phone,
          website,
          active,
          limits: {
            maxAdmins: normalizeLimit(maxAdmins),
            maxUsers: normalizeLimit(maxUsers),
            maxTranscriptionHours: normalizeLimit(maxTranscriptionHours),
            maxOpenAITokens: normalizeLimit(maxOpenAITokens),
            maxConcurrentSessions: normalizeLimit(maxConcurrentSessions),
          },
          billing: {
            planType,
            billingCycle,
            planStartDate: safePlanStartDate,
            status: company?.billing?.status === "EXPIRED" ? "EXPIRED" : "ACTIVE",
          },
          accessPolicy,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to update company");
      }

      setSuccess("Company updated successfully");
    } catch (err: any) {
      setError(err.message || "Failed to update company");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="animate-pulse text-slate-700 text-xl">Loading...</div>
      </div>
    );
  }

  if (!company) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-red-700">Company not found</div>
      </div>
    );
  }

  const lifetimeTranscriptions =
    typeof company.usageLifetime?.totalTranscriptionCount === "number"
      ? company.usageLifetime.totalTranscriptionCount
      : typeof company.usageLifetime?.transcriptionCount === "number"
      ? company.usageLifetime.transcriptionCount
      : 0;

  return (
    <div className="company-detail-theme p-4 sm:p-8 bg-white min-h-screen">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Manage Company</h1>
          <p className="text-slate-600 mt-1">Update company settings and limits</p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/superadmin/companies"
            className="px-4 py-2 text-sm rounded-lg border border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
          >
            Back to Companies
          </Link>
        </div>
      </div>

      {success && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-lg px-4 py-3 mb-6 text-sm">
          {success}
        </div>
      )}
      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-lg px-4 py-3 mb-6 text-sm">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-8 space-y-8"
      >
        <div>
          <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4">
            Company Details
          </h3>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:row-span-2">
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Company Logo
              </label>
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleLogoDrop}
                className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors group h-44 flex flex-col items-center justify-center ${
                  isDragging
                    ? "border-emerald-400 bg-emerald-500/10"
                    : "border-slate-700 hover:border-emerald-500/50"
                }`}
              >
                {logoPreview ? (
                  <div className="relative w-full h-full flex items-center justify-center">
                    <img
                      src={logoPreview}
                      alt="Logo preview"
                      className="max-h-32 max-w-full object-contain rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLogoPreview(null);
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                      className="absolute top-0 right-0 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs hover:bg-red-600"
                    >
                      &times;
                    </button>
                  </div>
                ) : (
                  <>
                    <svg
                      className="w-10 h-10 text-slate-600 group-hover:text-emerald-500/50 mb-2 transition-colors"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.5}
                        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                    <p className="text-sm text-slate-500">Drop logo here</p>
                    <p className="text-xs text-slate-600 mt-1">PNG, JPG, WEBP, SVG up to 2MB</p>
                  </>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoChange}
                className="hidden"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Company Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Industry
              </label>
              <select
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              >
                <option value="">Select industry</option>
                {INDUSTRIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Company Email
              </label>
              <input
                type="email"
                value={companyEmail}
                onChange={(e) => setCompanyEmail(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Phone
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Website
              </label>
              <input
                type="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              />
            </div>

            <div className="flex items-center gap-3">
              <input
                id="company-active"
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              <label htmlFor="company-active" className="text-sm text-slate-300">
                Company is active
              </label>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800" />

        <div>
          <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4">
            Usage Limits
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Max Admins
              </label>
              <input
                type="number"
                min={0}
                value={maxAdmins}
                onChange={(e) => setMaxAdmins(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                placeholder="No limit"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Max Users
              </label>
              <input
                type="number"
                min={0}
                value={maxUsers}
                onChange={(e) => setMaxUsers(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                placeholder="No limit"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Max Transcription Hours
              </label>
              <input
                type="number"
                min={0}
                step="0.1"
                value={maxTranscriptionHours}
                onChange={(e) => setMaxTranscriptionHours(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                placeholder="No limit"
              />
              <p className="text-xs text-slate-500 mt-1">
                Current usage: {company.usage?.transcriptionHours?.toFixed(2) || "0.00"}h
              </p>
              <p className="text-xs text-emerald-300 mt-1">
                Lifetime transcriptions: {lifetimeTranscriptions}
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Max OpenAI Tokens
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={maxOpenAITokens}
                onChange={(e) => setMaxOpenAITokens(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                placeholder="No limit"
              />
              <p className="text-xs text-slate-500 mt-1">
                Current usage: {company.usage?.openaiTokens ?? 0} tokens
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Max Concurrent Sessions
              </label>
              <input
                type="number"
                min={0}
                value={maxConcurrentSessions}
                onChange={(e) => setMaxConcurrentSessions(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                placeholder="No limit"
              />
              <p className="text-xs text-slate-500 mt-1">
                Open draft sessions allowed at a time.
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-800/70 border border-slate-700 rounded-lg p-4">
              <p className="text-xs text-slate-400">OpenAI Calls</p>
              <p className="text-xl font-semibold text-white mt-1">{company.usage?.openaiCalls ?? 0}</p>
            </div>
            <div className="bg-slate-800/70 border border-slate-700 rounded-lg p-4">
              <p className="text-xs text-slate-400">Prompt Tokens</p>
              <p className="text-xl font-semibold text-violet-300 mt-1">
                {company.usage?.openaiPromptTokens ?? 0}
              </p>
            </div>
            <div className="bg-slate-800/70 border border-slate-700 rounded-lg p-4">
              <p className="text-xs text-slate-400">Completion Tokens</p>
              <p className="text-xl font-semibold text-emerald-300 mt-1">
                {company.usage?.openaiCompletionTokens ?? 0}
              </p>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800" />

        <div>
          <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4">
            Billing Plan
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Plan Type
              </label>
              <select
                value={planType}
                onChange={(e) =>
                  setPlanType(e.target.value as PlanType)
                }
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              >
                <option value="STARTER">Starter</option>
                <option value="PRO">Pro</option>
                <option value="ENTERPRISE">Enterprise</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Billing Cycle
              </label>
              <select
                value={billingCycle}
                onChange={(e) =>
                  setBillingCycle(e.target.value as BillingCycle)
                }
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              >
                <option value="MONTHLY">Monthly</option>
                <option value="YEARLY">Yearly</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Plan Start Date
              </label>
              <input
                type="date"
                value={planStartDate}
                onChange={(e) => setPlanStartDate(e.target.value)}
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
              />
            </div>
          </div>
          <p className="text-xs text-slate-500 mt-3">
            Plan end date is auto-calculated by billing cycle. Use the Payments page to reactivate expired companies after payment.
          </p>
        </div>

        <div className="border-t border-slate-800" />

        <div>
          <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4">
            Company Access Policy
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Manage which pages and features are available for this company.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-slate-800/70 border border-slate-700 rounded-lg p-4 space-y-3">
              <p className="text-sm font-semibold text-white">Pages</p>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Dashboard
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.dashboard}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, dashboard: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Record
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.record}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, record: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Recordings
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.recordings}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, recordings: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Transcriptions
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.transcriptions}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, transcriptions: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Sessions
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.sessions}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, sessions: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Formating
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.formating}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, formating: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Support
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.support}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, support: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Profile
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.profile}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, profile: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Notifications
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.notifications}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, notifications: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Users
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.users}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, users: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Audit
                <input
                  type="checkbox"
                  checked={accessPolicy.pages.audit}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      pages: { ...prev.pages, audit: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
            </div>

            <div className="bg-slate-800/70 border border-slate-700 rounded-lg p-4 space-y-3">
              <p className="text-sm font-semibold text-white">Features</p>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Dashboard: Upload Audio
                <input
                  type="checkbox"
                  checked={accessPolicy.features.dashboardUploadAudio}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        dashboardUploadAudio: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Dashboard: Select Saved Audio
                <input
                  type="checkbox"
                  checked={accessPolicy.features.dashboardSelectSavedAudio}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        dashboardSelectSavedAudio: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Dashboard: Transcribe
                <input
                  type="checkbox"
                  checked={accessPolicy.features.dashboardTranscribe}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        dashboardTranscribe: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Dashboard: Edit Transcription History
                <input
                  type="checkbox"
                  checked={accessPolicy.features.dashboardEditTranscriptionHistory}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        dashboardEditTranscriptionHistory: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Formating: Open Settings
                <input
                  type="checkbox"
                  checked={accessPolicy.features.formatingOpenSettings}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        formatingOpenSettings: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Formating: Generate Final Format
                <input
                  type="checkbox"
                  checked={accessPolicy.features.formatingGenerateFinalFormat}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        formatingGenerateFinalFormat: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Users: Edit Access
                <input
                  type="checkbox"
                  checked={accessPolicy.features.usersEditAccess}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        usersEditAccess: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Users: Disable/Enable
                <input
                  type="checkbox"
                  checked={accessPolicy.features.usersDisable}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        usersDisable: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-slate-300">
                Users: Delete
                <input
                  type="checkbox"
                  checked={accessPolicy.features.usersDelete}
                  onChange={(e) =>
                    setAccessPolicy((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        usersDelete: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row justify-end gap-3">
          <button
            type="button"
            onClick={() => router.push("/superadmin/companies")}
            className="w-full sm:w-auto px-6 py-2.5 bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200 rounded-lg font-medium text-sm transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-6 py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-800 disabled:cursor-not-allowed text-white rounded-lg font-medium text-sm transition-colors"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </form>

      <style jsx global>{`
        .company-detail-theme .bg-slate-900 {
          background-color: #ffffff !important;
        }

        .company-detail-theme .bg-slate-950,
        .company-detail-theme .bg-slate-800,
        .company-detail-theme .bg-slate-800\/70 {
          background-color: #f8fafc !important;
        }

        .company-detail-theme .border-slate-800,
        .company-detail-theme .border-slate-700 {
          border-color: #e2e8f0 !important;
        }

        .company-detail-theme .text-white {
          color: #0f172a !important;
        }

        .company-detail-theme .text-slate-400,
        .company-detail-theme .text-slate-300,
        .company-detail-theme .text-slate-500,
        .company-detail-theme .text-slate-600 {
          color: #475569 !important;
        }

        .company-detail-theme .text-emerald-300,
        .company-detail-theme .text-emerald-400 {
          color: #047857 !important;
        }

        .company-detail-theme .text-violet-300 {
          color: #5b21b6 !important;
        }

        .company-detail-theme .bg-emerald-500\/10 {
          background-color: #ecfdf5 !important;
        }

        .company-detail-theme .bg-red-500\/10 {
          background-color: #fef2f2 !important;
        }

        .company-detail-theme .text-red-400 {
          color: #b91c1c !important;
        }

        .company-detail-theme .placeholder-slate-500::placeholder {
          color: #94a3b8 !important;
        }

        .company-detail-theme input,
        .company-detail-theme select,
        .company-detail-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .company-detail-theme input::placeholder,
        .company-detail-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .company-detail-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .company-detail-theme input:-webkit-autofill,
        .company-detail-theme input:-webkit-autofill:hover,
        .company-detail-theme input:-webkit-autofill:focus,
        .company-detail-theme textarea:-webkit-autofill,
        .company-detail-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }
      `}</style>
    </div>
  );
}
