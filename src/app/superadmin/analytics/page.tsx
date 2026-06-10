"use client";

import { useAuth } from "@/lib/auth-context";
import { useEffect, useMemo, useState } from "react";

type AnalyticsSummary = {
  totalCompanies: number;
  activeCompanies: number;
  expiredCompanies: number;
  totalUsers: number;
  totalAdmins: number;
  totalTranscriptionsLifetime: number;
  totalTranscriptionHoursLifetime: number;
  totalOpenAiTokens: number;
  totalOpenAiPromptTokens: number;
  totalOpenAiCompletionTokens: number;
  totalOpenAiCalls: number;
  totalTranscriptionExpenseInr: number;
  totalOpenAiCostInr: number;
  totalExpenseInr: number;
  totalRevenueInr: number;
};

type TrendRow = {
  date: string;
  transcriptions: number;
  transcriptionHours: number;
  openaiTokens: number;
  openaiPromptTokens: number;
  openaiCompletionTokens: number;
  openaiCalls: number;
  openaiCostInr: number;
  totalExpenseInr: number;
  revenueInr: number;
  newUsers: number;
  newAdmins: number;
};

type AnalyticsResponse = {
  range: {
    days: number;
    from: string;
    to: string;
    mode: "preset" | "custom";
  };
  costModel: {
    transcriptionHourRateInr: number;
    openAiPromptRateInrPer1k: number;
    openAiCompletionRateInrPer1k: number;
  };
  summary: AnalyticsSummary;
  series: TrendRow[];
};

const ranges: Array<{ label: string; value: string }> = [
  { label: "7D", value: "7" },
  { label: "30D", value: "30" },
  { label: "90D", value: "90" },
  { label: "12M", value: "365" },
  { label: "ALL", value: "all" },
];

const formatInt = (value: number) => new Intl.NumberFormat("en-IN").format(Math.round(value));
const formatInr = (value: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    value
  );
const formatDateLabel = (value: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));

function InteractiveLineChart({
  data,
  color,
  title,
  valueKey,
  valueFormatter,
}: {
  data: TrendRow[];
  color: string;
  title: string;
  valueKey: keyof TrendRow;
  valueFormatter: (value: number) => string;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const values = data.map((d) => Number(d[valueKey]) || 0);
  const max = Math.max(1, ...values);

  if (values.length === 0) {
    return <div className="h-40 rounded-lg bg-slate-50 border border-slate-200" />;
  }

  const points = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * 100;
      const y = 100 - (v / max) * 100;
      return `${x},${y}`;
    })
    .join(" ");

  const handleMouseMove = (clientX: number, rect: DOMRect) => {
    const relative = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
    const index = Math.round(relative * Math.max(0, data.length - 1));
    setActiveIndex(index);
  };

  const active = activeIndex !== null ? data[activeIndex] : null;
  const activeValue = active ? Number(active[valueKey]) || 0 : 0;
  const activeX = activeIndex !== null ? (activeIndex / Math.max(1, data.length - 1)) * 100 : 0;
  const activeY = activeIndex !== null ? 100 - (activeValue / max) * 100 : 0;

  return (
    <div
      className="relative"
      onMouseLeave={() => setActiveIndex(null)}
      onMouseMove={(e) => handleMouseMove(e.clientX, e.currentTarget.getBoundingClientRect())}
    >
      <svg viewBox="0 0 100 100" className="w-full h-40" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`${title}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          points={points}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          fill={`url(#${title}-fill)`}
          stroke="none"
          points={`${points} 100,100 0,100`}
        />
        {active && (
          <>
            <line x1={activeX} y1="0" x2={activeX} y2="100" stroke="#94a3b8" strokeDasharray="2 2" />
            <circle cx={activeX} cy={activeY} r="2.4" fill={color} stroke="#ffffff" strokeWidth="1.2" />
          </>
        )}
      </svg>

      {active && (
        <div className="absolute top-2 left-2 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-xs shadow-sm">
          <p className="text-slate-500">{formatDateLabel(active.date)}</p>
          <p className="font-semibold text-slate-900">{valueFormatter(activeValue)}</p>
        </div>
      )}
    </div>
  );
}

