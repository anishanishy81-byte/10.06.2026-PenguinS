"use client";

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

export default function SuperadminUpdatesPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [updates, setUpdates] = useState<BroadcastUpdate[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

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

    if (profile.role !== "SUPERADMIN") {
      router.replace("/dashboard");
      return;
    }

    void fetchUpdates();
  }, [fetchUpdates, loading, profile, router, user]);

  const sendUpdate = async () => {
    if (!user) return;

    setSending(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/updates", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ title, message }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to send update");
      }

      setSuccess("Broadcast sent to all admins and users.");
      setTitle("");
      setMessage("");
      await fetchUpdates();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send update");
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

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h1 className="text-2xl font-bold text-slate-900">Broadcast Updates</h1>
        <p className="text-slate-600 text-sm mt-1">
          Send platform-wide updates to all admins and users.
        </p>
      </section>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {success}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Create New Broadcast</h2>

        <label className="block text-sm text-slate-700">
          <span className="font-medium">Title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={180}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Update title"
          />
        </label>

        <label className="block text-sm text-slate-700">
          <span className="font-medium">Message</span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={8000}
            className="mt-1 w-full min-h-[130px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Write the update message for all users/admins"
          />
        </label>

        <button
          type="button"
          onClick={sendUpdate}
          disabled={sending}
          className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-60"
        >
          {sending ? "Sending..." : "Broadcast Update"}
        </button>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900 mb-3">Recent Broadcasts</h2>

        {loadingData ? (
          <p className="text-slate-500 text-sm">Loading updates...</p>
        ) : updates.length === 0 ? (
          <p className="text-slate-500 text-sm">No broadcasts yet.</p>
        ) : (
          <div className="space-y-3">
            {updates.map((item) => (
              <article key={item.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-slate-900 font-semibold">{item.title}</h3>
                  <span className="text-xs text-slate-500 whitespace-nowrap">
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm text-slate-700 mt-2 whitespace-pre-wrap">{item.message}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
