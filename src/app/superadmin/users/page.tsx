"use client";

import { useAuth } from "@/lib/auth-context";
import { useEffect, useMemo, useState } from "react";

interface TenantItem {
  id: string;
  name: string;
  active: boolean;
}

interface ManagedUser {
  id: string;
  email: string | null;
  name: string | null;
  role: "USER" | "ADMIN" | "SUPERADMIN";
  tenantId: string | null;
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

interface AuditLog {
  id: string;
  action: string;
  actor: {
    id: string;
    email: string | null;
    name: string | null;
    role: "SUPERADMIN" | "ADMIN" | "USER";
  };
  target: {
    type: string;
    id?: string | null;
    label?: string | null;
  } | null;
  metadata: Record<string, any> | null;
  createdAt: string;
}

export default function SuperadminUsersPage() {
  const { user } = useAuth();

  const [tenants, setTenants] = useState<TenantItem[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loadingTenants, setLoadingTenants] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [query, setQuery] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [savingUser, setSavingUser] = useState(false);

  const [resetUser, setResetUser] = useState<ManagedUser | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resettingPassword, setResettingPassword] = useState(false);

  const [auditTarget, setAuditTarget] = useState<ManagedUser | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const selectedTenantName =
    tenants.find((tenant) => tenant.id === selectedTenantId)?.name || "";

  const filteredUsers = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return users;

