"use client";

import { useAuth } from "@/lib/auth-context";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { FULL_ACCESS_PERMISSIONS, UserPermissions } from "@/lib/permissions";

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

interface Company {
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
    planType?: "STARTER" | "PRO" | "ENTERPRISE";
    billingCycle?: "MONTHLY" | "YEARLY";
    planStartDate?: string;
    planEndDate?: string;
    status?: "ACTIVE" | "EXPIRED";
  } | null;
  accessPolicy: UserPermissions;
  createdAt: string;
  _count: {
    users: number;
    transcriptions: number;
  };
  usageLifetime?: {
    totalTranscriptionCount?: number;
    transcriptionCount?: number;
  } | null;
}

export default function CompaniesPage() {
  const { user, profile } = useAuth();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [adminError, setAdminError] = useState("");
  const [adminSuccess, setAdminSuccess] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Form fields
  const [companyName, setCompanyName] = useState("");
  const [industry, setIndustry] = useState("");
  const [companyEmail, setCompanyEmail] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [maxAdmins, setMaxAdmins] = useState("");
  const [maxUsers, setMaxUsers] = useState("");
  const [maxTranscriptionHours, setMaxTranscriptionHours] = useState("");
  const [maxConcurrentSessions, setMaxConcurrentSessions] = useState("");
  const [planType, setPlanType] = useState<"STARTER" | "PRO" | "ENTERPRISE">("STARTER");
  const [billingCycle, setBillingCycle] = useState<"MONTHLY" | "YEARLY">("MONTHLY");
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
  const [adminCompanyId, setAdminCompanyId] = useState<string | null>(null);
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [deleteModalCompany, setDeleteModalCompany] = useState<Company | null>(null);
  const [deleteOtp, setDeleteOtp] = useState("");
  const [requestingDeleteOtp, setRequestingDeleteOtp] = useState(false);
  const [deletingCompany, setDeletingCompany] = useState(false);
  const [deleteOtpRequested, setDeleteOtpRequested] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteSuccess, setDeleteSuccess] = useState("");

  const isRootController = profile?.role === "SUPERADMIN";

  const fetchCompanies = async () => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/tenants", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setCompanies(data.tenants || []);
      }
    } catch (err) {
      console.error("Failed to fetch companies:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCompanies();
  }, [user]);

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

  const resetForm = () => {
    setCompanyName("");
    setIndustry("");
    setCompanyEmail("");
    setAddress("");
    setPhone("");
    setWebsite("");
    setMaxAdmins("");
    setMaxUsers("");
    setMaxTranscriptionHours("");
    setMaxConcurrentSessions("");
    setPlanType("STARTER");
    setBillingCycle("MONTHLY");
    setPlanStartDate(new Date().toISOString().slice(0, 10));
    setAccessPolicy(buildFullAccessPolicy());
    setLogoPreview(null);
    setError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setSubmitting(true);

    try {
      const normalizeLimit = (value: string) => {
        if (!value) return null;
        const parsed = Number(value);
        if (Number.isNaN(parsed) || parsed < 0) return null;
        return parsed;
      };

      const token = await user!.getIdToken();
      const safePlanStartDate = planStartDate
        ? new Date(planStartDate).toISOString()
        : new Date().toISOString();
      const res = await fetch("/api/tenants", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyName,
          logo: logoPreview,
          companyEmail,
          industry,
          address,
          phone,
          website,
          maxAdmins: normalizeLimit(maxAdmins),
          maxUsers: normalizeLimit(maxUsers),
          maxTranscriptionHours: normalizeLimit(maxTranscriptionHours),
          maxConcurrentSessions: normalizeLimit(maxConcurrentSessions),
          accessPolicy,
          planType,
          billingCycle,
          planStartDate: safePlanStartDate,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Failed to create company");
        return;
      }

      setSuccess(`Company "${data.company.name}" created successfully!`);
      resetForm();
      setShowForm(false);
      fetchCompanies();
    } catch (err: any) {
      setError(err.message || "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  };

  const resetAdminForm = () => {
    setAdminName("");
    setAdminEmail("");
    setAdminPassword("");
    setShowAdminPassword(false);
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminCompanyId || !user) return;

    setAdminError("");
    setAdminSuccess("");
    setAdminSubmitting(true);

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/tenants/admins", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tenantId: adminCompanyId,
          adminName,
          adminEmail,
          adminPassword,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setAdminError(data.error || "Failed to create admin");
        return;
      }

      setAdminSuccess(`Admin created for ${data.admin.name}`);
      resetAdminForm();
      fetchCompanies();
    } catch (err: any) {
      setAdminError(err.message || "Something went wrong");
    } finally {
      setAdminSubmitting(false);
    }
  };

  const openDeleteModal = (company: Company) => {
    setDeleteModalCompany(company);
    setDeleteOtp("");
    setDeleteOtpRequested(false);
    setDeleteError("");
    setDeleteSuccess("");
  };

  const closeDeleteModal = () => {
    setDeleteModalCompany(null);
    setDeleteOtp("");
    setDeleteOtpRequested(false);
    setDeleteError("");
    setDeleteSuccess("");
    setRequestingDeleteOtp(false);
    setDeletingCompany(false);
  };

  const requestDeleteOtp = async () => {
    if (!user || !deleteModalCompany) return;

    setRequestingDeleteOtp(true);
    setDeleteError("");
    setDeleteSuccess("");

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/superadmin/company-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "request-otp",
          tenantId: deleteModalCompany.id,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to request OTP");
      }

      setDeleteOtpRequested(true);
      setDeleteSuccess(data.message || "OTP sent successfully.");
    } catch (err: any) {
      setDeleteError(err.message || "Failed to request OTP");
    } finally {
      setRequestingDeleteOtp(false);
    }
  };

  const confirmDeleteCompany = async () => {
    if (!user || !deleteModalCompany) return;

    setDeletingCompany(true);
    setDeleteError("");
    setDeleteSuccess("");

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/superadmin/company-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "confirm-delete",
          tenantId: deleteModalCompany.id,
          otp: deleteOtp.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete company");
      }

      setCompanies((prev) => prev.filter((item) => item.id !== deleteModalCompany.id));
      setSuccess(`Company "${deleteModalCompany.name}" deleted successfully.`);
      closeDeleteModal();
    } catch (err: any) {
      setDeleteError(err.message || "Failed to delete company");
    } finally {
      setDeletingCompany(false);
    }
  };

  return (
    <div className="companies-theme p-4 sm:p-8 bg-white min-h-screen">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Companies</h1>
          <p className="text-slate-600 mt-1">Manage companies and their admins</p>
        </div>
        <button
          onClick={() => {
            setShowForm(!showForm);
            setError("");
            setSuccess("");
          }}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-lg font-medium text-sm transition-colors ${
            showForm
              ? "bg-slate-200 text-slate-700 hover:bg-slate-300"
              : "bg-slate-900 text-white hover:bg-slate-700"
          }`}
        >
          {showForm ? (
            <>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
              Cancel
            </>
          ) : (
            <>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add Company
            </>
          )}
        </button>
      </div>

      {/* Success message */}
      {success && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-lg px-4 py-3 mb-6 text-sm flex items-center gap-2">
          <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
          {success}
        </div>
      )}

      {adminSuccess && (
        <div className="bg-blue-500/10 border border-blue-500/30 text-blue-300 rounded-lg px-4 py-3 mb-6 text-sm flex items-center gap-2">
          <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
          {adminSuccess}
        </div>
      )}

      {/* Create Company Form */}
      {showForm && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-8 mb-8">
          <h2 className="text-xl font-bold text-white mb-6">Create New Company</h2>

          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-lg px-4 py-3 mb-6 text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-8">
            {/* Company Details Section */}
            <div>
              <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4 flex items-center gap-2">
                <svg className="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                </svg>
                Company Details
              </h3>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Logo upload */}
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
                        <svg className="w-10 h-10 text-slate-600 group-hover:text-emerald-500/50 mb-2 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                        <p className="text-sm text-slate-500">Click to upload logo</p>
                        <p className="text-xs text-slate-600 mt-1">PNG, JPG up to 2MB</p>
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

                {/* Company name */}
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Company Name <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    required
                    className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                    placeholder="Acme Corporation"
                  />
                </div>

                {/* Industry */}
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

                {/* Address */}
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Company Email
                  </label>
                  <input
                    type="email"
                    value={companyEmail}
                    onChange={(e) => setCompanyEmail(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                    placeholder="support@company.com"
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
                    placeholder="123 Main Street, City, State"
                  />
                </div>

                {/* Phone */}
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                    placeholder="+1 (555) 000-0000"
                  />
                </div>

                {/* Website */}
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Website
                  </label>
                  <input
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                    placeholder="https://example.com"
                  />
                </div>
              </div>
            </div>

            {/* Divider */}
            <div className="border-t border-slate-800" />

            {/* Usage Limits */}
            <div>
              <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4 flex items-center gap-2">
                <svg className="w-4 h-4 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 1.567-3 3.5S10.343 15 12 15s3-1.567 3-3.5S13.657 8 12 8zm0 0V4m0 11v5m7-7h-4m-6 0H5" />
                </svg>
                Usage Limits
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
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
                  <p className="text-xs text-slate-500 mt-1">Total admin users allowed.</p>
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
                  <p className="text-xs text-slate-500 mt-1">Total users allowed.</p>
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
                  <p className="text-xs text-slate-500 mt-1">Based on total audio hours.</p>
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
                  <p className="text-xs text-slate-500 mt-1">Open draft sessions allowed at a time.</p>
                </div>
              </div>
            </div>

            {/* Billing Plan */}
            <div>
              <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4 flex items-center gap-2">
                <svg className="w-4 h-4 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 1.343-3 3s1.343 3 3 3 3 1.343 3 3-1.343 3-3 3m0-12V4m0 16v-2" />
                </svg>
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
                      setPlanType(e.target.value as "STARTER" | "PRO" | "ENTERPRISE")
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
                      setBillingCycle(e.target.value as "MONTHLY" | "YEARLY")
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
                Expiry is calculated automatically from plan type, billing cycle, and start date.
              </p>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4 flex items-center gap-2">
                <svg className="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Company Access Policy
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                These permissions define which pages and features are available for this company.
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

            {/* Submit */}
            <div className="flex flex-col sm:flex-row justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
                className="w-full sm:w-auto px-6 py-2.5 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-lg font-medium text-sm transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto px-6 py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-800 disabled:cursor-not-allowed text-white rounded-lg font-medium text-sm transition-colors flex items-center justify-center gap-2"
              >
                {submitting ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Creating...
                  </>
                ) : (
                  "Create Company"
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Companies List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-slate-900 border border-slate-800 rounded-xl p-6 animate-pulse">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 bg-slate-800 rounded-xl" />
                <div className="flex-1">
                  <div className="h-5 w-40 bg-slate-800 rounded mb-2" />
                  <div className="h-4 w-28 bg-slate-800 rounded" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : companies.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-16 text-center">
          <svg className="w-16 h-16 text-slate-700 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
          </svg>
          <h3 className="text-xl font-semibold text-white mb-2">No companies yet</h3>
          <p className="text-slate-400 mb-6">Create your first company to get started.</p>
          <button
            onClick={() => setShowForm(true)}
            className="bg-emerald-500 hover:bg-emerald-600 text-white px-6 py-2.5 rounded-lg font-medium text-sm transition-colors inline-flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add Company
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {companies.map((company) => (
            <div
              key={company.id}
              className="bg-slate-900 border border-slate-800 rounded-xl p-6 hover:border-slate-700 transition-colors"
            >
              {(() => {
                const lifetimeTranscriptions =
                  typeof company.usageLifetime?.totalTranscriptionCount === "number"
                    ? company.usageLifetime.totalTranscriptionCount
                    : typeof company.usageLifetime?.transcriptionCount === "number"
                    ? company.usageLifetime.transcriptionCount
                    : company._count.transcriptions;

                return (
              <div className="flex items-start gap-5">
                {/* Logo */}
                <div className="w-14 h-14 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center flex-shrink-0 overflow-hidden">
                  {company.logo ? (
                    <img
                      src={company.logo}
                      alt={company.name}
                      className="w-full h-full object-cover rounded-xl"
                    />
                  ) : (
                    <span className="text-2xl font-bold text-slate-500">
                      {company.name[0].toUpperCase()}
                    </span>
                  )}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-semibold text-white">{company.name}</h3>
                      <div className="flex flex-wrap items-center gap-3 mt-1">
                        {company.industry && (
                          <span className="text-xs bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-full border border-emerald-200">
                            {company.industry}
                          </span>
                        )}
                        <span
                          className={`text-xs px-2.5 py-1 rounded-full border ${
                            company.active
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : "bg-red-50 text-red-700 border-red-200"
                          }`}
                        >
                          {company.active ? "Active" : "Inactive"}
                        </span>
                        {company.website && (
                          <a
                            href={company.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-700 hover:text-blue-800 inline-flex items-center gap-1"
                          >
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                            </svg>
                            Website
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Stats */}
                    <div className="flex items-center gap-6 flex-shrink-0">
                      <div className="text-center">
                        <p className="text-lg font-bold text-white">{company._count.users}</p>
                        <p className="text-xs text-slate-500">Users</p>
                      </div>
                      <div className="text-center">
                        <p className="text-lg font-bold text-white">{lifetimeTranscriptions}</p>
                        <p className="text-xs text-slate-500">Lifetime Transcripts</p>
                      </div>
                    </div>
                  </div>

                  {/* Details row */}
                  <div className="flex flex-wrap items-center gap-4 mt-3 text-xs text-slate-500">
                    {company.address && (
                      <span className="inline-flex items-center gap-1">
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                        {company.address}
                      </span>
                    )}
                    {company.phone && (
                      <span className="inline-flex items-center gap-1">
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                        </svg>
                        {company.phone}
                      </span>
                    )}
                    {company.companyEmail && (
                      <span className="inline-flex items-center gap-1">
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 4.26a2 2 0 002.22 0L21 8m-18 8h18a2 2 0 002-2V8a2 2 0 00-2-2H3a2 2 0 00-2 2v6a2 2 0 002 2z" />
                        </svg>
                        {company.companyEmail}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      {new Date(company.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const nextId = adminCompanyId === company.id ? null : company.id;
                        setAdminCompanyId(nextId);
                        resetAdminForm();
                        setAdminError("");
                        setAdminSuccess("");
                      }}
                      className="px-4 py-2 text-sm rounded-lg border border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
                    >
                      {adminCompanyId === company.id ? "Close Admin Form" : "Create Admin"}
                    </button>
                    <Link
                      href={`/superadmin/companies/${company.id}`}
                      className="px-4 py-2 text-sm rounded-lg bg-slate-900 text-white hover:bg-slate-700 transition-colors"
                    >
                      Manage
                    </Link>
                    {isRootController && (
                      <button
                        type="button"
                        onClick={() => openDeleteModal(company)}
                        className="px-4 py-2 text-sm rounded-lg bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 transition-colors"
                      >
                        Delete Company
                      </button>
                    )}
                  </div>

                  {adminCompanyId === company.id && (
                    <div className="mt-4 bg-slate-950 border border-slate-800 rounded-xl p-4">
                      <h4 className="text-sm font-semibold text-white mb-3">Create Admin</h4>

                      {adminError && (
                        <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-lg px-3 py-2 mb-4 text-xs">
                          {adminError}
                        </div>
                      )}

                      <form onSubmit={handleCreateAdmin} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-2">
                            Admin Name
                          </label>
                          <input
                            type="text"
                            value={adminName}
                            onChange={(e) => setAdminName(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition text-sm"
                            placeholder="John Doe"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-2">
                            Admin Email <span className="text-red-400">*</span>
                          </label>
                          <input
                            type="email"
                            value={adminEmail}
                            onChange={(e) => setAdminEmail(e.target.value)}
                            required
                            className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition text-sm"
                            placeholder="admin@company.com"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-2">
                            Admin Password <span className="text-red-400">*</span>
                          </label>
                          <div className="relative">
                            <input
                              type={showAdminPassword ? "text" : "password"}
                              value={adminPassword}
                              onChange={(e) => setAdminPassword(e.target.value)}
                              required
                              minLength={8}
                              className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition text-sm pr-16"
                              placeholder="Min 8 chars"
                            />
                            <button
                              type="button"
                              onClick={() => setShowAdminPassword(!showAdminPassword)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-300 text-xs"
                            >
                              {showAdminPassword ? "Hide" : "Show"}
                            </button>
                          </div>
                        </div>

                        <div className="md:col-span-3 flex flex-col sm:flex-row justify-end gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setAdminCompanyId(null);
                              resetAdminForm();
                              setAdminError("");
                            }}
                            className="w-full sm:w-auto px-4 py-2 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-lg text-sm transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={adminSubmitting}
                            className="w-full sm:w-auto px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-800 disabled:cursor-not-allowed text-white rounded-lg text-sm transition-colors"
                          >
                            {adminSubmitting ? "Creating..." : "Create Admin"}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              </div>
                );
              })()}
            </div>
          ))}
        </div>
      )}

      {deleteModalCompany && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">Delete Company</h3>
              <button onClick={closeDeleteModal} className="text-slate-400 hover:text-slate-200">
                ✕
              </button>
            </div>

            <p className="text-sm text-slate-300">
              You are deleting <span className="text-white font-semibold">{deleteModalCompany.name}</span> and all related database data.
            </p>
            <p className="text-xs text-amber-300 mt-2">
              This action is irreversible. OTP will be sent to the configured root-controller email.
            </p>

            {deleteError && (
              <div className="mt-4 bg-red-500/10 border border-red-500/30 text-red-300 rounded-lg px-3 py-2 text-sm">
                {deleteError}
              </div>
            )}
            {deleteSuccess && (
              <div className="mt-4 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 rounded-lg px-3 py-2 text-sm">
                {deleteSuccess}
              </div>
            )}

            <div className="mt-5 space-y-3">
              <button
                type="button"
                onClick={requestDeleteOtp}
                disabled={requestingDeleteOtp || deletingCompany}
                className="w-full px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:bg-slate-700 text-sm font-semibold"
              >
                {requestingDeleteOtp ? "Sending OTP..." : "Send OTP"}
              </button>

              <input
                value={deleteOtp}
                onChange={(e) => setDeleteOtp(e.target.value)}
                placeholder="Enter 6-digit OTP"
                maxLength={6}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm"
              />

              <div className="flex flex-col sm:flex-row justify-end gap-3">
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  className="w-full sm:w-auto px-4 py-2 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-lg text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteCompany}
                  disabled={!deleteOtpRequested || deleteOtp.trim().length !== 6 || deletingCompany}
                  className="w-full sm:w-auto px-4 py-2 bg-red-600 hover:bg-red-500 disabled:bg-slate-700 text-white rounded-lg text-sm font-semibold"
                >
                  {deletingCompany ? "Deleting..." : "Verify OTP & Delete"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        .companies-theme .bg-slate-900 {
          background-color: #ffffff !important;
        }

        .companies-theme .bg-slate-950 {
          background-color: #f8fafc !important;
        }

        .companies-theme .bg-slate-800,
        .companies-theme .bg-slate-800\/70 {
          background-color: #f8fafc !important;
        }

        .companies-theme .border-slate-800,
        .companies-theme .border-slate-700 {
          border-color: #e2e8f0 !important;
        }

        .companies-theme .text-white {
          color: #0f172a !important;
        }

        .companies-theme .text-slate-300,
        .companies-theme .text-slate-400 {
          color: #475569 !important;
        }

        .companies-theme .text-slate-500,
        .companies-theme .text-slate-600 {
          color: #64748b !important;
        }

        .companies-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .companies-theme .text-emerald-300,
        .companies-theme .text-emerald-400 {
          color: #047857 !important;
        }

        .companies-theme .text-blue-300,
        .companies-theme .text-blue-400 {
          color: #1d4ed8 !important;
        }

        .companies-theme .text-red-300,
        .companies-theme .text-red-400 {
          color: #b91c1c !important;
        }

        .companies-theme .text-violet-300 {
          color: #5b21b6 !important;
        }

        .companies-theme .text-amber-300 {
          color: #92400e !important;
        }

        .companies-theme .bg-emerald-500\/10 {
          background-color: #ecfdf5 !important;
        }

        .companies-theme .bg-blue-500\/10 {
          background-color: #eff6ff !important;
        }

        .companies-theme .bg-red-500\/10 {
          background-color: #fef2f2 !important;
        }

        .companies-theme .hover\:bg-slate-700:hover,
        .companies-theme .hover\:bg-slate-800:hover {
          background-color: #e2e8f0 !important;
        }

        .companies-theme .hover\:text-slate-300:hover,
        .companies-theme .hover\:text-slate-200:hover {
          color: #0f172a !important;
        }

        .companies-theme input,
        .companies-theme select,
        .companies-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .companies-theme input::placeholder,
        .companies-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .companies-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .companies-theme input:-webkit-autofill,
        .companies-theme input:-webkit-autofill:hover,
        .companies-theme input:-webkit-autofill:focus,
        .companies-theme textarea:-webkit-autofill,
        .companies-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }

        .companies-theme button.bg-white,
        .companies-theme button.bg-slate-50,
        .companies-theme button.bg-slate-100 {
          border: 1px solid #0f172a !important;
        }
      `}</style>
    </div>
  );
}
