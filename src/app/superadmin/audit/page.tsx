"use client";

import { useAuth } from "@/lib/auth-context";
import { useEffect, useMemo, useState } from "react";

type AuditItem = {
  id: string;
  action: string;
  actor: {
    id: string;
    email: string | null;
    name: string | null;
    role: "SUPERADMIN" | "ADMIN" | "USER";
  } | null;
  tenantId: string | null;
  target: {
    type: string;
    id?: string | null;
    label?: string | null;
  } | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

const formatMetadataValue = (value: unknown): string => {
  if (value === null || value === undefined) return "-";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const compact = value
      .slice(0, 4)
      .map((item) => formatMetadataValue(item))
      .join(", ");
    return value.length > 4 ? `${compact} +${value.length - 4} more` : compact;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 3);
    if (entries.length === 0) return "{}";
    const compact = entries
      .map(([k, v]) => `${k}: ${formatMetadataValue(v)}`)
      .join(" | ");
    return Object.keys(value as Record<string, unknown>).length > 3 ? `${compact} ...` : compact;
  }
  return String(value);
};

export default function SuperadminAuditPage() {
  const { user } = useAuth();

  const [logs, setLogs] = useState<AuditItem[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState<"all" | "24h" | "7d" | "30d">("all");
  const [page, setPage] = useState(1);

  const pageSize = 12;

  const fetchLogs = async () => {
    if (!user) return;

    setLoadingLogs(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/superadmin/audit?limit=200", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch superadmin audit logs");
      }

      setLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to fetch superadmin audit logs");
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    void fetchLogs();
  }, [user]);

  const actionOptions = useMemo(() => {
    const grouped = new Set<string>();
    for (const log of logs) {
      const head = (log.action || "").split(".")[0]?.trim();
      if (head) grouped.add(head);
    }
    return ["all", ...Array.from(grouped).sort((a, b) => a.localeCompare(b))];
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const term = search.trim().toLowerCase();
    const now = Date.now();

    return logs.filter((log) => {
      if (actionFilter !== "all") {
        const head = (log.action || "").split(".")[0]?.trim().toLowerCase();
        if (head !== actionFilter.toLowerCase()) return false;
      }

      if (dateFilter !== "all") {
        const createdAtMs = new Date(log.createdAt).getTime();
        const ageMs = now - createdAtMs;
        const maxAgeMs =
          dateFilter === "24h"
            ? 24 * 60 * 60 * 1000
            : dateFilter === "7d"
            ? 7 * 24 * 60 * 60 * 1000
            : 30 * 24 * 60 * 60 * 1000;

        if (!Number.isFinite(createdAtMs) || ageMs > maxAgeMs) return false;
      }

      if (!term) return true;

      const haystack = [
        log.action,
        log.actor?.name,
        log.actor?.email,
        log.actor?.role,
        log.target?.type,
        log.target?.label,
        log.target?.id,
        log.tenantId,
        ...(log.metadata
          ? Object.entries(log.metadata).flatMap(([key, value]) => [key, formatMetadataValue(value)])
          : []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(term);
    });
  }, [logs, search, actionFilter, dateFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const paginatedLogs = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, page]);

  useEffect(() => {
    setPage(1);
  }, [search, actionFilter, dateFilter]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  return (
    <div className="audit-theme p-4 sm:p-8 bg-white min-h-screen">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Superadmin Audit Logs</h1>
          <p className="text-slate-600 mt-1">
            Security trace of superadmin actions across the platform.
          </p>
        </div>
        <button
          onClick={() => void fetchLogs()}
          className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 text-sm text-white"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-900/40 border border-red-500/40 text-red-300 text-sm">
          {error}
        </div>
      )}

      <section className="mb-4 rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="grid gap-3 md:grid-cols-4">
          <label className="block text-sm md:col-span-2">
            <span className="text-slate-500">Search</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, actor, target, metadata..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>

          <label className="block text-sm">
            <span className="text-slate-500">Action Group</span>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {actionOptions.map((option) => (
                <option key={option} value={option}>
                  {option === "all" ? "All actions" : option}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            <span className="text-slate-500">Date Range</span>
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as "all" | "24h" | "7d" | "30d")}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">All time</option>
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>
          </label>
        </div>

        <p className="mt-3 text-xs text-slate-500">
          Showing {paginatedLogs.length} of {filteredLogs.length} matching logs (total {logs.length}).
        </p>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
        {loadingLogs ? (
          <p className="text-sm text-emerald-400">Loading audit logs...</p>
        ) : filteredLogs.length === 0 ? (
          <p className="text-sm text-slate-400">No superadmin audit logs found.</p>
        ) : (
          <div className="space-y-2">
            {paginatedLogs.map((log) => (
              <div key={log.id} className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs px-2 py-0.5 rounded-full border border-violet-500/40 bg-violet-500/10 text-violet-300">
                      {log.action}
                    </span>
                    {log.target?.type && (
                      <span className="text-xs px-2 py-0.5 rounded-full border border-slate-300 bg-slate-100 text-slate-700">
                        Target: {log.target.type}
                      </span>
                    )}
                    {log.target?.label && (
                      <span className="text-xs px-2 py-0.5 rounded-full border border-slate-300 bg-slate-100 text-slate-700">
                        {log.target.label}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">{new Date(log.createdAt).toLocaleString()}</p>
                </div>
                <p className="text-sm text-slate-300 mt-2">
                  {log.actor?.name || log.actor?.email || "Unknown actor"}
                  {log.actor?.email ? ` (${log.actor.email})` : ""}
                </p>
                {log.metadata && (
                  <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] font-semibold text-slate-500 mb-2 uppercase tracking-wide">
                      Details
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(log.metadata).map(([key, value]) => (
                        <button
                          key={`${log.id}-${key}`}
                          type="button"
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
                          title={`${key}: ${formatMetadataValue(value)}`}
                        >
                          <span className="font-semibold">{key}</span>
                          <span className="mx-1 text-slate-400">:</span>
                          <span>{formatMetadataValue(value)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}

            <div className="pt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                Page {page} of {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-700 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-700 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      <style jsx global>{`
        .audit-theme .bg-slate-900,
        .audit-theme .bg-slate-900\/70,
        .audit-theme .bg-slate-800,
        .audit-theme .bg-slate-800\/50,
        .audit-theme .bg-slate-700\/40 {
          background-color: #ffffff !important;
        }

        .audit-theme .border-slate-800,
        .audit-theme .border-slate-700,
        .audit-theme .border-slate-600 {
          border-color: #e2e8f0 !important;
        }

        .audit-theme .text-white {
          color: #0f172a !important;
        }

        .audit-theme .text-slate-200,
        .audit-theme .text-slate-300,
        .audit-theme .text-slate-400 {
          color: #475569 !important;
        }

        .audit-theme .text-slate-500 {
          color: #64748b !important;
        }

        .audit-theme .text-red-300 {
          color: #b91c1c !important;
        }

        .audit-theme .bg-red-900\/40 {
          background-color: #fef2f2 !important;
        }

        .audit-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .audit-theme .text-emerald-400 {
          color: #047857 !important;
        }

        .audit-theme .text-violet-300 {
          color: #5b21b6 !important;
        }

        .audit-theme .bg-violet-500\/10 {
          background-color: #f5f3ff !important;
        }

        .audit-theme .border-violet-500\/40 {
          border-color: #c4b5fd !important;
        }
      `}</style>
    </div>
  );
}