    return users.filter((u) => {
      const name = (u.name || "").toLowerCase();
      const email = (u.email || "").toLowerCase();
      return name.includes(term) || email.includes(term);
    });
  }, [users, query]);

  const fetchTenants = async () => {
    if (!user) return;

    setLoadingTenants(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/tenants", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch companies");
      }

      const tenantItems: TenantItem[] = Array.isArray(data.tenants)
        ? data.tenants.map((tenant: any) => ({
            id: tenant.id,
            name: tenant.name,
            active: tenant.active !== false,
          }))
        : [];

      setTenants(tenantItems);

      if (!selectedTenantId && tenantItems.length > 0) {
        setSelectedTenantId(tenantItems[0].id);
      }
    } catch (err: any) {
      setError(err.message || "Failed to fetch companies");
    } finally {
      setLoadingTenants(false);
    }
  };

  const fetchUsers = async (tenantId: string) => {
    if (!user || !tenantId) {
      setUsers([]);
      return;
    }

    setLoadingUsers(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tenants/users?tenantId=${encodeURIComponent(tenantId)}&includeUsers=true`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch users");
      }

      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch (err: any) {
      setError(err.message || "Failed to fetch users");
      setUsers([]);
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    fetchTenants();
  }, [user]);

  useEffect(() => {
    if (selectedTenantId) {
      fetchUsers(selectedTenantId);
    }
  }, [selectedTenantId, user]);

  const openEdit = (target: ManagedUser) => {
    setEditingUser(target);
    setEditName(target.name || "");
    setEditEmail(target.email || "");
    setEditActive(target.active !== false);
    setError("");
  };

  const closeEdit = () => {
    setEditingUser(null);
    setSavingUser(false);
  };

  const saveUser = async () => {
    if (!user || !editingUser) return;

    setSavingUser(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/tenants/users/${editingUser.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: editName,
          email: editEmail,
          active: editActive,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to update user");
      }

      setUsers((prev) =>
        prev.map((item) => (item.id === editingUser.id ? { ...item, ...data.user } : item))
      );

      setSuccess("User updated successfully");
      closeEdit();
    } catch (err: any) {
      setError(err.message || "Failed to update user");
      setSavingUser(false);
    }
  };

  const deleteUser = async (target: ManagedUser) => {
    if (!user) return;

    const confirmed = window.confirm(
      `Delete user ${target.email || target.name || target.id}? This cannot be undone.`
    );
    if (!confirmed) return;

    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/tenants/users/${target.id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to delete user");
      }

      setUsers((prev) => prev.filter((item) => item.id !== target.id));
      setSuccess("User deleted successfully");
    } catch (err: any) {
      setError(err.message || "Failed to delete user");
    }
  };

  const openPasswordReset = (target: ManagedUser) => {
    setResetUser(target);
    setNewPassword("");
    setConfirmPassword("");
    setError("");
  };

  const closePasswordReset = () => {
    setResetUser(null);
    setNewPassword("");
    setConfirmPassword("");
    setResettingPassword(false);
  };

  const resetPassword = async () => {
    if (!user || !resetUser) return;

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Password and confirm password do not match.");
      return;
    }

    setResettingPassword(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/tenants/users/${resetUser.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          newPassword,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to reset password");
      }

      setSuccess("Password updated successfully.");
      closePasswordReset();
    } catch (err: any) {
      setError(err.message || "Failed to reset password");
      setResettingPassword(false);
    }
  };

  const openAudit = async (target: ManagedUser) => {
    if (!user || !selectedTenantId) return;

    setAuditTarget(target);
    setAuditLogs([]);
    setLoadingAudit(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/audit?tenantId=${encodeURIComponent(selectedTenantId)}&targetId=${encodeURIComponent(target.id)}&limit=150`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch audit logs");
      }

      setAuditLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch (err: any) {
      setError(err.message || "Failed to fetch audit logs");
    } finally {
      setLoadingAudit(false);
    }
  };

  return (
    <div className="users-theme p-4 sm:p-8 bg-white min-h-screen">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Users Management</h1>
          <p className="text-slate-600 mt-1">
            Manage users, view audits, and reset passwords without current password.
          </p>
        </div>

        <div className="w-full sm:w-auto flex gap-2">
          <button
            onClick={fetchTenants}
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 text-white text-sm font-medium"
          >
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-900/40 border border-red-500/40 text-red-300 text-sm">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-900/40 border border-emerald-500/40 text-emerald-300 text-sm">
          {success}
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 mb-6">
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-slate-300 mb-2">Company</label>
            <select
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              disabled={loadingTenants}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
            >
              {tenants.length === 0 && <option value="">No companies found</option>}
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name} {tenant.active ? "" : "(Inactive)"}
                </option>
              ))}
            </select>
            <div className="mt-3 sm:hidden">
              <p className="text-xs text-slate-500 mb-2">Quick select</p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {tenants.map((tenant) => {
                  const selected = tenant.id === selectedTenantId;
                  return (
                    <button
                      key={`chip-${tenant.id}`}
                      type="button"
                      onClick={() => setSelectedTenantId(tenant.id)}
                      className={`shrink-0 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                        selected
                          ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                          : "bg-slate-100 border-slate-200 text-slate-700"
                      }`}
                    >
                      {tenant.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-2">Search users</label>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or email"
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
            />
          </div>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">
            {selectedTenantName ? `${selectedTenantName} - Users` : "Users"}
          </h2>
          <span className="text-xs text-slate-500">{filteredUsers.length} users</span>
        </div>

        {loadingUsers ? (
          <div className="p-8 text-center text-emerald-400">Loading users...</div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-8 text-center text-slate-400">No users found.</div>
        ) : (
          <div className="space-y-3">
            {filteredUsers.map((target) => (
              <div
                key={target.id}
                className="border border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-white font-semibold">{target.name || "Unnamed User"}</p>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full ${
                        target.active
                          ? "bg-emerald-600/20 text-emerald-300"
                          : "bg-red-600/20 text-red-300"
                      }`}
                    >
                      {target.active ? "Active" : "Disabled"}
                    </span>
                  </div>
                  <p className="text-sm text-slate-400">{target.email || "No email"}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Created: {target.createdAt ? new Date(target.createdAt).toLocaleString() : "—"}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => openEdit(target)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 text-white text-sm"
                  >
                    Edit User
                  </button>
                  <button
                    onClick={() => openPasswordReset(target)}
                    className="px-3 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-sm"
                  >
                    Reset Password
                  </button>
                  <button
                    onClick={() => openAudit(target)}
                    className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-sm"
                  >
                    View Audits
                  </button>
                  <button
                    onClick={() => deleteUser(target)}
                    className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-sm"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">Edit User Data</h3>
              <button onClick={closeEdit} className="text-slate-400 hover:text-slate-200">
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm text-slate-300 mb-2">Name</label>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
                />
              </div>

              <div>
                <label className="block text-sm text-slate-300 mb-2">Email</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="accent-emerald-500"
                />
                Active user account
              </label>
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row justify-end gap-3">
              <button
                onClick={closeEdit}
                className="w-full sm:w-auto px-4 py-2 bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200 rounded-lg text-sm"
              >
                Cancel
              </button>
              <button
                onClick={saveUser}
                disabled={savingUser}
                className="w-full sm:w-auto px-4 py-2 bg-slate-900 hover:bg-slate-700 disabled:bg-slate-400 text-white rounded-lg text-sm"
              >
                {savingUser ? "Saving..." : "Save User"}
              </button>
            </div>
          </div>
        </div>
      )}

      {resetUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">Reset Password</h3>
              <button
                onClick={closePasswordReset}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>

            <p className="text-sm text-slate-400 mb-4">
              Set a new password for {resetUser.email || resetUser.name || resetUser.id}.
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-sm text-slate-300 mb-2">New Password</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={8}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-sm text-slate-300 mb-2">Confirm Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={8}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
                />
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row justify-end gap-3">
              <button
                onClick={closePasswordReset}
                className="w-full sm:w-auto px-4 py-2 bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200 rounded-lg text-sm"
              >
                Cancel
              </button>
              <button
                onClick={resetPassword}
                disabled={resettingPassword}
                className="w-full sm:w-auto px-4 py-2 bg-violet-700 hover:bg-violet-600 disabled:bg-slate-400 text-white rounded-lg text-sm"
              >
                {resettingPassword ? "Resetting..." : "Reset Password"}
              </button>
            </div>
          </div>
        </div>
      )}

      {auditTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl bg-slate-900 border border-slate-700 rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">Audit Logs</h3>
              <button
                onClick={() => {
                  setAuditTarget(null);
                  setAuditLogs([]);
                }}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>

            <p className="text-sm text-slate-400 mb-4">
              Target: {auditTarget.email || auditTarget.name || auditTarget.id}
            </p>

            {loadingAudit ? (
              <div className="p-8 text-center text-emerald-400">Loading audits...</div>
            ) : auditLogs.length === 0 ? (
              <div className="p-6 text-center text-slate-400">No audit logs found for this user.</div>
            ) : (
              <div className="space-y-3">
                {auditLogs.map((log) => (
                  <div key={log.id} className="border border-slate-800 rounded-xl p-3">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-white">{log.action}</p>
                        <p className="text-xs text-slate-400 mt-1">
                          Actor: {log.actor?.name || log.actor?.email || log.actor?.id} ({log.actor?.role})
                        </p>
                      </div>
                      <p className="text-xs text-slate-500">
                        {log.createdAt ? new Date(log.createdAt).toLocaleString() : "—"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <style jsx global>{`
        .users-theme .bg-slate-900 {
          background-color: #ffffff !important;
        }

        .users-theme .bg-slate-800 {
          background-color: #f8fafc !important;
        }

        .users-theme .border-slate-800,
        .users-theme .border-slate-700 {
          border-color: #e2e8f0 !important;
        }

        .users-theme .text-white {
          color: #0f172a !important;
        }

        .users-theme .text-slate-200,
        .users-theme .text-slate-300,
        .users-theme .text-slate-400 {
          color: #475569 !important;
        }

        .users-theme .text-slate-500 {
          color: #64748b !important;
        }

        .users-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .users-theme .text-emerald-300 {
          color: #047857 !important;
        }

        .users-theme .text-red-300 {
          color: #b91c1c !important;
        }

        .users-theme .text-violet-200 {
          color: #5b21b6 !important;
        }

        .users-theme .text-amber-200 {
          color: #92400e !important;
        }

        .users-theme .bg-emerald-900\/40 {
          background-color: #ecfdf5 !important;
        }

        .users-theme .bg-red-900\/40 {
          background-color: #fef2f2 !important;
        }

        .users-theme .border-emerald-500\/40 {
          border-color: #a7f3d0 !important;
        }

        .users-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .users-theme .placeholder-slate-100::placeholder {
          color: #94a3b8 !important;
        }

        .users-theme input,
        .users-theme select,
        .users-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .users-theme input::placeholder,
        .users-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .users-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .users-theme input:-webkit-autofill,
        .users-theme input:-webkit-autofill:hover,
        .users-theme input:-webkit-autofill:focus,
        .users-theme textarea:-webkit-autofill,
        .users-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }

        .users-theme button.bg-white,
        .users-theme button.bg-slate-50,
        .users-theme button.bg-slate-100 {
          border: 1px solid #0f172a !important;
        }
      `}</style>
    </div>
  );
}
