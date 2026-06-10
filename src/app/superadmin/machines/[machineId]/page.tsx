"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { GROSSING_ENDPOINT_GROUPS, GROSSING_ENDPOINT_OPTIONS } from "@/lib/grossing-machine";

interface MachineUser {
  id: string;
  name: string | null;
  email: string | null;
  active: boolean;
  role: string;
  accountType?: "WEB" | "GROSSING";
  createdAt: string | null;
}

interface TenantAssignableUser {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  active: boolean;
}

interface MachineDetail {
  id: string;
  machineName: string;
  machineCode: string;
  tenantId: string;
  tenantName: string;
  activationStatus: "PENDING" | "ACTIVE" | "DEACTIVATED";
  allowedEndpoints: string[];
  desktopAccess?: {
    sessions: boolean;
  };
  monthlyTokenLimit: number | null;
  openAiEnabled: boolean;
  openAiApiKeyMasked: string | null;
  porcupineAccessKeyMasked: string | null;
  porcupineWakeKeywordPath: string | null;
  porcupineCommandKeywordStartRecordingPath: string | null;
  porcupineCommandKeywordStopRecordingPath: string | null;
  porcupineCommandKeywordSaveDraftPath: string | null;
  porcupineCommandKeywordFinishPath: string | null;
  openAiAssistantName: string | null;
  openAiSystemContext: string | null;
  fingerprintSummary: string | null;
  activatedDevice: string | null;
  activatedAt: string | null;
  deactivatedAt: string | null;
  lastSeenAt: string | null;
  users: MachineUser[];
  usage?: {
    month?: Record<string, {
      tokens?: number;
      openAiCalls?: number;
      audioMinutes?: number;
      transcriptions?: number;
    }>;
  };
}

const statusBadgeClass = (status: string) => {
  if (status === "ACTIVE") return "bg-emerald-50 border border-emerald-200 text-emerald-700";
  if (status === "DEACTIVATED") return "bg-red-50 border border-red-200 text-red-700";
  return "bg-amber-50 border border-amber-200 text-amber-700";
};

