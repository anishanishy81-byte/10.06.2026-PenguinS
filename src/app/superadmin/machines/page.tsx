"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import {
  GROSSING_ENDPOINT_GROUPS,
  GROSSING_ENDPOINT_OPTIONS,
} from "@/lib/grossing-machine";

type TabKey =
  | "machines"
  | "users"
  | "usage"
  | "audit"
  | "tenantAdmin";

interface TenantItem {
  id: string;
  name: string;
}

interface MachineItem {
  id: string;
  machineName: string | null;
  machineCode: string | null;
  tenantId: string | null;
  tenantName: string | null;
  activationStatus: "PENDING" | "ACTIVE" | "DEACTIVATED";
  lastSeenAt: string | null;
  createdAt: string | null;
  usersCount: number;
  allowedEndpoints: string[];
  desktopAccess?: {
    sessions: boolean;
  };
  monthlyTokenLimit: number | null;
  monthlyUsage?: {
    tokens: number;
    openAiCalls: number;
    audioMinutes: number;
    transcriptions: number;
  };
}

interface AuditRow {
  id: string;
  action: string;
  target?: {
    type?: string;
    id?: string;
    label?: string;
  } | null;
  createdAt: string;
}

const tabs: { key: TabKey; label: string }[] = [
  { key: "machines", label: "Machines" },
  { key: "users", label: "Grossing Users" },
  { key: "usage", label: "Usage & Limits" },
  { key: "audit", label: "Audit Trail" },
  { key: "tenantAdmin", label: "Tenant Admin View" },
];

const statusBadgeClass = (status: string) => {
  if (status === "ACTIVE") {
    return "bg-emerald-50 border border-emerald-200 text-emerald-700";
  }
  if (status === "DEACTIVATED") {
    return "bg-red-50 border border-red-200 text-red-700";
  }
  return "bg-amber-50 border border-amber-200 text-amber-700";
};

