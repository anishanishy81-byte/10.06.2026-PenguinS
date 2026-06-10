"use client";

import Navbar from "@/components/Navbar";
import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type BroadcastUpdate = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  createdBy: {
    uid: string;
    name: string | null;
    email: string | null;
  };
};

export default function UpdatesPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [updates, setUpdates] = useState<BroadcastUpdate[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState("");

  const fetchUpdates = useCallback(async () => {
    if (!user) return;

    setLoadingData(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/updates?limit=100", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to load updates");
      }

      setUpdates(Array.isArray(data.updates) ? data.updates : []);

      if (data.hasUnread === true) {
        await fetch("/api/updates", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load updates");
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    if (loading) return;

    if (!user || !profile) {
      router.replace("/login");
      return;
    }

    if (profile.role === "SUPERADMIN") {
      router.replace("/superadmin/updates");
      return;
    }

    void fetchUpdates();
  }, [fetchUpdates, loading, profile, router, user]);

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
      <main className="max-w-6xl mx-auto p-4 sm:p-8 space-y-5">
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Updates</h1>
          <p className="text-slate-400 mt-1 text-sm">
            Broadcast announcements from superadmin appear here for all admins and users.
          </p>
        </section>

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-900/40 p-3 text-sm text-red-200">
            {error}
          </div>
        )}

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
          {loadingData ? (
            <p className="text-slate-400 text-sm">Loading updates...</p>
          ) : updates.length === 0 ? (
            <p className="text-slate-400 text-sm">No updates yet.</p>
          ) : (
            <div className="space-y-3">
              {updates.map((item) => (
                <article key={item.id} className="rounded-xl border border-slate-700 bg-slate-800/60 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-white font-semibold text-base sm:text-lg">{item.title}</h2>
                    <span className="text-xs text-slate-400 whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-slate-200 text-sm mt-2 whitespace-pre-wrap">{item.message}</p>
                  <p className="text-xs text-slate-500 mt-3">
                    By {item.createdBy.name || item.createdBy.email || "Superadmin"}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