export default function MachineDetailPage() {
  const { user } = useAuth();
  const params = useParams<{ machineId: string }>();

  const getErrorMessage = (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback;

  const machineId = params?.machineId;

  const [machine, setMachine] = useState<MachineDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [allowedEndpoints, setAllowedEndpoints] = useState<string[]>([]);
  const [monthlyTokenLimit, setMonthlyTokenLimit] = useState("");
  const [desktopAccessSessions, setDesktopAccessSessions] = useState(true);
  const [openAiEnabled, setOpenAiEnabled] = useState(false);
  const [openAiApiKey, setOpenAiApiKey] = useState("");
  const [porcupineAccessKey, setPorcupineAccessKey] = useState("");
  const [porcupineWakeKeywordPath, setPorcupineWakeKeywordPath] = useState("");
  const [porcupineCommandKeywordStartRecordingPath, setPorcupineCommandKeywordStartRecordingPath] = useState("");
  const [porcupineCommandKeywordStopRecordingPath, setPorcupineCommandKeywordStopRecordingPath] = useState("");
  const [porcupineCommandKeywordSaveDraftPath, setPorcupineCommandKeywordSaveDraftPath] = useState("");
  const [porcupineCommandKeywordFinishPath, setPorcupineCommandKeywordFinishPath] = useState("");
  const [openAiAssistantName, setOpenAiAssistantName] = useState("Penguin");
  const [openAiSystemContext, setOpenAiSystemContext] = useState("");
  const [machineName, setMachineName] = useState("");

  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserActive, setNewUserActive] = useState(true);
  const [creatingUser, setCreatingUser] = useState(false);
  const [assignableUsers, setAssignableUsers] = useState<TenantAssignableUser[]>([]);
  const [selectedExistingUserId, setSelectedExistingUserId] = useState("");
  const [assigningUser, setAssigningUser] = useState(false);

  const [passwordUserId, setPasswordUserId] = useState("");
  const [passwordValue, setPasswordValue] = useState("");
  const [resettingPassword, setResettingPassword] = useState(false);

  const fetchMachine = useCallback(async () => {
    if (!user || !machineId) return;

    setLoading(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/superadmin/machines/${machineId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch machine");
      }

      const detail = data.machine as MachineDetail;
      setMachine(detail);
      setAllowedEndpoints(Array.isArray(detail.allowedEndpoints) ? detail.allowedEndpoints : []);
      setMonthlyTokenLimit(
        detail.monthlyTokenLimit === null || detail.monthlyTokenLimit === undefined
          ? ""
          : String(detail.monthlyTokenLimit)
      );
      setDesktopAccessSessions(detail.desktopAccess?.sessions !== false);
      setOpenAiEnabled(Boolean(detail.openAiEnabled));
      setOpenAiAssistantName(detail.openAiAssistantName || "Penguin");
      setOpenAiSystemContext(detail.openAiSystemContext || "");
      setMachineName(detail.machineName || "");
      setOpenAiApiKey("");
      setPorcupineAccessKey("");
      setPorcupineWakeKeywordPath(detail.porcupineWakeKeywordPath || "");
      setPorcupineCommandKeywordStartRecordingPath(
        detail.porcupineCommandKeywordStartRecordingPath || ""
      );
      setPorcupineCommandKeywordStopRecordingPath(
        detail.porcupineCommandKeywordStopRecordingPath || ""
      );
      setPorcupineCommandKeywordSaveDraftPath(
        detail.porcupineCommandKeywordSaveDraftPath || ""
      );
      setPorcupineCommandKeywordFinishPath(
        detail.porcupineCommandKeywordFinishPath || ""
      );

      if (detail.tenantId) {
        const usersResponse = await fetch(
          `/api/tenants/users?tenantId=${encodeURIComponent(detail.tenantId)}&includeUsers=true`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            cache: "no-store",
          }
        );
        const usersData = await usersResponse.json().catch(() => ({}));
        if (!usersResponse.ok) {
          throw new Error(usersData.error || "Failed to fetch company users");
        }

        const currentIds = new Set((detail.users || []).map((entry) => entry.id));
        const nextAssignable: TenantAssignableUser[] = Array.isArray(usersData.users)
          ? usersData.users
              .map((entry: Record<string, unknown>) => {
                const id = typeof entry.id === "string" ? entry.id : "";
                if (!id || currentIds.has(id)) return null;
                return {
                  id,
                  name: typeof entry.name === "string" ? entry.name : null,
                  email: typeof entry.email === "string" ? entry.email : null,
                  role: typeof entry.role === "string" ? entry.role : "USER",
                  active: entry.active !== false,
                } as TenantAssignableUser;
              })
              .filter((entry: TenantAssignableUser | null): entry is TenantAssignableUser =>
                entry !== null
              )
          : [];

        setAssignableUsers(nextAssignable);
        if (!nextAssignable.find((entry) => entry.id === selectedExistingUserId)) {
          setSelectedExistingUserId("");
        }
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to fetch machine"));
    } finally {
      setLoading(false);
    }
  }, [machineId, user]);

  useEffect(() => {
    void fetchMachine();
  }, [fetchMachine]);

  const toggleEndpoint = (endpoint: string) => {
    setAllowedEndpoints((prev) =>
      prev.includes(endpoint)
        ? prev.filter((value) => value !== endpoint)
        : [...prev, endpoint]
    );
  };

  const saveMachine = async () => {
    if (!user || !machineId) return;
    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/superadmin/machines/${machineId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          machineName: machineName.trim(),
          allowedEndpoints,
          desktopAccess: {
            sessions: desktopAccessSessions,
          },
          monthlyTokenLimit:
            monthlyTokenLimit.trim() === "" ? null : Number(monthlyTokenLimit),
          openAiEnabled,
          openAiApiKey: openAiApiKey.trim() || undefined,
          porcupineAccessKey: porcupineAccessKey.trim() || undefined,
          porcupineWakeKeywordPath:
            porcupineWakeKeywordPath.trim() || null,
          porcupineCommandKeywordStartRecordingPath:
            porcupineCommandKeywordStartRecordingPath.trim() || null,
          porcupineCommandKeywordStopRecordingPath:
            porcupineCommandKeywordStopRecordingPath.trim() || null,
          porcupineCommandKeywordSaveDraftPath:
            porcupineCommandKeywordSaveDraftPath.trim() || null,
          porcupineCommandKeywordFinishPath:
            porcupineCommandKeywordFinishPath.trim() || null,
          openAiAssistantName: openAiAssistantName.trim() || "Penguin",
          openAiSystemContext: openAiSystemContext.trim() || null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to update machine");
      }
      setSuccess("Machine updated");
      await fetchMachine();
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to update machine"));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (action: "deactivate" | "reactivate") => {
    if (!user || !machineId) return;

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
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Failed to ${action}`);
      }
      setSuccess(data.message || `Machine ${action}d`);
      await fetchMachine();
    } catch (err: unknown) {
      setError(getErrorMessage(err, `Failed to ${action} machine`));
    }
  };

  const createUser = async () => {
    if (!user || !machineId) return;
    setCreatingUser(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/superadmin/machines/${machineId}/users`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: newUserName,
          email: newUserEmail,
          password: newUserPassword,
          active: newUserActive,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to create user");
      }

      setSuccess("Grossing user created");
      setNewUserName("");
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserActive(true);
      await fetchMachine();
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to create user"));
    } finally {
      setCreatingUser(false);
    }
  };

  const assignExistingUser = async () => {
    if (!user || !machineId || !selectedExistingUserId) return;

    setAssigningUser(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/superadmin/machines/${machineId}/users`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          existingUserId: selectedExistingUserId,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to assign user");
      }

      setSuccess("Existing account assigned to this machine");
      setSelectedExistingUserId("");
      await fetchMachine();
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to assign user"));
    } finally {
      setAssigningUser(false);
    }
  };

  const resetUserPassword = async () => {
    if (!user || !machineId || !passwordUserId) return;
    setResettingPassword(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/superadmin/machines/${machineId}/users/${passwordUserId}/password`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ newPassword: passwordValue }),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to reset password");
      }

      setSuccess("User password updated");
      setPasswordUserId("");
      setPasswordValue("");
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to reset password"));
    } finally {
      setResettingPassword(false);
    }
  };

  const usageMonth = machine?.usage?.month || {};
  const latestUsageKey = Object.keys(usageMonth).sort().slice(-1)[0] || "";
  const latestUsage = latestUsageKey ? usageMonth[latestUsageKey] : undefined;

  return (
    <div className="machine-detail-theme p-4 sm:p-8 bg-white min-h-screen">
      <div className="mb-5 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Machine Details</h1>
          <p className="text-slate-600 mt-1">
            Configure machine access, limits, users, and activation status.
          </p>
        </div>

        <Link
          href="/superadmin/machines"
          className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
        >
          Back
        </Link>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {success}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-emerald-400">
          Loading machine details...
        </div>
      ) : null}

      {!loading && machine && (
        <>
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6 mb-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
              <div>
                <h2 className="text-xl font-semibold text-white">{machine.machineName || machine.id}</h2>
                <p className="text-sm text-slate-400">
                  {machine.tenantName} · Code: {machine.machineCode}
                </p>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs ${statusBadgeClass(machine.activationStatus)}`}>
                {machine.activationStatus}
              </span>
            </div>

            <div className="grid md:grid-cols-3 gap-3 text-sm">
              <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                <p className="text-slate-400">Activated At</p>
                <p className="text-slate-100 mt-1">
                  {machine.activatedAt ? new Date(machine.activatedAt).toLocaleString() : "-"}
                </p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                <p className="text-slate-400">Last Seen</p>
                <p className="text-slate-100 mt-1">
                  {machine.lastSeenAt ? new Date(machine.lastSeenAt).toLocaleString() : "-"}
                </p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                <p className="text-slate-400">Device Fingerprint</p>
                <p className="text-slate-100 mt-1">{machine.fingerprintSummary || "-"}</p>
              </div>
            </div>

            <div className="mt-4 flex gap-2">
              {machine.activationStatus === "DEACTIVATED" ? (
                <button
                  onClick={() => changeStatus("reactivate")}
                  className="px-3 py-2 rounded-lg border border-emerald-600 text-emerald-300"
                >
                  Reactivate (same machine only)
                </button>
              ) : (
                <button
                  onClick={() => changeStatus("deactivate")}
                  className="px-3 py-2 rounded-lg border border-red-600 text-red-300"
                >
                  Deactivate machine
                </button>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6 mb-4">
            <h3 className="text-lg font-semibold text-white mb-3">Access and Limits</h3>

            <div className="grid sm:grid-cols-2 gap-3 mb-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Machine Name</label>
                <input
                  value={machineName}
                  onChange={(event) => setMachineName(event.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Monthly token limit</label>
                <input
                  value={monthlyTokenLimit}
                  onChange={(event) => setMonthlyTokenLimit(event.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
                  placeholder="Unlimited"
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3 mt-3">
              <p className="text-sm text-white mb-2">Porcupine Wake + Instant Commands</p>
              <p className="text-xs text-slate-400 mb-2">
                Current key: {machine.porcupineAccessKeyMasked || "Not configured"}
              </p>

              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  value={porcupineAccessKey}
                  onChange={(event) => setPorcupineAccessKey(event.target.value)}
                  placeholder="Enter new Porcupine Access Key"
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

            <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3 mt-3">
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

            <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3 mt-3">
              <p className="text-sm text-white mb-2">Endpoint allowlist</p>
              {Object.entries(GROSSING_ENDPOINT_GROUPS).map(([groupName, endpoints]) => (
                <div key={groupName} className="mb-3">
                  <p className="text-xs uppercase text-slate-400 mb-1">{groupName}</p>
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

            <div className="mt-3">
              <button
                onClick={saveMachine}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-600 text-white"
              >
                {saving ? "Saving..." : "Save machine settings"}
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6 mb-4">
            <h3 className="text-lg font-semibold text-white mb-3">Usage Snapshot</h3>
            <p className="text-sm text-slate-400 mb-2">
              Month: {latestUsageKey || "N/A"}
            </p>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                <p className="text-xs text-slate-400">Tokens</p>
                <p className="text-white text-lg font-semibold">{latestUsage?.tokens || 0}</p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                <p className="text-xs text-slate-400">OpenAI Calls</p>
                <p className="text-white text-lg font-semibold">{latestUsage?.openAiCalls || 0}</p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                <p className="text-xs text-slate-400">Audio Minutes</p>
                <p className="text-white text-lg font-semibold">{latestUsage?.audioMinutes || 0}</p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                <p className="text-xs text-slate-400">Transcriptions</p>
                <p className="text-white text-lg font-semibold">{latestUsage?.transcriptions || 0}</p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
            <h3 className="text-lg font-semibold text-white mb-3">Grossing Users</h3>

            <div className="grid sm:grid-cols-4 gap-2 mb-4">
              <select
                value={selectedExistingUserId}
                onChange={(event) => setSelectedExistingUserId(event.target.value)}
                className="sm:col-span-3 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              >
                <option value="">Select existing company account to grant machine access</option>
                {assignableUsers.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {(entry.email || entry.name || entry.id) + (entry.active ? "" : " (disabled)")}
                  </option>
                ))}
              </select>
              <button
                onClick={assignExistingUser}
                disabled={assigningUser || !selectedExistingUserId}
                className="rounded-lg border border-emerald-600 text-emerald-300 px-3 py-2 text-sm disabled:opacity-50"
              >
                {assigningUser ? "Assigning..." : "Grant Access"}
              </button>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2 mb-4">
              <input
                value={newUserName}
                onChange={(event) => setNewUserName(event.target.value)}
                placeholder="Name"
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
              <input
                value={newUserEmail}
                onChange={(event) => setNewUserEmail(event.target.value)}
                placeholder="Email"
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
              <input
                value={newUserPassword}
                onChange={(event) => setNewUserPassword(event.target.value)}
                placeholder="Password"
                type="password"
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />
              <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100">
                <input
                  type="checkbox"
                  checked={newUserActive}
                  onChange={(event) => setNewUserActive(event.target.checked)}
                />
                Active
              </label>
              <button
                onClick={createUser}
                disabled={creatingUser}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-600 px-3 py-2 text-sm text-white"
              >
                {creatingUser ? "Creating..." : "Create User"}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-slate-400 border-b border-slate-800">
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">Account</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {machine.users.map((machineUser) => (
                    <tr key={machineUser.id} className="border-b border-slate-800/70 text-slate-200">
                      <td className="py-2 pr-4">{machineUser.name || "-"}</td>
                      <td className="py-2 pr-4">{machineUser.email || "-"}</td>
                      <td className="py-2 pr-4">{machineUser.accountType || "WEB"}</td>
                      <td className="py-2 pr-4">
                        {machineUser.active ? (
                          <span className="text-emerald-300">Active</span>
                        ) : (
                          <span className="text-red-300">Disabled</span>
                        )}
                      </td>
                      <td className="py-2 pr-4">
                        {machineUser.createdAt ? new Date(machineUser.createdAt).toLocaleString() : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 grid sm:grid-cols-3 gap-2">
              <select
                value={passwordUserId}
                onChange={(event) => setPasswordUserId(event.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              >
                <option value="">Select user for password reset</option>
                {machine.users.map((machineUser) => (
                  <option key={machineUser.id} value={machineUser.id}>
                    {machineUser.email || machineUser.id}
                  </option>
                ))}
              </select>

              <input
                value={passwordValue}
                onChange={(event) => setPasswordValue(event.target.value)}
                placeholder="New password"
                type="password"
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100"
              />

              <button
                onClick={resetUserPassword}
                disabled={resettingPassword || !passwordUserId}
                className="rounded-lg border border-emerald-600 text-emerald-300 px-3 py-2 text-sm disabled:opacity-50"
              >
                {resettingPassword ? "Updating..." : "Reset User Password"}
              </button>
            </div>
          </section>
        </>
      )}

      <style jsx global>{`
        .machine-detail-theme .bg-slate-900 {
          background-color: #ffffff !important;
        }

        .machine-detail-theme .bg-slate-800,
        .machine-detail-theme .bg-slate-800\/50,
        .machine-detail-theme .bg-slate-800\/40 {
          background-color: #f8fafc !important;
        }

        .machine-detail-theme .border-slate-800,
        .machine-detail-theme .border-slate-800\/70,
        .machine-detail-theme .border-slate-700,
        .machine-detail-theme .border-slate-600 {
          border-color: #e2e8f0 !important;
        }

        .machine-detail-theme .text-white,
        .machine-detail-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .machine-detail-theme .text-slate-200,
        .machine-detail-theme .text-slate-300,
        .machine-detail-theme .text-slate-400 {
          color: #475569 !important;
        }

        .machine-detail-theme .text-slate-500 {
          color: #64748b !important;
        }

        .machine-detail-theme .text-emerald-300 {
          color: #047857 !important;
        }

        .machine-detail-theme .text-red-300 {
          color: #b91c1c !important;
        }

        .machine-detail-theme .bg-emerald-500\/10 {
          background-color: #ecfdf5 !important;
        }

        .machine-detail-theme .bg-red-500\/10 {
          background-color: #fef2f2 !important;
        }

        .machine-detail-theme .border-emerald-500\/40,
        .machine-detail-theme .border-emerald-600 {
          border-color: #86efac !important;
        }

        .machine-detail-theme .border-red-500\/40,
        .machine-detail-theme .border-red-600 {
          border-color: #fca5a5 !important;
        }

        .machine-detail-theme input,
        .machine-detail-theme select,
        .machine-detail-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .machine-detail-theme input::placeholder,
        .machine-detail-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .machine-detail-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .machine-detail-theme input:-webkit-autofill,
        .machine-detail-theme input:-webkit-autofill:hover,
        .machine-detail-theme input:-webkit-autofill:focus,
        .machine-detail-theme textarea:-webkit-autofill,
        .machine-detail-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }
      `}</style>
    </div>
  );
}