export default function SuperadminMachinesPage() {
  const { user } = useAuth();

  const getErrorMessage = (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback;

  const [activeTab, setActiveTab] = useState<TabKey>("machines");
  const [machines, setMachines] = useState<MachineItem[]>([]);
  const [tenants, setTenants] = useState<TenantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [latestMachineCode, setLatestMachineCode] = useState("");
  const [latestLicenseKey, setLatestLicenseKey] = useState("");

  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);

  const [machineName, setMachineName] = useState("");
  const [machineCodePreview, setMachineCodePreview] = useState("");
  const [allowedEndpoints, setAllowedEndpoints] = useState<string[]>([
    ...GROSSING_ENDPOINT_GROUPS.sessions,
    ...GROSSING_ENDPOINT_GROUPS.recordings,
    ...GROSSING_ENDPOINT_GROUPS.recordingSessions,
    ...GROSSING_ENDPOINT_GROUPS.support,
    ...GROSSING_ENDPOINT_GROUPS.notifications,
  ]);
  const [openAiEnabled, setOpenAiEnabled] = useState(true);
  const [desktopAccessSessions, setDesktopAccessSessions] = useState(true);
  const [openAiApiKey, setOpenAiApiKey] = useState("");
  const [porcupineAccessKey, setPorcupineAccessKey] = useState("");
  const [porcupineWakeKeywordPath, setPorcupineWakeKeywordPath] = useState("");
  const [porcupineCommandKeywordStartRecordingPath, setPorcupineCommandKeywordStartRecordingPath] = useState("");
  const [porcupineCommandKeywordStopRecordingPath, setPorcupineCommandKeywordStopRecordingPath] = useState("");
  const [porcupineCommandKeywordSaveDraftPath, setPorcupineCommandKeywordSaveDraftPath] = useState("");
  const [porcupineCommandKeywordFinishPath, setPorcupineCommandKeywordFinishPath] = useState("");
  const [monthlyTokenLimit, setMonthlyTokenLimit] = useState("");

  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const selectedTenantName =
    tenants.find((tenant) => tenant.id === selectedTenantId)?.name || "";

  const machineTotals = useMemo(() => {
    return machines.reduce(
      (acc, item) => {
        acc.tokens += item.monthlyUsage?.tokens || 0;
        acc.calls += item.monthlyUsage?.openAiCalls || 0;
        acc.audioMinutes += item.monthlyUsage?.audioMinutes || 0;
        acc.transcriptions += item.monthlyUsage?.transcriptions || 0;
        return acc;
      },
      { tokens: 0, calls: 0, audioMinutes: 0, transcriptions: 0 }
    );
  }, [machines]);

  const fetchTenants = useCallback(async () => {
    if (!user) return;
    const token = await user.getIdToken();
    const response = await fetch("/api/tenants", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Failed to fetch companies");
    }

    const rawTenants: unknown[] = Array.isArray(data.tenants) ? data.tenants : [];
    const nextTenants = rawTenants
      .map((tenant) => {
        if (!tenant || typeof tenant !== "object") {
          return null;
        }

        const candidate = tenant as { id?: unknown; name?: unknown };
        if (typeof candidate.id !== "string" || !candidate.id) {
          return null;
        }

        return {
          id: candidate.id,
          name:
            typeof candidate.name === "string" && candidate.name.trim()
              ? candidate.name
              : candidate.id,
        };
      })
      .filter((tenant: TenantItem | null): tenant is TenantItem => tenant !== null);

    setTenants(nextTenants);
    if (!selectedTenantId && nextTenants.length > 0) {
      setSelectedTenantId(nextTenants[0].id);
    }
  }, [selectedTenantId, user]);

  const fetchMachines = useCallback(async (tenantId?: string) => {
    if (!user) return;
    const token = await user.getIdToken();
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    const response = await fetch(`/api/superadmin/machines${query}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Failed to fetch machines");
    }
    setMachines(Array.isArray(data.machines) ? data.machines : []);
  }, [user]);

  const fetchAudit = useCallback(async () => {
    if (!user) return;
    setLoadingAudit(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/superadmin/audit?limit=200", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch audit trail");
      }
      const rows = Array.isArray(data.logs) ? data.logs : [];
      setAuditRows(
        rows.filter((row: AuditRow) =>
          String(row.action || "").startsWith("machine.")
        )
      );
    } finally {
      setLoadingAudit(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const run = async () => {
      setLoading(true);
      setError("");
      try {
        await fetchTenants();
      } catch (err: unknown) {
        setError(getErrorMessage(err, "Failed to initialize page"));
      } finally {
        setLoading(false);
      }
    };

    void run();
  }, [fetchTenants, user]);

  useEffect(() => {
    if (!user) return;
    if (!selectedTenantId) return;

    const run = async () => {
      setError("");
      try {
        await fetchMachines(selectedTenantId);
      } catch (err: unknown) {
        setError(getErrorMessage(err, "Failed to fetch machines"));
      }
    };

    void run();
  }, [fetchMachines, selectedTenantId, user]);

  useEffect(() => {
    if (activeTab === "audit") {
      void fetchAudit();
    }
  }, [activeTab, fetchAudit]);

  const copyToClipboard = useCallback(async (value: string, label: string) => {
    if (!value) return;

    try {
      await navigator.clipboard.writeText(value);
      setSuccess(`${label} copied to clipboard.`);
    } catch {
      setError(`Failed to copy ${label.toLowerCase()}. Please copy it manually.`);
    }
  }, []);

  const openCreate = () => {
    setMachineCodePreview("Generated by server on create");
    setShowCreate(true);
  };

  const toggleEndpoint = (endpoint: string) => {
    setAllowedEndpoints((prev) =>
      prev.includes(endpoint)
        ? prev.filter((value) => value !== endpoint)
        : [...prev, endpoint]
    );
  };

  const createMachine = async () => {
    if (!user || !selectedTenantId) return;

    setCreating(true);
    setError("");
    setSuccess("");
    setLatestMachineCode("");
    setLatestLicenseKey("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/superadmin/machines", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tenantId: selectedTenantId,
          machineName: machineName.trim() || undefined,
          allowedEndpoints,
          desktopAccess: {
            sessions: desktopAccessSessions,
          },
          openAiEnabled,
          openAiApiKey: openAiApiKey.trim() || undefined,
          porcupineAccessKey: porcupineAccessKey.trim() || undefined,
          porcupineWakeKeywordPath:
            porcupineWakeKeywordPath.trim() || undefined,
          porcupineCommandKeywordStartRecordingPath:
            porcupineCommandKeywordStartRecordingPath.trim() || undefined,
          porcupineCommandKeywordStopRecordingPath:
            porcupineCommandKeywordStopRecordingPath.trim() || undefined,
          porcupineCommandKeywordSaveDraftPath:
            porcupineCommandKeywordSaveDraftPath.trim() || undefined,
          porcupineCommandKeywordFinishPath:
            porcupineCommandKeywordFinishPath.trim() || undefined,
          monthlyTokenLimit:
            monthlyTokenLimit.trim() === ""
              ? null
              : Number(monthlyTokenLimit),
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to create machine");
      }

      const createdLicenseKey =
        typeof data.licenseKey === "string" ? data.licenseKey : "";
      const createdMachineCode =
        typeof data?.machine?.machineCode === "string"
          ? data.machine.machineCode
          : "";
      setLatestMachineCode(createdMachineCode);
      setLatestLicenseKey(createdLicenseKey);
      setSuccess("Machine created. Use the exact machine code and license key below.");
      setShowCreate(false);
      setMachineName("");
      setDesktopAccessSessions(true);
      setOpenAiApiKey("");
      setPorcupineAccessKey("");
      setPorcupineWakeKeywordPath("");
      setPorcupineCommandKeywordStartRecordingPath("");
      setPorcupineCommandKeywordStopRecordingPath("");
      setPorcupineCommandKeywordSaveDraftPath("");
      setPorcupineCommandKeywordFinishPath("");
      setMonthlyTokenLimit("");
      await fetchMachines(selectedTenantId);
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to create machine"));
    } finally {
      setCreating(false);
    }
  };

  const updateActivation = async (
    machineId: string,
    action: "deactivate" | "reactivate"
  ) => {
    if (!user) return;

    const confirmed = window.confirm(
      action === "deactivate"
        ? "Deactivate this machine and block desktop access?"
        : "Reactivate this machine?"
    );
    if (!confirmed) return;

    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/superadmin/machines/${machineId}/${action}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Failed to ${action} machine`);
      }

      setSuccess(data.message || `Machine ${action}d`);
      await fetchMachines(selectedTenantId);
    } catch (err: unknown) {
      setError(getErrorMessage(err, `Failed to ${action} machine`));
    }
  };

  return (
    <div className="machines-theme p-4 sm:p-8 bg-white min-h-screen">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Grossing Control Center</h1>
          <p className="text-slate-600 mt-1">
            Manage company machines, endpoint access, token controls, and grossing users.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 sm:items-center w-full sm:w-auto">
          <select
            value={selectedTenantId}
            onChange={(event) => setSelectedTenantId(event.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 text-sm text-slate-900"
          >
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.name}
              </option>
            ))}
          </select>

          <button
            onClick={openCreate}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 text-sm text-white"
          >
            New Machine
          </button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-3 py-2 rounded-lg text-sm border ${
              activeTab === tab.key
                ? "bg-slate-900 border-slate-900 text-white"
                : "bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          <div>{success}</div>
          {latestMachineCode && (
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
              <code className="rounded bg-slate-900/70 px-2 py-1 text-xs text-emerald-200 break-all">
                {latestMachineCode}
              </code>
              <button
                onClick={() => void copyToClipboard(latestMachineCode, "Machine code")}
                className="px-2 py-1 rounded-md border border-emerald-500/60 text-emerald-200 hover:bg-emerald-500/10"
              >
                Copy Machine Code
              </button>
            </div>
          )}
          {latestLicenseKey && (
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
              <code className="rounded bg-slate-900/70 px-2 py-1 text-xs text-emerald-200 break-all">
                {latestLicenseKey}
              </code>
              <button
                onClick={() => void copyToClipboard(latestLicenseKey, "License key")}
                className="px-2 py-1 rounded-md border border-emerald-500/60 text-emerald-200 hover:bg-emerald-500/10"
              >
                Copy License Key
              </button>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-emerald-400">
          Loading...
        </div>
      ) : null}

      {!loading && activeTab === "machines" && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-400 border-b border-slate-800">
                  <th className="py-2 pr-4">Machine Name</th>
                  <th className="py-2 pr-4">Company Name</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Created Date</th>
                  <th className="py-2 pr-4">Last Seen</th>
                  <th className="py-2 pr-4">Users Count</th>
                  <th className="py-2 pr-4">Actions</th>
                </tr>
              </thead>
              <tbody>
                {machines.map((machine) => (
                  <tr key={machine.id} className="border-b border-slate-800/70 text-slate-200">
                    <td className="py-3 pr-4">{machine.machineName || machine.id}</td>
                    <td className="py-3 pr-4">{machine.tenantName || machine.tenantId || "-"}</td>
                    <td className="py-3 pr-4">
                      <span className={`px-2 py-1 rounded-full text-xs ${statusBadgeClass(machine.activationStatus)}`}>
                        {machine.activationStatus}
                      </span>
                    </td>
                    <td className="py-3 pr-4">
                      {machine.createdAt ? new Date(machine.createdAt).toLocaleString() : "-"}
                    </td>
                    <td className="py-3 pr-4">
                      {machine.lastSeenAt ? new Date(machine.lastSeenAt).toLocaleString() : "-"}
                    </td>
                    <td className="py-3 pr-4">{machine.usersCount || 0}</td>
                    <td className="py-3 pr-4">
                      <div className="flex gap-2">
                        <Link
                          href={`/superadmin/machines/${machine.id}`}
                          className="px-2 py-1 rounded-md border border-slate-600 text-slate-200 hover:border-emerald-500"
                        >
                          View
                        </Link>
                        {machine.activationStatus === "DEACTIVATED" ? (
                          <button
                            onClick={() => updateActivation(machine.id, "reactivate")}
                            className="px-2 py-1 rounded-md border border-emerald-600 text-emerald-300"
                          >
                            Reactivate
                          </button>
                        ) : (
                          <button
                            onClick={() => updateActivation(machine.id, "deactivate")}
                            className="px-2 py-1 rounded-md border border-red-600 text-red-300"
                          >
                            Deactivate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!loading && activeTab === "users" && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6 text-slate-300">
          <p className="text-sm text-slate-400 mb-3">
            Grossing users are managed per machine in the machine detail screen.
          </p>
          <div className="grid gap-3">
            {machines.map((machine) => (
              <Link
                key={`users-${machine.id}`}
                href={`/superadmin/machines/${machine.id}`}
                className="rounded-lg border border-slate-700 bg-slate-800/50 px-4 py-3 hover:border-emerald-500/40"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-white">{machine.machineName || machine.id}</p>
                    <p className="text-xs text-slate-400">
                      {machine.tenantName || machine.tenantId || "-"}
                    </p>
                  </div>
                  <p className="text-xs text-slate-300">Users: {machine.usersCount || 0}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {!loading && activeTab === "usage" && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
            <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
              <p className="text-xs text-slate-400">Monthly Tokens</p>
              <p className="text-lg text-white font-semibold">{machineTotals.tokens}</p>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
              <p className="text-xs text-slate-400">OpenAI Calls</p>
              <p className="text-lg text-white font-semibold">{machineTotals.calls}</p>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
              <p className="text-xs text-slate-400">Audio Minutes</p>
              <p className="text-lg text-white font-semibold">{machineTotals.audioMinutes}</p>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
              <p className="text-xs text-slate-400">Transcriptions</p>
              <p className="text-lg text-white font-semibold">{machineTotals.transcriptions}</p>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
              <p className="text-xs text-slate-400">Machines</p>
              <p className="text-lg text-white font-semibold">{machines.length}</p>
            </div>
          </div>

          <div className="space-y-2">
            {machines.map((machine) => (
              <div
                key={`usage-${machine.id}`}
                className="rounded-lg border border-slate-700 bg-slate-800/40 p-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <p className="text-sm text-white font-medium">{machine.machineName || machine.id}</p>
                  <p className="text-xs text-slate-400">
                    Limit: {machine.monthlyTokenLimit ?? "Unlimited"}
                  </p>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Tokens: {machine.monthlyUsage?.tokens || 0} · Calls: {machine.monthlyUsage?.openAiCalls || 0} · Audio Min: {machine.monthlyUsage?.audioMinutes || 0} · Transcriptions: {machine.monthlyUsage?.transcriptions || 0}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {!loading && activeTab === "audit" && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          {loadingAudit ? (
            <p className="text-sm text-emerald-400">Loading audit trail...</p>
          ) : (
            <div className="space-y-2">
              {auditRows.map((row) => (
                <div key={row.id} className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <p className="text-sm text-white">{row.action}</p>
                    <p className="text-xs text-slate-400">
                      {row.createdAt ? new Date(row.createdAt).toLocaleString() : "-"}
                    </p>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    Target: {row.target?.label || row.target?.id || "-"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && activeTab === "tenantAdmin" && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6 text-slate-300">
          <p className="text-sm text-slate-400 mb-3">
            Tenant admin visibility mode: read + user management. Creation/deactivation remains superadmin-only.
          </p>
          <div className="space-y-2">
            {machines.map((machine) => (
              <div
                key={`tenant-${machine.id}`}
                className="rounded-lg border border-slate-700 bg-slate-800/50 px-4 py-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <p className="text-white font-medium">{machine.machineName || machine.id}</p>
                  <span className={`px-2 py-1 rounded-full text-xs ${statusBadgeClass(machine.activationStatus)}`}>
                    {machine.activationStatus}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Company: {machine.tenantName || machine.tenantId || "-"} · Users: {machine.usersCount || 0}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            aria-label="Close"
            className="absolute inset-0 bg-black/70"
            onClick={() => setShowCreate(false)}
          />
          <div className="relative w-full max-w-3xl rounded-2xl border border-slate-700 bg-slate-900 p-5 max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-semibold text-white">New Machine</h2>
            <p className="text-sm text-slate-400 mt-1">
              Company: {selectedTenantName || "Select a company"}
            </p>

            <div className="mt-4 grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Machine code</label>
                <input
                  value={machineCodePreview}
                  readOnly
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Machine name (optional)</label>
                <input
                  value={machineName}
                  onChange={(event) => setMachineName(event.target.value)}
                  placeholder="PS-COMPANY-YYYYMM-001"
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-slate-700 bg-slate-800/40 p-3">
              <p className="text-sm text-white mb-2">Endpoint Allowlist</p>
              {Object.entries(GROSSING_ENDPOINT_GROUPS).map(([groupName, endpoints]) => (
                <div key={groupName} className="mb-3">
                  <p className="text-xs uppercase tracking-wide text-slate-400 mb-1">{groupName}</p>
                  <div className="grid sm:grid-cols-2 gap-1">
                    {endpoints.map((endpoint) => (
                      <label key={endpoint} className="flex items-center gap-2 text-sm text-slate-200">
                        <input
                          type="checkbox"
                          checked={allowedEndpoints.includes(endpoint)}
                          onChange={() => toggleEndpoint(endpoint)}
                        />
                        <span>{endpoint}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}

              <p className="text-xs text-slate-500">
                Supported endpoints: {GROSSING_ENDPOINT_OPTIONS.length}
              </p>
            </div>

            <div className="mt-4 grid sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3 sm:col-span-3">
                <p className="text-sm text-white mb-2">Desktop page and feature access</p>
                <div className="grid sm:grid-cols-1 gap-2">
                  <label className="flex items-center gap-2 text-sm text-slate-200">
                    <input
                      type="checkbox"
                      checked={desktopAccessSessions}
                      onChange={(event) => setDesktopAccessSessions(event.target.checked)}
                    />
                    Sessions page access
                  </label>
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-200">
                <input
                  type="checkbox"
                  checked={openAiEnabled}
                  onChange={(event) => setOpenAiEnabled(event.target.checked)}
                />
                OpenAI API key access
              </label>

              <input
                value={openAiApiKey}
                onChange={(event) => setOpenAiApiKey(event.target.value)}
                placeholder="Machine OpenAI API key"
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />

              <input
                value={monthlyTokenLimit}
                onChange={(event) => setMonthlyTokenLimit(event.target.value)}
                placeholder="Monthly token limit"
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="mt-3 rounded-lg border border-slate-700 bg-slate-800/40 p-3">
              <p className="text-sm text-white mb-2">Porcupine Wake + Instant Commands</p>
              <p className="text-xs text-slate-400 mb-3">
                Configure machine-level Porcupine key and custom keyword paths for wake and instant commands.
              </p>

              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  value={porcupineAccessKey}
                  onChange={(event) => setPorcupineAccessKey(event.target.value)}
                  placeholder="Porcupine Access Key"
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
                <input
                  value={porcupineWakeKeywordPath}
                  onChange={(event) => setPorcupineWakeKeywordPath(event.target.value)}
                  placeholder="Wake keyword path (Hey Penguin .ppn)"
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
                <input
                  value={porcupineCommandKeywordStartRecordingPath}
                  onChange={(event) => setPorcupineCommandKeywordStartRecordingPath(event.target.value)}
                  placeholder="Command keyword path: Start Recording"
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
                <input
                  value={porcupineCommandKeywordStopRecordingPath}
                  onChange={(event) => setPorcupineCommandKeywordStopRecordingPath(event.target.value)}
                  placeholder="Command keyword path: Stop Recording"
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
                <input
                  value={porcupineCommandKeywordSaveDraftPath}
                  onChange={(event) => setPorcupineCommandKeywordSaveDraftPath(event.target.value)}
                  placeholder="Command keyword path: Save Draft"
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
                <input
                  value={porcupineCommandKeywordFinishPath}
                  onChange={(event) => setPorcupineCommandKeywordFinishPath(event.target.value)}
                  placeholder="Command keyword path: Finish"
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-lg border border-slate-600 text-slate-200"
              >
                Cancel
              </button>
              <button
                onClick={createMachine}
                disabled={creating}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-600 text-white"
              >
                {creating ? "Creating..." : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        .machines-theme .bg-slate-900 {
          background-color: #ffffff !important;
        }

        .machines-theme .bg-slate-900\/70,
        .machines-theme .bg-slate-800,
        .machines-theme .bg-slate-800\/50,
        .machines-theme .bg-slate-800\/40 {
          background-color: #f8fafc !important;
        }

        .machines-theme .border-slate-800,
        .machines-theme .border-slate-800\/70,
        .machines-theme .border-slate-700,
        .machines-theme .border-slate-600 {
          border-color: #e2e8f0 !important;
        }

        .machines-theme .text-white,
        .machines-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .machines-theme .text-slate-200,
        .machines-theme .text-slate-300,
        .machines-theme .text-slate-400 {
          color: #475569 !important;
        }

        .machines-theme .text-slate-500 {
          color: #64748b !important;
        }

        .machines-theme .text-emerald-200,
        .machines-theme .text-emerald-300 {
          color: #047857 !important;
        }

        .machines-theme .text-red-300 {
          color: #b91c1c !important;
        }

        .machines-theme .text-amber-300 {
          color: #92400e !important;
        }

        .machines-theme .bg-emerald-500\/10 {
          background-color: #ecfdf5 !important;
        }

        .machines-theme .bg-red-500\/10 {
          background-color: #fef2f2 !important;
        }

        .machines-theme .border-emerald-500\/40,
        .machines-theme .border-emerald-500\/60 {
          border-color: #a7f3d0 !important;
        }

        .machines-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .machines-theme code {
          background-color: #f1f5f9 !important;
          color: #0f172a !important;
        }

        .machines-theme input,
        .machines-theme select,
        .machines-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .machines-theme input::placeholder,
        .machines-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .machines-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .machines-theme input:-webkit-autofill,
        .machines-theme input:-webkit-autofill:hover,
        .machines-theme input:-webkit-autofill:focus,
        .machines-theme textarea:-webkit-autofill,
        .machines-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }
      `}</style>
    </div>
  );
}
