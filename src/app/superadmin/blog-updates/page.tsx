"use client";

import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type BroadcastResponse = {
  ok?: boolean;
  message?: string;
  sentCount?: number;
  batchCount?: number;
  error?: string;
};

export default function SuperadminBlogUpdatesPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [title, setTitle] = useState(
    "New blog update from PenguinScribe"
  );
  const [excerpt, setExcerpt] = useState(
    "We just published a new PenguinScribe blog update. Read the latest product improvements, workflow insights, and implementation guidance."
  );
  const [blogUrl, setBlogUrl] = useState("https://penguinscribe.com/blog");
  const [ctaLabel, setCtaLabel] = useState("Read the latest update");

  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [stats, setStats] = useState<{ sentCount: number; batchCount: number } | null>(null);

  useEffect(() => {
    if (loading) return;

    if (!user || !profile) {
      router.replace("/login");
      return;
    }

    if (profile.role !== "SUPERADMIN") {
      router.replace("/dashboard");
    }
  }, [loading, profile, router, user]);

  const sendBroadcast = async () => {
    if (!user) return;

    setError("");
    setSuccess("");
    setStats(null);

    const cleanTitle = title.trim();
    const cleanExcerpt = excerpt.trim();
    const cleanBlogUrl = blogUrl.trim();
    const cleanCtaLabel = ctaLabel.trim();

    if (!cleanTitle || !cleanExcerpt || !cleanBlogUrl || !cleanCtaLabel) {
      setError("Title, excerpt, blog URL, and CTA label are required.");
      return;
    }

    setSending(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/marketing/blog-broadcast", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: cleanTitle,
          excerpt: cleanExcerpt,
          blogUrl: cleanBlogUrl,
          ctaLabel: cleanCtaLabel,
        }),
      });

      const data: BroadcastResponse = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to send blog broadcast.");
      }

      setSuccess(data.message || "Blog broadcast sent successfully.");
      setStats({
        sentCount: typeof data.sentCount === "number" ? data.sentCount : 0,
        batchCount: typeof data.batchCount === "number" ? data.batchCount : 0,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send broadcast.");
    } finally {
      setSending(false);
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
    <div className="blog-updates-theme p-4 sm:p-8 space-y-6 bg-white min-h-screen text-slate-900">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
        <h1 className="text-2xl sm:text-3xl font-bold">Blog Updates</h1>
        <p className="mt-1 text-sm text-slate-600">
          Broadcast your latest blog updates to all newsletter subscribers.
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
          {stats && (
            <span className="block mt-1 text-emerald-100">
              Sent to {stats.sentCount} subscribers in {stats.batchCount} batch(es).
            </span>
          )}
        </div>
      )}

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="sm:col-span-2 block text-sm">
            <span className="text-slate-300">Email Subject / Title</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="New blog update from PenguinScribe"
            />
          </label>

          <label className="sm:col-span-2 block text-sm">
            <span className="text-slate-300">Excerpt</span>
            <textarea
              className="mt-1 min-h-[120px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              placeholder="Write a concise summary of the new blog update..."
            />
          </label>

          <label className="block text-sm">
            <span className="text-slate-300">Blog URL</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              value={blogUrl}
              onChange={(e) => setBlogUrl(e.target.value)}
              placeholder="https://penguinscribe.com/blog#post-6"
            />
          </label>

          <label className="block text-sm">
            <span className="text-slate-300">CTA Label</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              placeholder="Read the latest update"
            />
          </label>
        </div>

        <div className="rounded-lg border border-amber-500/30 bg-amber-900/20 p-3 text-sm text-amber-100">
          This will email all subscribed blog recipients. Use clear titles and concise excerpts.
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={sendBroadcast}
            disabled={sending}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:bg-slate-400 disabled:cursor-not-allowed text-white text-sm font-semibold"
          >
            {sending ? "Sending broadcast..." : "Send Blog Broadcast"}
          </button>

          <button
            type="button"
            onClick={() => {
              setError("");
              setSuccess("");
              setStats(null);
            }}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
          >
            Clear Status
          </button>
        </div>
      </section>

      <style jsx global>{`
        .blog-updates-theme .bg-slate-900,
        .blog-updates-theme .bg-slate-950,
        .blog-updates-theme .bg-slate-800 {
          background-color: #ffffff !important;
        }

        .blog-updates-theme .border-slate-800,
        .blog-updates-theme .border-slate-700 {
          border-color: #e2e8f0 !important;
        }

        .blog-updates-theme .text-white {
          color: #0f172a !important;
        }

        .blog-updates-theme .text-slate-200,
        .blog-updates-theme .text-slate-300,
        .blog-updates-theme .text-slate-400 {
          color: #475569 !important;
        }

        .blog-updates-theme .text-slate-500 {
          color: #64748b !important;
        }

        .blog-updates-theme .text-emerald-200,
        .blog-updates-theme .text-emerald-100 {
          color: #047857 !important;
        }

        .blog-updates-theme .text-red-200 {
          color: #b91c1c !important;
        }

        .blog-updates-theme .text-amber-100 {
          color: #92400e !important;
        }

        .blog-updates-theme .bg-red-900\/40 {
          background-color: #fef2f2 !important;
        }

        .blog-updates-theme .bg-emerald-900\/40 {
          background-color: #ecfdf5 !important;
        }

        .blog-updates-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .blog-updates-theme .border-emerald-500\/40 {
          border-color: #a7f3d0 !important;
        }

        .blog-updates-theme .bg-amber-900\/20 {
          background-color: #fffbeb !important;
        }

        .blog-updates-theme .border-amber-500\/30 {
          border-color: #fde68a !important;
        }

        .blog-updates-theme input,
        .blog-updates-theme select,
        .blog-updates-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .blog-updates-theme input::placeholder,
        .blog-updates-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .blog-updates-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .blog-updates-theme input:-webkit-autofill,
        .blog-updates-theme input:-webkit-autofill:hover,
        .blog-updates-theme input:-webkit-autofill:focus,
        .blog-updates-theme textarea:-webkit-autofill,
        .blog-updates-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }

        .blog-updates-theme button.bg-white,
        .blog-updates-theme button.bg-slate-50,
        .blog-updates-theme button.bg-slate-100 {
          border: 1px solid #0f172a !important;
        }
      `}</style>
    </div>
  );
}
