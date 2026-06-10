"use client";

import Navbar from "@/components/Navbar";
import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Activity, BarChart3, Clock3, Cpu, RefreshCcw } from "lucide-react";

type UsageSeriesPoint = {
  date: string;
  batchSeconds: number;
  realtimeBillableSeconds: number;
  totalBillableSeconds: number;
  transcriptions: number;
  formattingTokens: number;
  formattingCalls: number;
};

type UsageLog = {
  id: string;
  type: "transcription" | "formatting";
  createdAt: string;
  fileName: string;
  userName: string;
  mode?: string;
  durationSeconds?: number;
  billableSeconds?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

type UsagePayload = {
  range: { scope: "range" | "lifetime"; days: number | null; from: string; to: string };
  summary: {
    totalTranscriptions: number;
    totalBillableSeconds: number;
    totalBatchSeconds: number;
    totalRealtimeBillableSeconds: number;
    totalRealtimeSeconds: number;
    totalFormattingTokens: number;
    totalFormattingCalls: number;
    cycleTranscriptions: number;
    cycleBillableSeconds: number;
    cycleMaxTranscriptionHours: number | null;
  };
  series: UsageSeriesPoint[];
  logs: UsageLog[];
};

const LOGS_PAGE_SIZE = 20;

const formatDuration = (seconds: number) => {
  const rounded = Math.max(0, Math.round(seconds));
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

const formatCompactDate = (isoDate: string) => {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

const AreaChart = ({ data }: { data: UsageSeriesPoint[] }) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const width = 900;
  const height = 220;
  const padX = 38;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const maxY = Math.max(1, ...data.map((d) => d.totalBillableSeconds));

  const points = data.map((item, idx) => {
    const x = padX + (idx / Math.max(1, data.length - 1)) * innerW;
    const y = padY + innerH - (item.totalBillableSeconds / maxY) * innerH;
    return { x, y, item, idx };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(" ");
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${(padY + innerH).toFixed(2)} L ${points[0].x.toFixed(2)} ${(padY + innerH).toFixed(2)} Z`
      : "";

  const hoveredPoint = hoveredIndex !== null ? points[hoveredIndex] : null;
  const tooltipW = 190;
  const tooltipH = 84;
  let tooltipX = 0;
  let tooltipY = 0;
  let tooltipBelowPoint = false;
  if (hoveredPoint) {
    tooltipX = Math.min(width - tooltipW - 8, Math.max(8, hoveredPoint.x - tooltipW / 2));
    tooltipY = hoveredPoint.y - tooltipH - 12;
    if (tooltipY < 8) {
      tooltipY = hoveredPoint.y + 12;
      tooltipBelowPoint = true;
    }
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-56"
      onMouseLeave={() => setHoveredIndex(null)}
    >
      <defs>
        <linearGradient id="usageAreaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {[0, 1, 2, 3, 4].map((tick) => {
        const y = padY + (tick / 4) * innerH;
        return (
          <line
            key={tick}
            x1={padX}
            y1={y}
            x2={padX + innerW}
            y2={y}
            stroke="#e2e8f0"
            strokeDasharray="4 4"
          />
        );
      })}

      {areaPath && <path d={areaPath} fill="url(#usageAreaFill)" />}
      {linePath && <path d={linePath} fill="none" stroke="#0284c7" strokeWidth="3" />}

      {points.filter((_, idx) => idx % Math.max(1, Math.ceil(points.length / 8)) === 0).map((p) => (
        <circle key={p.idx} cx={p.x} cy={p.y} r="3" fill="#0369a1" />
      ))}

      {points.map((p) => (
        <g key={`hover-${p.idx}`}>
          <circle
            cx={p.x}
            cy={p.y}
            r={7}
            fill="transparent"
            onMouseEnter={() => setHoveredIndex(p.idx)}
          />
          {hoveredIndex === p.idx && <circle cx={p.x} cy={p.y} r="5" fill="#0ea5e9" stroke="#ffffff" strokeWidth="2" />}
        </g>
      ))}

      {hoveredPoint && (
        <g pointerEvents="none">
          <rect x={tooltipX} y={tooltipY} width={tooltipW} height={tooltipH} rx="10" fill="#0f172a" opacity="0.95" />
          <text x={tooltipX + 10} y={tooltipY + 18} className="fill-slate-100 text-[11px] font-semibold">
            {formatCompactDate(hoveredPoint.item.date)}
          </text>
          <text x={tooltipX + 10} y={tooltipY + 36} className="fill-slate-200 text-[10px]">
            Total: {formatDuration(hoveredPoint.item.totalBillableSeconds)}
          </text>
          <text x={tooltipX + 10} y={tooltipY + 50} className="fill-slate-300 text-[10px]">
            Batch: {formatDuration(hoveredPoint.item.batchSeconds)}
          </text>
          <text x={tooltipX + 10} y={tooltipY + 64} className="fill-slate-300 text-[10px]">
            Realtime: {formatDuration(hoveredPoint.item.realtimeBillableSeconds)}
          </text>
          <text x={tooltipX + 10} y={tooltipY + 78} className="fill-slate-300 text-[10px]">
            Transcriptions: {hoveredPoint.item.transcriptions}
          </text>
          <line
            x1={hoveredPoint.x}
            y1={tooltipBelowPoint ? tooltipY : tooltipY + tooltipH}
            x2={hoveredPoint.x}
            y2={hoveredPoint.y}
            stroke="#0f172a"
            strokeWidth="1.5"
            opacity="0.75"
          />
        </g>
      )}

      {data.filter((_, idx) => idx % Math.max(1, Math.ceil(data.length / 6)) === 0).map((item, idx) => {
        const x = padX + ((idx * Math.max(1, Math.ceil(data.length / 6))) / Math.max(1, data.length - 1)) * innerW;
        return (
          <text key={`${item.date}-${idx}`} x={x} y={height - 2} textAnchor="middle" className="fill-slate-500 text-[10px]">
            {formatCompactDate(item.date)}
          </text>
        );
      })}
    </svg>
  );
};

const StackedBarChart = ({ data }: { data: UsageSeriesPoint[] }) => {
  const maxY = Math.max(1, ...data.map((d) => d.totalBillableSeconds));
  const minVisiblePct = 2;

  const toVisibleHeight = (seconds: number) => {
    if (seconds <= 0) return 0;
    return Math.max(minVisiblePct, (seconds / maxY) * 100);
  };

  return (
    <div className="flex items-end gap-1.5 h-40 w-full">
      {data.map((item) => {
        const batchHeight = toVisibleHeight(item.batchSeconds);
        const realtimeHeight = toVisibleHeight(item.realtimeBillableSeconds);
        return (
          <div key={item.date} className="flex-1 min-w-0 flex flex-col justify-end">
            <div className="w-full rounded-t bg-emerald-500/85" style={{ height: `${batchHeight}%` }} />
            <div className="w-full bg-cyan-500/85" style={{ height: `${realtimeHeight}%` }} />
          </div>
        );
      })}
    </div>
  );
};

export default function UsagePage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [data, setData] = useState<UsagePayload | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState("");
  const [logsPage, setLogsPage] = useState(1);
  const [liveCycleSeconds, setLiveCycleSeconds] = useState<number | null>(null);
  const [liveCycleCount, setLiveCycleCount] = useState<number | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (profile.role !== "ADMIN" && profile.role !== "SUPERADMIN") {
      router.replace("/dashboard");
    }
  }, [loading, profile, router, user]);

  useEffect(() => {
    if (!profile?.tenantId) return;

    const tenantDocRef = doc(db, "tenants", profile.tenantId);
    const unsubscribe = onSnapshot(
      tenantDocRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          setLiveCycleSeconds(0);
          setLiveCycleCount(0);
          return;
        }

        const usage = snapshot.data()?.usage || {};
        const cycleSeconds =
          typeof usage.transcriptionSeconds === "number"
            ? usage.transcriptionSeconds
            : Math.round(
                (typeof usage.transcriptionHours === "number"
                  ? usage.transcriptionHours
                  : 0) * 3600
              );
        const cycleCount =
          typeof usage.transcriptionCount === "number" ? usage.transcriptionCount : 0;

        setLiveCycleSeconds(cycleSeconds);
        setLiveCycleCount(cycleCount);
      },
      () => {
        // Ignore realtime listener errors and keep API values as fallback.
      }
    );

    return () => unsubscribe();
  }, [profile?.tenantId]);

  const fetchUsage = async () => {
    if (!user) return;
    try {
      setLoadingData(true);
      setError("");
      const token = await user.getIdToken();
      const response = await fetch(`/api/usage?scope=lifetime`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load usage analytics");
      }
      setData(payload as UsagePayload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load usage analytics");
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    void fetchUsage();
  }, [user]);

  const totalHours = useMemo(() => {
    if (!data) return "0.00";
    return (data.summary.totalBillableSeconds / 3600).toFixed(2);
  }, [data]);

  const cycleSeconds = liveCycleSeconds ?? data?.summary.cycleBillableSeconds ?? 0;
  const cycleCount = liveCycleCount ?? data?.summary.cycleTranscriptions ?? 0;
  const cycleHoursValue = cycleSeconds / 3600;
  const cycleHours = cycleHoursValue.toFixed(2);
  const cycleLimitHours = data?.summary.cycleMaxTranscriptionHours ?? null;
  const remainingHours =
    typeof cycleLimitHours === "number"
      ? Math.max(0, cycleLimitHours - cycleHoursValue)
      : null;

  const totalLogPages = useMemo(() => {
    const totalLogs = data?.logs.length ?? 0;
    return Math.max(1, Math.ceil(totalLogs / LOGS_PAGE_SIZE));
  }, [data?.logs.length]);

  const paginatedLogs = useMemo(() => {
    if (!data) return [];
    const start = (logsPage - 1) * LOGS_PAGE_SIZE;
    return data.logs.slice(start, start + LOGS_PAGE_SIZE);
  }, [data, logsPage]);

  useEffect(() => {
    setLogsPage(1);
  }, [data?.range.scope]);

  useEffect(() => {
    setLogsPage((current) => Math.min(current, totalLogPages));
  }, [totalLogPages]);

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="animate-pulse text-slate-700 text-xl">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 marketing-dashboard-theme pt-24">
      <Navbar />
      <main className="max-w-7xl mx-auto p-4 sm:p-8 space-y-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold">Usage</h1>
              <p className="text-slate-600 mt-1 text-sm">Complete tenant lifetime usage analytics with detailed logs.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void fetchUsage()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold border border-slate-300 bg-white hover:bg-slate-50"
              >
                <RefreshCcw className="h-4 w-4" />
                Refresh
              </button>
            </div>
          </div>
        </section>

        {error && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</div>
        )}

        <section className="grid sm:grid-cols-2 xl:grid-cols-5 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide">Lifetime Billable Hours</p>
            <p className="text-2xl font-bold mt-2">{totalHours}h</p>
            <p className="text-xs text-slate-500 mt-1">Across all available history.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />Lifetime Transcriptions</p>
            <p className="text-2xl font-bold mt-2">{data?.summary.totalTranscriptions ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide inline-flex items-center gap-1"><Activity className="h-3.5 w-3.5" />Lifetime Realtime Usage</p>
            <p className="text-2xl font-bold mt-2">
              {formatDuration(data?.summary.totalRealtimeSeconds ?? 0)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Raw session duration before 1.5x billing.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide inline-flex items-center gap-1"><Cpu className="h-3.5 w-3.5" />Formatting Tokens</p>
            <p className="text-2xl font-bold mt-2">{(data?.summary.totalFormattingTokens ?? 0).toLocaleString()}</p>
            <p className="text-xs text-slate-500 mt-1">Lifetime formatting tokens.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide">Remaining Monthly Quota</p>
            <p className="text-2xl font-bold mt-2">
              {remainingHours === null ? "Unlimited" : `${remainingHours.toFixed(2)}h`}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {typeof cycleLimitHours === "number"
                ? `${cycleLimitHours.toFixed(2)}h - ${cycleHours}h used this cycle (${cycleCount} transcriptions)`
                : "No transcription cap configured."}
            </p>
          </div>
        </section>

        <section className="grid xl:grid-cols-12 gap-4">
          <article className="xl:col-span-8 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-lg font-semibold">Billable Usage Trend</h2>
            <p className="text-sm text-slate-500 mt-1">Daily lifetime billable seconds (across available history).</p>
            {loadingData || !data ? (
              <div className="h-56 flex items-center justify-center text-slate-500 text-sm">Loading chart...</div>
            ) : (
              <AreaChart data={data.series} />
            )}
          </article>

          <article className="xl:col-span-4 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-lg font-semibold inline-flex items-center gap-2"><BarChart3 className="h-4 w-4" />Batch vs Realtime</h2>
            <p className="text-sm text-slate-500 mt-1">Lifetime stacked by day (billable seconds).</p>
            {loadingData || !data ? (
              <div className="h-40 flex items-center justify-center text-slate-500 text-sm">Loading bars...</div>
            ) : (
              <>
                <div className="mt-4">
                  <StackedBarChart data={data.series} />
                </div>
                <div className="mt-3 flex items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-emerald-500" />Batch</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-cyan-500" />Realtime billable</span>
                </div>
              </>
            )}
          </article>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-lg font-semibold">Usage Logs</h2>
          <p className="text-sm text-slate-500 mt-1">Detailed events across transcription and formatting usage.</p>

          {loadingData || !data ? (
            <div className="py-8 text-center text-slate-500 text-sm">Loading logs...</div>
          ) : data.logs.length === 0 ? (
            <div className="py-8 text-center text-slate-500 text-sm">No usage logs found in this range.</div>
          ) : (
            <div className="overflow-x-auto mt-4">
              <p className="text-xs text-slate-500 mb-3">
                Showing {(logsPage - 1) * LOGS_PAGE_SIZE + 1}-{(logsPage - 1) * LOGS_PAGE_SIZE + paginatedLogs.length} of {data.logs.length} logs
              </p>
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-200">
                    <th className="py-2 pr-4">Time</th>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">File / Target</th>
                    <th className="py-2 pr-4">User</th>
                    <th className="py-2 pr-4">Mode</th>
                    <th className="py-2 pr-4">Usage</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedLogs.map((log) => (
                    <tr key={`${log.type}-${log.id}`} className="border-b border-slate-100 align-top">
                      <td className="py-2 pr-4 whitespace-nowrap text-slate-600">{new Date(log.createdAt).toLocaleString()}</td>
                      <td className="py-2 pr-4 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-xs font-semibold ${log.type === "transcription" ? "bg-cyan-100 text-cyan-700" : "bg-violet-100 text-violet-700"}`}>
                          {log.type}
                        </span>
                      </td>
                      <td className="py-2 pr-4 text-slate-800 max-w-[240px] truncate">{log.fileName}</td>
                      <td className="py-2 pr-4 text-slate-700">{log.userName}</td>
                      <td className="py-2 pr-4 text-slate-700">{log.mode || "-"}</td>
                      <td className="py-2 pr-4 text-slate-700 whitespace-nowrap">
                        {log.type === "transcription"
                          ? `Duration ${formatDuration(log.durationSeconds || 0)} | Billable ${formatDuration(log.billableSeconds || 0)}`
                          : `Tokens ${(log.totalTokens || 0).toLocaleString()} (P:${(log.promptTokens || 0).toLocaleString()} C:${(log.completionTokens || 0).toLocaleString()})`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {data.logs.length > LOGS_PAGE_SIZE && (
                <div className="mt-4 flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">Page {logsPage} of {totalLogPages}</p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                      disabled={logsPage <= 1}
                      className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed bg-white hover:bg-slate-50"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogsPage((p) => Math.min(totalLogPages, p + 1))}
                      disabled={logsPage >= totalLogPages}
                      className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed bg-white hover:bg-slate-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
