"use client";

import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { useEffect, useState, useRef, useCallback } from "react";

interface CompanyBranding {
  name: string | null;
  logo: string | null;
}

export default function LoginPage() {
  const { user, profile, loading, signIn, sessionKicked } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [branding, setBranding] = useState<CompanyBranding | null>(null);
  const [brandingLoading, setBrandingLoading] = useState(false);
  const lastFetchedEmail = useRef("");

  useEffect(() => {
    if (loading) return;
    if (user && profile) {
      if (profile.role === "SUPERADMIN") router.replace("/superadmin");
      else router.replace("/dashboard");
    }
  }, [user, profile, loading, router]);

  /* Fetch company branding when the user finishes typing their email */
  const fetchBranding = useCallback(async (emailValue: string) => {
    const trimmed = emailValue.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setBranding(null);
      lastFetchedEmail.current = "";
      return;
    }
    if (trimmed === lastFetchedEmail.current) return;
    lastFetchedEmail.current = trimmed;
    setBrandingLoading(true);
    try {
      const res = await fetch("/api/auth/branding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      if (res.ok) {
        const data = await res.json();
        setBranding(data.branding ?? null);
      }
    } catch {
      /* ignore – fall back to default branding */
    } finally {
      setBrandingLoading(false);
    }
  }, []);

  /* Debounce: auto-fetch 800ms after user stops typing in the email field */
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleEmailChange = (value: string) => {
    setEmail(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchBranding(value), 800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      await signIn(email, password);
    } catch (err: any) {
      if (err.code === "auth/user-not-found" || err.code === "auth/wrong-password" || err.code === "auth/invalid-credential") {
        setError("Invalid email or password.");
      } else if (err.code === "auth/too-many-requests") {
        setError("Too many failed attempts. Please try again later.");
      } else {
        setError(err.message || "Failed to sign in.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  /* Resolved display values */
  const displayName = branding?.name || "PenguinScribe";
  const displayLogo = branding?.logo || "/penguin-logo.png";
  const isCompanyBranded = !!branding?.name;

  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <div className="fixed top-3 left-3 right-3 z-20 rounded-full border border-white/60 bg-white/70 backdrop-blur-xl shadow-[0_12px_34px_rgba(18,18,18,0.12)]">
        <div className="mx-auto max-w-6xl h-16 px-5 flex items-center justify-between">
          <a href="/marketing/index.html" className="flex items-center gap-2 text-neutral-900 font-semibold">
            <img src="/penguin-logo.png" alt="PenguinScribe" className="h-8 w-8 object-contain" />
            <span>PenguinScribe</span>
          </a>
          <div className="flex items-center gap-2">
            <a href="/marketing/contact.html" className="px-4 py-2 text-sm rounded-full border border-neutral-300 text-neutral-700">Contact</a>
            <a href="/marketing/index.html" className="px-4 py-2 text-sm rounded-full bg-neutral-900 text-white">Home</a>
          </div>
        </div>
      </div>

      <div className="pt-24 pb-10 px-4 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-6xl grid lg:grid-cols-2 gap-6 lg:gap-8 items-stretch">
          <div className="rounded-3xl border border-neutral-200 bg-gradient-to-br from-white via-neutral-50 to-neutral-100 p-8 lg:p-10 flex flex-col justify-center">
            <div className="mb-6 flex justify-center lg:justify-start">
              <img
                src={displayLogo}
                alt={`${displayName} logo`}
                className={`object-contain transition-all duration-300 ${
                  isCompanyBranded ? "h-28 w-28 rounded-2xl shadow-sm" : "h-24 w-24"
                }`}
              />
            </div>
            <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-4 text-center lg:text-left">
              {isCompanyBranded ? displayName : "PenguinScribe"}
            </h1>
            <p className="text-neutral-700 text-lg leading-relaxed text-center lg:text-left">
              {isCompanyBranded
                ? `Sign in to your ${displayName} workspace`
                : "Enterprise-ready audio transcription platform with secure collaboration and governance-first workflows."}
            </p>
            {isCompanyBranded && (
              <p className="text-neutral-500 text-sm mt-4 text-center lg:text-left">
                Powered by PenguinScribe
              </p>
            )}
          </div>

          <div className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-[0_18px_40px_rgba(0,0,0,0.08)]">
            <h2 className="text-2xl font-bold text-neutral-900 mb-1">Welcome back</h2>
            <p className="text-neutral-600 mb-8">
              {isCompanyBranded ? `Sign in to ${displayName}` : "Sign in to your account"}
            </p>

            {loading && !user && (
              <div className="bg-neutral-100 border border-neutral-200 text-neutral-700 rounded-xl px-4 py-3 mb-6 text-sm">
                Preparing secure sign-in...
              </div>
            )}

            {sessionKicked && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 mb-6 text-sm flex items-start gap-2">
                <span className="text-lg leading-none mt-0.5">⚠️</span>
                <span>{sessionKicked}</span>
              </div>
            )}

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 mb-6 text-sm">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="relative">
                <label className="block text-sm font-medium text-neutral-700 mb-2">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  onBlur={() => fetchBranding(email)}
                  required
                  className="w-full px-4 py-3 bg-white border border-neutral-300 rounded-xl text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/20 focus:border-neutral-700 transition"
                  placeholder="you@company.com"
                />
                {brandingLoading && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <svg className="animate-spin h-4 w-4 text-neutral-600" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-neutral-700 mb-2">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="w-full px-4 py-3 bg-white border border-neutral-300 rounded-xl text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/20 focus:border-neutral-700 transition pr-12"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-700 text-sm"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-neutral-900 hover:bg-neutral-800 disabled:bg-neutral-500 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-xl transition-colors text-base"
              >
                {submitting ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Signing in...
                  </span>
                ) : (
                  "Sign In"
                )}
              </button>
            </form>

            <p className="text-neutral-500 text-center mt-6 text-sm">
              {isCompanyBranded
                ? <>{displayName} &middot; Powered by PenguinScribe &copy; {new Date().getFullYear()}</>
                : <>PenguinScribe &copy; {new Date().getFullYear()}</>}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
