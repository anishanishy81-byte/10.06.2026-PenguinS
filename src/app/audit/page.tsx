"use client";

import { useAuth } from "@/lib/auth-context";
import { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import Navbar from "@/components/Navbar";
import { hasPageAccess } from "@/lib/permissions";
import { FileCheck2, RefreshCw, LayoutDashboard, Search, Filter, ChevronDown, ChevronUp } from "lucide-react";

interface AuditLog {
  id: string;
  action: string;
  actor: {
    id: string;
    email: string | null;
    name: string | null;
    role: "SUPERADMIN" | "ADMIN" | "USER";
  };
  tenantId: string | null;
  target: {
    type: string;
    id?: string | null;
    label?: string | null;
  } | null;
  metadata: Record<string, any> | null;
  createdAt: string;
}

const ACTION_LABELS: Record<string, { label: string; color: string; icon: string }> = {
  "transcription.created": { label: "Transcription Created", color: "text-emerald-700", icon: "📝" },
  "transcription.updated": { label: "Transcription Updated", color: "text-blue-700", icon: "✏️" },
  "transcription.deleted": { label: "Transcription Deleted", color: "text-red-700", icon: "🗑️" },
  "recording.created": { label: "Recording Created", color: "text-purple-700", icon: "🎙️" },
  "recording.transcribed": { label: "Recording Transcribed", color: "text-cyan-700", icon: "📄" },
  "user.create": { label: "User Created", color: "text-amber-700", icon: "👤" },
  "user.update": { label: "User Updated", color: "text-amber-700", icon: "👤" },
  "user.delete": { label: "User Deleted", color: "text-red-700", icon: "👤" },
  "user.created": { label: "User Created", color: "text-amber-700", icon: "👤" },
  "user.updated": { label: "User Updated", color: "text-amber-700", icon: "👤" },
  "user.deleted": { label: "User Deleted", color: "text-red-700", icon: "👤" },
  "tenant.created": { label: "Tenant Created", color: "text-indigo-700", icon: "🏢" },
  "tenant.updated": { label: "Tenant Updated", color: "text-indigo-700", icon: "🏢" },
  "login": { label: "Login", color: "text-slate-700", icon: "🔑" },
};

const getActionMeta = (action: string) =>
  ACTION_LABELS[action] || { label: action, color: "text-emerald-700", icon: "📋" };

const AUDIT_PAGE_SIZE = 20;

export default function AuditLogPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [error, setError] = useState("");
  const [filterAction, setFilterAction] = useState("");
  const [filterActor, setFilterActor] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    if (profile && !hasPageAccess(profile.role, profile.permissions, "audit")) {
      router.replace("/dashboard");
    }
  }, [user, profile, loading, router]);

  useEffect(() => {
    if (user && profile) {
      fetchLogs();
    }
  }, [user, profile]);

  const fetchLogs = async () => {
    try {
      setLoadingLogs(true);
      setError("");
      const token = await user?.getIdToken();
      const response = await fetch("/api/audit?limit=200", {
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setLogs(data.logs || []);
      } else if (response.status === 401) {
        router.replace("/login");
      } else {
        const data = await response.json().catch(() => ({}));
        setError(data.error || "Failed to load audit logs");
      }
    } catch (err) {
      console.error("Failed to fetch audit logs:", err);
      setError("Failed to load audit logs");
    } finally {
      setLoadingLogs(false);
    }
  };

  const uniqueActions = useMemo(() => {
    const actions = new Set(logs.map((l) => l.action));
    return Array.from(actions).sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (filterAction && log.action !== filterAction) return false;
      if (filterActor) {
        const q = filterActor.toLowerCase();
        const name = (log.actor.name || "").toLowerCase();
        const email = (log.actor.email || "").toLowerCase();
        if (!name.includes(q) && !email.includes(q)) return false;
      }
      return true;
    });
  }, [logs, filterAction, filterActor]);

  const totalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredLogs.length / AUDIT_PAGE_SIZE));
  }, [filteredLogs.length]);

  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * AUDIT_PAGE_SIZE;
    return filteredLogs.slice(start, start + AUDIT_PAGE_SIZE);
  }, [filteredLogs, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterAction, filterActor]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  if (loading || !profile) {
    return (
      <div className="min-h-screen marketing-dashboard-theme flex items-center justify-center">
        <div className="animate-pulse text-emerald-700 text-xl font-medium">Loading audit logs...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen marketing-dashboard-theme text-slate-900">
      <Navbar />

      <div className="mx-auto w-full max-w-7xl px-4 pb-10 pt-24 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 flex items-center gap-2">
              <FileCheck2 className="h-8 w-8 text-emerald-600" />
              Audit Log
            </h1>
            <p className="text-slate-600 mt-1">
              Track all activity — recordings, transcriptions, edits, and user management.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              onClick={fetchLogs}
              disabled={loadingLogs}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 disabled:text-slate-500 text-white px-4 py-2 text-sm font-medium transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              {loadingLogs ? "Refreshing…" : "Refresh"}
            </button>
            <button
              onClick={() => router.push("/dashboard")}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-4 py-2 text-sm font-medium transition-colors"
            >
              <LayoutDashboard className="h-4 w-4" />
              Dashboard
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid sm:grid-cols-2 gap-3 mb-6 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          <div>
            <label className="mb-1 inline-flex items-center gap-1.5 text-xs text-slate-600">
              <Filter className="h-3.5 w-3.5" />
              Filter by Action
            </label>
            <select
              value={filterAction}
              onChange={(e) => setFilterAction(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100"
            >
              <option value="">All Actions</option>
              {uniqueActions.map((a) => (
                <option key={a} value={a}>
                  {getActionMeta(a).label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 inline-flex items-center gap-1.5 text-xs text-slate-600">
              <Search className="h-3.5 w-3.5" />
              Search by Actor
            </label>
            <input
              type="text"
              value={filterActor}
              onChange={(e) => setFilterActor(e.target.value)}
              placeholder="Name or email…"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100"
            />
          </div>
        </div>

        {error && (
          <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">
            {error}
          </div>
        )}

        {loadingLogs ? (
          <div className="flex items-center justify-center rounded-3xl border border-slate-200/80 bg-white p-8 shadow-sm">
            <div className="animate-pulse text-emerald-700">Loading audit logs...</div>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="rounded-3xl border border-slate-200/80 bg-white p-12 text-center shadow-sm">
            <p className="text-slate-600">
              {logs.length === 0 ? "No audit activity found." : "No logs matching your filters."}
            </p>
          </div>
        ) : (
          <>
            <p className="text-xs text-slate-600 mb-3">
              Showing {(currentPage - 1) * AUDIT_PAGE_SIZE + 1}-{(currentPage - 1) * AUDIT_PAGE_SIZE + paginatedLogs.length} of {filteredLogs.length} filtered entries ({logs.length} total)
            </p>
            <div className="space-y-2">
              {paginatedLogs.map((log) => {
                const meta = getActionMeta(log.action);
                const isExpanded = expandedId === log.id;
                return (
                  <div
                    key={log.id}
                    className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm hover:border-slate-300 transition-colors"
                  >
                    <button
                      className="w-full text-left p-4 focus:outline-none"
                      onClick={() => setExpandedId(isExpanded ? null : log.id)}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                        <span className="text-lg">{meta.icon}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`font-semibold text-sm ${meta.color}`}>{meta.label}</span>
                            <span className="text-xs text-slate-400">•</span>
                            <span className="text-xs text-slate-600 truncate">
                              {log.actor.name || log.actor.email || "Unknown"}
                            </span>
                            <span className="text-xs bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                              {log.actor.role}
                            </span>
                          </div>
                          {log.target && (
                            <p className="text-xs text-slate-500 mt-1 truncate">
                              {log.target.type}{log.target.label ? `: ${log.target.label}` : ""}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="text-xs text-slate-500 whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleString()}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 text-slate-500" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-500" />
                          )}
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-4 border-t border-slate-200 pt-3 space-y-2">
                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div>
                            <span className="text-slate-500">Actor ID: </span>
                            <span className="text-slate-700 font-mono">{log.actor.id.slice(0, 12)}…</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Actor Email: </span>
                            <span className="text-slate-700">{log.actor.email || "—"}</span>
                          </div>
                          {log.target?.id && (
                            <div>
                              <span className="text-slate-500">Target ID: </span>
                              <span className="text-slate-700 font-mono">{log.target.id.slice(0, 12)}…</span>
                            </div>
                          )}
                          {log.tenantId && (
                            <div>
                              <span className="text-slate-500">Tenant: </span>
                              <span className="text-slate-700 font-mono">{log.tenantId.slice(0, 12)}…</span>
                            </div>
                          )}
                        </div>

                        {log.metadata && Object.keys(log.metadata).length > 0 && (
                          <div className="mt-2">
                            <span className="text-xs text-slate-500 block mb-1">Metadata</span>
                            {log.metadata.updatedFields && (
                              <p className="text-xs text-slate-700">
                                Updated fields: {log.metadata.updatedFields.join(", ")}
                              </p>
                            )}
                            {log.metadata.previous && (
                              <details className="mt-1">
                                <summary className="text-xs text-slate-600 cursor-pointer hover:text-slate-800">
                                  Previous values
                                </summary>
                                <pre className="mt-1 text-xs text-slate-600 bg-slate-100 p-2 rounded overflow-x-auto max-h-32">
                                  {JSON.stringify(log.metadata.previous, null, 2)}
                                </pre>
                              </details>
                            )}
                            {log.metadata.fileName && !log.metadata.previous && (
                              <p className="text-xs text-slate-700">
                                File: {log.metadata.fileName}
                              </p>
                            )}
                            {log.metadata.duration != null && (
                              <p className="text-xs text-slate-700">
                                Duration: {Math.round(log.metadata.duration)}s
                              </p>
                            )}
                            {log.metadata.cached && (
                              <p className="text-xs text-amber-300">Duplicate — reused existing transcription</p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {filteredLogs.length > AUDIT_PAGE_SIZE && (
              <div className="mt-4 flex items-center justify-between gap-3">
                <p className="text-xs text-slate-600">Page {currentPage} of {totalPages}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage <= 1}
                    className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed bg-white hover:bg-slate-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage >= totalPages}
                    className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed bg-white hover:bg-slate-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
