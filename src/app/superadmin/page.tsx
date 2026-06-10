"use client";

import { useAuth } from "@/lib/auth-context";
import { useEffect, useState } from "react";

interface Stats {
  totalCompanies: number;
  totalUsers: number;
  totalTranscriptions: number;
}

export default function SuperadminDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  const formatInt = (value: number | string) =>
    typeof value === "number" ? new Intl.NumberFormat("en-IN").format(value) : value;

  useEffect(() => {
    const fetchStats = async () => {
      if (!user) return;
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/tenants", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          const tenants = data.tenants || [];
          setStats({
            totalCompanies: tenants.length,
            totalUsers: tenants.reduce(
              (sum: number, t: any) => sum + (t._count?.users || 0),
              0
            ),
            totalTranscriptions: tenants.reduce(
              (sum: number, t: any) => sum + (t._count?.transcriptions || 0),
              0
            ),
          });
        }
      } catch (err) {
        console.error("Failed to fetch stats:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchStats();
  }, [user]);

  const statCards = [
    {
      label: "Companies",
      value: stats?.totalCompanies ?? "—",
      icon: (
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
        </svg>
      ),
      color: "slate",
    },
    {
      label: "Total Users",
      value: stats?.totalUsers ?? "—",
      icon: (
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197m13.5-9a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
        </svg>
      ),
      color: "sky",
    },
    {
      label: "Lifetime Transcriptions",
      value: stats?.totalTranscriptions ?? "—",
      icon: (
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
      color: "indigo",
    },
  ];

  const colorMap: Record<string, string> = {
    slate: "bg-slate-900 text-white border-slate-900",
    sky: "bg-sky-100 text-sky-700 border-sky-200",
    indigo: "bg-indigo-100 text-indigo-700 border-indigo-200",
  };

  return (
    <div className="p-4 sm:p-8 bg-white min-h-screen">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">Dashboard</h1>
        <p className="text-slate-600 mt-1">Overview of your platform</p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-slate-50 border border-slate-200 rounded-2xl p-6 animate-pulse"
            >
              <div className="h-10 w-10 bg-slate-200 rounded-lg mb-4" />
              <div className="h-8 w-16 bg-slate-200 rounded mb-2" />
              <div className="h-4 w-24 bg-slate-200 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {statCards.map((card) => (
            <div
              key={card.label}
              className="bg-white border border-slate-200 rounded-2xl p-6 hover:border-slate-300 transition-colors shadow-sm"
            >
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center mb-4 border ${colorMap[card.color]}`}
              >
                {card.icon}
              </div>
              <p className="text-3xl font-bold text-slate-900">{formatInt(card.value)}</p>
              <p className="text-slate-500 text-sm mt-1">{card.label}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