function StackedBarChart({ data }: { data: TrendRow[] }) {
  const max = Math.max(
    1,
    ...data.map((d) => d.newUsers + d.newAdmins)
  );

  return (
    <div className="w-full h-44 flex items-end gap-1.5">
      {data.map((d) => {
        const total = d.newUsers + d.newAdmins;
        const h = (total / max) * 100;
        const userPct = total > 0 ? (d.newUsers / total) * 100 : 0;
        const adminPct = total > 0 ? (d.newAdmins / total) * 100 : 0;

        return (
          <div key={d.date} className="flex-1 min-w-[3px] h-full flex items-end">
            <div className="w-full rounded-t-md overflow-hidden bg-slate-200" style={{ height: `${h}%` }}>
              <div className="w-full bg-sky-500" style={{ height: `${userPct}%` }} />
              <div className="w-full bg-indigo-500" style={{ height: `${adminPct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function SuperadminAnalyticsPage() {
  const { user, profile } = useAuth();
  const [range, setRange] = useState("30");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [appliedFrom, setAppliedFrom] = useState("");
  const [appliedTo, setAppliedTo] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<AnalyticsResponse | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!user || !profile) return;
      if (profile.role !== "SUPERADMIN") return;

      setLoading(true);
      setError("");

      try {
        const token = await user.getIdToken();
        const params = new URLSearchParams();
        if (appliedFrom && appliedTo) {
          params.set("from", appliedFrom);
          params.set("to", appliedTo);
        } else {
          params.set("days", range);
        }

        const res = await fetch(`/api/superadmin/analytics?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });

        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(typeof body.error === "string" ? body.error : "Failed to load analytics");
        }

        setData(body as AnalyticsResponse);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to load analytics");
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [user, profile, range, appliedFrom, appliedTo]);

  const latest = useMemo(() => data?.series || [], [data]);
  const tableRows = useMemo(() => [...latest].reverse(), [latest]);
  const totalPages = Math.max(1, Math.ceil(tableRows.length / pageSize));
  const pageRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return tableRows.slice(start, start + pageSize);
  }, [tableRows, page]);

  useEffect(() => {
    setPage(1);
  }, [latest.length, appliedFrom, appliedTo, range]);

  const applyDateSearch = () => {
    if (!fromDate && !toDate) {
      setAppliedFrom("");
      setAppliedTo("");
      return;
    }

    if (fromDate && !toDate) {
      setAppliedFrom(fromDate);
      setAppliedTo(fromDate);
      return;
    }

    if (!fromDate && toDate) {
      setAppliedFrom(toDate);
      setAppliedTo(toDate);
      return;
    }

    if (fromDate <= toDate) {
      setAppliedFrom(fromDate);
      setAppliedTo(toDate);
      return;
    }

    setAppliedFrom(toDate);
    setAppliedTo(fromDate);
  };

  const clearDateSearch = () => {
    setFromDate("");
    setToDate("");
    setAppliedFrom("");
    setAppliedTo("");
  };

  if (profile && profile.role !== "SUPERADMIN") {
    return (
      <div className="p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 text-red-700 px-4 py-3 text-sm">
          Unauthorized.
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 bg-white min-h-screen">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Founder Usage Analytics</h1>
          <p className="text-slate-600 mt-1">Overall lifetime usage + range trends across all companies.</p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
          {ranges.map((r) => (
            <button
              key={r.value}
              onClick={() => {
                setRange(r.value);
                setAppliedFrom("");
                setAppliedTo("");
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
                range === r.value
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="w-full md:w-52">
            <label className="text-xs font-medium text-slate-600">From date</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700"
            />
          </div>
          <div className="w-full md:w-52">
            <label className="text-xs font-medium text-slate-600">To date</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700"
            />
          </div>
          <button
            onClick={applyDateSearch}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Search Date(s)
          </button>
          <button
            onClick={clearDateSearch}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
          >
            Clear
          </button>
        </div>
        {data && (
          <p className="mt-3 text-xs text-slate-500">
            Window: {formatDateLabel(data.range.from)} to {formatDateLabel(data.range.to)} ({formatInt(data.range.days)} days)
          </p>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 text-red-700 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {loading || !data ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-28 rounded-2xl border border-slate-200 bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Lifetime Transcriptions</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{formatInt(data.summary.totalTranscriptionsLifetime)}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Lifetime Hours</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{data.summary.totalTranscriptionHoursLifetime.toFixed(1)}h</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">OpenAI Tokens (All)</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{formatInt(data.summary.totalOpenAiTokens)}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Total Expense</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{formatInr(data.summary.totalExpenseInr)}</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Companies</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {formatInt(data.summary.totalCompanies)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Active {formatInt(data.summary.activeCompanies)} · Expired {formatInt(data.summary.expiredCompanies)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Users / Admins</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {formatInt(data.summary.totalUsers)} / {formatInt(data.summary.totalAdmins)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">OpenAI Calls</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{formatInt(data.summary.totalOpenAiCalls)}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Token Split</p>
              <p className="mt-2 text-sm text-slate-700">
                Prompt {formatInt(data.summary.totalOpenAiPromptTokens)} · Completion {formatInt(data.summary.totalOpenAiCompletionTokens)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Speech Expense (Rs40/hour)</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{formatInr(data.summary.totalTranscriptionExpenseInr)}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">OpenAI Estimated Cost</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{formatInr(data.summary.totalOpenAiCostInr)}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Revenue (Tracked)</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{formatInr(data.summary.totalRevenueInr)}</p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-semibold text-slate-900">Transcriptions Trend</p>
              <p className="text-xs text-slate-500 mb-2">Count per day</p>
              <InteractiveLineChart
                title="transcriptions"
                data={latest}
                valueKey="transcriptions"
                color="#0f172a"
                valueFormatter={(value) => formatInt(value)}
              />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-semibold text-slate-900">Revenue Trend</p>
              <p className="text-xs text-slate-500 mb-2">INR per day</p>
              <InteractiveLineChart
                title="revenue"
                data={latest}
                valueKey="revenueInr"
                color="#0284c7"
                valueFormatter={(value) => formatInr(value)}
              />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-semibold text-slate-900">Total Expense Trend</p>
              <p className="text-xs text-slate-500 mb-2">Speech + OpenAI cost per day</p>
              <InteractiveLineChart
                title="expense"
                data={latest}
                valueKey="totalExpenseInr"
                color="#dc2626"
                valueFormatter={(value) => formatInr(value)}
              />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-semibold text-slate-900">User/Admin Growth</p>
              <p className="text-xs text-slate-500 mb-2">Stacked daily signups</p>
              <StackedBarChart data={latest} />
              <div className="mt-2 flex items-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 bg-sky-500 rounded-full" /> Users</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 bg-indigo-500 rounded-full" /> Admins</span>
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 overflow-auto">
            <p className="text-sm font-semibold text-slate-900 mb-3">Recent Daily Metrics Snapshot</p>
            <table className="w-full text-xs min-w-[760px]">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Transcriptions</th>
                  <th className="py-2 pr-3">Hours</th>
                  <th className="py-2 pr-3">Tokens</th>
                  <th className="py-2 pr-3">Calls</th>
                  <th className="py-2 pr-3">OpenAI Cost</th>
                  <th className="py-2 pr-3">Total Expense</th>
                  <th className="py-2 pr-3">Revenue</th>
                  <th className="py-2 pr-3">New Users</th>
                  <th className="py-2">New Admins</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={row.date} className="border-b border-slate-100 text-slate-700">
                    <td className="py-2 pr-3">{row.date}</td>
                    <td className="py-2 pr-3">{formatInt(row.transcriptions)}</td>
                    <td className="py-2 pr-3">{row.transcriptionHours.toFixed(2)}</td>
                    <td className="py-2 pr-3">{formatInt(row.openaiTokens)}</td>
                    <td className="py-2 pr-3">{formatInt(row.openaiCalls)}</td>
                    <td className="py-2 pr-3">{formatInr(row.openaiCostInr)}</td>
                    <td className="py-2 pr-3">{formatInr(row.totalExpenseInr)}</td>
                    <td className="py-2 pr-3">{formatInr(row.revenueInr)}</td>
                    <td className="py-2 pr-3">{formatInt(row.newUsers)}</td>
                    <td className="py-2">{formatInt(row.newAdmins)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
              <p>
                Page {formatInt(page)} of {formatInt(totalPages)}
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Cost model: Speech {formatInr(data.costModel.transcriptionHourRateInr)}/hour, OpenAI prompt {formatInr(
                data.costModel.openAiPromptRateInrPer1k
              )}/1K tokens, completion {formatInr(data.costModel.openAiCompletionRateInrPer1k)}/1K tokens.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
