"use client";

import { useAuth } from "@/lib/auth-context";
import { useEffect, useMemo, useState } from "react";

type SuperadminItem = {
  id: string;
  email: string | null;
  name: string | null;
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  isRootController: boolean;
};

export default function SuperadminsPage() {
  const { user } = useAuth();

  const [superadmins, setSuperadmins] = useState<SuperadminItem[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [rootControllerEmail, setRootControllerEmail] = useState("");
  const [canCreate, setCanCreate] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const sorted = useMemo(
    () => [...superadmins].sort((a, b) => Number(b.isRootController) - Number(a.isRootController)),
    [superadmins]
  );

  const fetchSuperadmins = async () => {
    if (!user) return;

    setLoadingData(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/superadmin/superadmins", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch superadmins");
      }

      setSuperadmins(Array.isArray(data.superadmins) ? data.superadmins : []);
      setCanCreate(data.canCreate === true);
      if (typeof data.rootControllerEmail === "string" && data.rootControllerEmail) {
        setRootControllerEmail(data.rootControllerEmail);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to fetch superadmins");
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    void fetchSuperadmins();
  }, [user]);

  const createSuperadmin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;

    setError("");
    setSuccess("");

    if (!name.trim() || !email.trim() || !password.trim()) {
      setError("Name, email and password are required.");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Password and confirm password do not match.");
      return;
    }

    setSending(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/superadmin/superadmins", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to create superadmin");
      }

      setName("");
      setEmail("");
      setPassword("");
      setConfirmPassword("");
      setSuccess("Superadmin created successfully.");
      await fetchSuperadmins();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create superadmin");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="superadmins-theme p-4 sm:p-8 bg-white min-h-screen">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-slate-900">Superadmins</h1>
        <p className="text-slate-600 mt-1">
          Manage superadmin accounts with root-controller access control.
        </p>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-900/40 border border-red-500/40 text-red-300 text-sm">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-900/40 border border-emerald-500/40 text-emerald-300 text-sm">
          {success}
        </div>
      )}

      <section className="mb-6 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Controller Policy</h2>
          <button
            onClick={() => void fetchSuperadmins()}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 text-sm text-white"
          >
            Refresh
          </button>
        </div>
        <p className="text-sm text-slate-300">
          Root controller superadmin: <span className="text-emerald-300">{rootControllerEmail}</span>
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Only the root controller can create new superadmin accounts.
        </p>
      </section>

      {canCreate ? (
        <section className="mb-6 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          <h2 className="text-lg font-semibold text-white mb-4">Create Superadmin</h2>
          <form onSubmit={createSuperadmin} className="grid gap-3 sm:grid-cols-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
            />
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              placeholder="Email"
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
            />
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              minLength={8}
              placeholder="Password (min 8 characters)"
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
            />
            <input
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              type="password"
              minLength={8}
              placeholder="Confirm password"
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
            />
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={sending}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:bg-slate-400 text-sm font-semibold text-white"
              >
                {sending ? "Creating..." : "Create Superadmin"}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section className="mb-6 rounded-2xl border border-amber-500/30 bg-amber-900/10 p-4 sm:p-6">
          <h2 className="text-lg font-semibold text-amber-200">Restricted Action</h2>
          <p className="text-sm text-amber-100/80 mt-1">
            You can view superadmins, but only the root controller can create new superadmin accounts.
          </p>
        </section>
      )}

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
        <h2 className="text-lg font-semibold text-white mb-4">Existing Superadmins</h2>
        {loadingData ? (
          <p className="text-sm text-emerald-400">Loading superadmins...</p>
        ) : sorted.length === 0 ? (
          <p className="text-sm text-slate-400">No superadmins found.</p>
        ) : (
          <div className="space-y-2">
            {sorted.map((item) => (
              <div key={item.id} className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-white">{item.name || item.email || item.id}</p>
                    <p className="text-xs text-slate-400">{item.email || "No email"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.isRootController && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-300">
                        Root Controller
                      </span>
                    )}
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-full border ${
                        item.active
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-slate-600 bg-slate-700/40 text-slate-300"
                      }`}
                    >
                      {item.active ? "Active" : "Inactive"}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Created: {item.createdAt ? new Date(item.createdAt).toLocaleString() : "—"}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <style jsx global>{`
        .superadmins-theme .bg-slate-900,
        .superadmins-theme .bg-slate-800,
        .superadmins-theme .bg-slate-800\/50,
        .superadmins-theme .bg-slate-700\/40 {
          background-color: #ffffff !important;
        }

        .superadmins-theme .border-slate-800,
        .superadmins-theme .border-slate-700,
        .superadmins-theme .border-slate-600 {
          border-color: #e2e8f0 !important;
        }

        .superadmins-theme .text-white,
        .superadmins-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .superadmins-theme .text-slate-200,
        .superadmins-theme .text-slate-300,
        .superadmins-theme .text-slate-400 {
          color: #475569 !important;
        }

        .superadmins-theme .text-slate-500 {
          color: #64748b !important;
        }

        .superadmins-theme .text-emerald-300 {
          color: #047857 !important;
        }

        .superadmins-theme .text-amber-200,
        .superadmins-theme .text-amber-100\/80 {
          color: #92400e !important;
        }

        .superadmins-theme .bg-red-900\/40 {
          background-color: #fef2f2 !important;
        }

        .superadmins-theme .bg-emerald-900\/40,
        .superadmins-theme .bg-emerald-500\/10 {
          background-color: #ecfdf5 !important;
        }

        .superadmins-theme .bg-amber-900\/10 {
          background-color: #fffbeb !important;
        }

        .superadmins-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .superadmins-theme .border-emerald-500\/40 {
          border-color: #a7f3d0 !important;
        }

        .superadmins-theme .border-amber-500\/30 {
          border-color: #fde68a !important;
        }

        .superadmins-theme input,
        .superadmins-theme select,
        .superadmins-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .superadmins-theme input::placeholder,
        .superadmins-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .superadmins-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .superadmins-theme input:-webkit-autofill,
        .superadmins-theme input:-webkit-autofill:hover,
        .superadmins-theme input:-webkit-autofill:focus,
        .superadmins-theme textarea:-webkit-autofill,
        .superadmins-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }

        .superadmins-theme button.bg-white,
        .superadmins-theme button.bg-slate-50,
        .superadmins-theme button.bg-slate-100 {
          border: 1px solid #0f172a !important;
        }
      `}</style>
    </div>
  );
}
