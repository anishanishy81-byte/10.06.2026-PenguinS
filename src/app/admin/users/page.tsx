"use client";

import Navbar from "@/components/Navbar";
import { useAuth } from "@/lib/auth-context";
import {
  FULL_ACCESS_PERMISSIONS,
  DEFAULT_USER_PERMISSIONS,
  UserPermissions,
  hasFeatureAccess,
  hasPageAccess,
  intersectPermissions,
  normalizeTenantAccessPolicy,
} from "@/lib/permissions";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CalendarDays, PencilLine, RefreshCw, Search, Trash2, UserCheck, UserX, Users } from "lucide-react";

interface ManagedUser {
  id: string;
  email: string | null;
  name: string | null;
  role: "USER" | "ADMIN" | "SUPERADMIN";
  tenantId: string | null;
  active: boolean;
  permissions: UserPermissions | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export default function AdminUsersPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const canAccessUsersPage = profile
    ? hasPageAccess(profile.role, profile.permissions, "users")
    : false;
  const canUsersEditAccess = profile
    ? hasFeatureAccess(profile.role, profile.permissions, "usersEditAccess")
    : false;
  const canUsersDisable = profile
    ? hasFeatureAccess(profile.role, profile.permissions, "usersDisable")
    : false;
  const canUsersDelete = profile
    ? hasFeatureAccess(profile.role, profile.permissions, "usersDelete")
    : false;

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [query, setQuery] = useState("");

  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [editPermissions, setEditPermissions] =
    useState<UserPermissions>(DEFAULT_USER_PERMISSIONS);
  const [tenantAccessPolicy, setTenantAccessPolicy] =
    useState<UserPermissions>(FULL_ACCESS_PERMISSIONS);
  const [saving, setSaving] = useState(false);

  const clampToTenantPolicy = (permissions: UserPermissions) =>
    intersectPermissions(permissions, tenantAccessPolicy);
  const updateEditPermissions = (
    updater: (current: UserPermissions) => UserPermissions
  ) => {
    setEditPermissions((current) => clampToTenantPolicy(updater(current)));
  };

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }

    if (profile.role !== "ADMIN" && profile.role !== "SUPERADMIN") {
      router.replace("/dashboard");
      return;
    }

    if (!hasPageAccess(profile.role, profile.permissions, "users")) {
      router.replace("/dashboard");
      return;
    }
  }, [loading, profile, router, user]);

  useEffect(() => {
    if (
      user &&
      profile &&
      (profile.role === "ADMIN" || profile.role === "SUPERADMIN") &&
      hasPageAccess(profile.role, profile.permissions, "users")
    ) {
      fetchUsers();
    }
  }, [user, profile]);

  const fetchUsers = async () => {
    if (!user) return;
    setLoadingUsers(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/tenants/users?includeUsers=true", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Failed to load users");
      }

      const data = await response.json();
      setTenantAccessPolicy(normalizeTenantAccessPolicy(data.accessPolicy));
      const items = (data.users || []).filter((u: ManagedUser) => u.role === "USER");
      setUsers(items);
    } catch (err: any) {
      setError(err.message || "Failed to load users");
    } finally {
      setLoadingUsers(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const name = (u.name || "").toLowerCase();
      const email = (u.email || "").toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  }, [users, query]);
  const activeUsersCount = users.filter((entry) => entry.active).length;
  const disabledUsersCount = users.length - activeUsersCount;

  const openEdit = (target: ManagedUser) => {
    setEditingUser(target);
    setEditName(target.name || "");
    setEditEmail(target.email || "");
    setEditActive(target.active !== false);
    setEditPermissions(
      clampToTenantPolicy(target.permissions || DEFAULT_USER_PERMISSIONS)
    );
    setError("");
  };

  const closeEdit = () => {
    setEditingUser(null);
    setSaving(false);
  };

  const saveUser = async () => {
    if (!editingUser || !user) return;

    const currentPermissions = clampToTenantPolicy(
      editingUser.permissions || DEFAULT_USER_PERMISSIONS
    );
    const effectivePermissions = clampToTenantPolicy(editPermissions);
    const accessChanged =
      editName !== (editingUser.name || "") ||
      editEmail !== (editingUser.email || "") ||
      JSON.stringify(effectivePermissions) !== JSON.stringify(currentPermissions);
    const statusChanged = editActive !== (editingUser.active !== false);

    if (accessChanged && !canUsersEditAccess) {
      setError("You do not have access to edit user permissions/details.");
      return;
    }

    if (statusChanged && !canUsersDisable) {
      setError("You do not have access to disable/enable users.");
      return;
    }

    setSaving(true);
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
          permissions: effectivePermissions,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Failed to update user");
      }

      setUsers((prev) =>
        prev.map((u) => (u.id === editingUser.id ? { ...u, ...data.user } : u))
      );

      setSuccess(`Updated ${data.user?.email || editEmail}`);
      closeEdit();
    } catch (err: any) {
      setError(err.message || "Failed to update user");
      setSaving(false);
    }
  };

  const removeUser = async (target: ManagedUser) => {
    if (!user) return;
    if (!canUsersDelete) {
      setError("You do not have access to delete users.");
      return;
    }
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
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to delete user");
      }

      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      setSuccess(`Deleted ${target.email || target.name || target.id}`);
    } catch (err: any) {
      setError(err.message || "Failed to delete user");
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
    <div className="min-h-screen bg-white text-slate-900 marketing-dashboard-theme pt-24">
      <Navbar />

      <main className="max-w-7xl mx-auto p-4 sm:p-8">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2"><Users className="h-7 w-7" />User Management</h1>
            <p className="text-slate-400 mt-1">
              View, edit, activate/deactivate, delete users, and edit page/feature access.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <button
              onClick={fetchUsers}
              className="flex items-center justify-center gap-2 flex-1 sm:flex-none bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </button>
            <button
              onClick={() => router.push("/dashboard")}
              className="flex items-center justify-center gap-2 flex-1 sm:flex-none bg-slate-800 hover:bg-slate-700 text-slate-200 px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Dashboard
            </button>
          </div>
        </div>

        <div className="mb-4">
          <div className="w-full sm:w-[360px] relative">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search by name or email..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-4 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="mb-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs uppercase tracking-wide text-slate-400">Total users</p>
            <p className="mt-2 text-2xl font-bold text-white inline-flex items-center gap-2">
              <Users className="h-5 w-5 text-emerald-400" />
              {users.length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs uppercase tracking-wide text-slate-400">Active users</p>
            <p className="mt-2 text-2xl font-bold text-white inline-flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-emerald-400" />
              {activeUsersCount}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <p className="text-xs uppercase tracking-wide text-slate-400">Disabled users</p>
            <p className="mt-2 text-2xl font-bold text-white inline-flex items-center gap-2">
              <UserX className="h-5 w-5 text-amber-400" />
              {disabledUsersCount}
            </p>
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

        {loadingUsers ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-emerald-400">
            Loading users...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-400">
            No users found.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredUsers.map((u) => (
              <div key={u.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm hover:shadow-md transition-shadow">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-white">{u.name || "Unnamed User"}</p>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full ${
                          u.active
                            ? "bg-emerald-600/20 text-emerald-300"
                            : "bg-red-600/20 text-red-300"
                        }`}
                      >
                        {u.active ? "Active" : "Disabled"}
                      </span>
                    </div>
                    <p className="text-sm text-slate-400">{u.email || "No email"}</p>
                    <div className="mt-2 flex items-center gap-1 text-xs text-slate-500">
                      <CalendarDays className="h-3.5 w-3.5" />
                      <span>Created: {u.createdAt ? new Date(u.createdAt).toLocaleString() : "—"}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => openEdit(u)}
                      disabled={!canUsersEditAccess}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 disabled:bg-slate-700 disabled:text-slate-400 text-emerald-200 text-sm font-medium"
                    >
                      <PencilLine className="h-4 w-4" />
                      Edit Access
                    </button>
                    <button
                      onClick={() =>
                        openEdit({
                          ...u,
                          active: !u.active,
                        })
                      }
                      disabled={!canUsersDisable}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 disabled:bg-slate-700 disabled:text-slate-400 text-amber-200 text-sm font-medium"
                    >
                      {u.active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                      {u.active ? "Disable" : "Enable"}
                    </button>
                    <button
                      onClick={() => removeUser(u)}
                      disabled={!canUsersDelete}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 disabled:bg-slate-700 disabled:text-slate-400 text-red-200 text-sm font-medium"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold">Edit User</h3>
              <button onClick={closeEdit} className="text-slate-400 hover:text-slate-200">
                ✕
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-slate-300 mb-2">Name</label>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm text-slate-300 mb-2">Email</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <label className="mt-4 flex items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
                className="accent-emerald-500"
              />
              Active user account
            </label>

            <div className="mt-5 bg-slate-800/70 border border-slate-700 rounded-xl p-4">
              <p className="text-sm font-semibold mb-3">Page Access</p>
              <div className="grid sm:grid-cols-2 gap-2 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.dashboard} disabled={!tenantAccessPolicy.pages.dashboard} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, dashboard: e.target.checked } }))} className="accent-emerald-500" />
                  Dashboard
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.record} disabled={!tenantAccessPolicy.pages.record} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, record: e.target.checked } }))} className="accent-emerald-500" />
                  Record
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.recordings} disabled={!tenantAccessPolicy.pages.recordings} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, recordings: e.target.checked } }))} className="accent-emerald-500" />
                  Recordings
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.transcriptions} disabled={!tenantAccessPolicy.pages.transcriptions} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, transcriptions: e.target.checked } }))} className="accent-emerald-500" />
                  Transcriptions
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.sessions} disabled={!tenantAccessPolicy.pages.sessions} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, sessions: e.target.checked } }))} className="accent-emerald-500" />
                  Sessions
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.formating} disabled={!tenantAccessPolicy.pages.formating} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, formating: e.target.checked } }))} className="accent-emerald-500" />
                  Formating
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.support} disabled={!tenantAccessPolicy.pages.support} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, support: e.target.checked } }))} className="accent-emerald-500" />
                  Support
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.profile} disabled={!tenantAccessPolicy.pages.profile} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, profile: e.target.checked } }))} className="accent-emerald-500" />
                  Profile
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.notifications} disabled={!tenantAccessPolicy.pages.notifications} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, notifications: e.target.checked } }))} className="accent-emerald-500" />
                  Notifications
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.users} disabled={!tenantAccessPolicy.pages.users} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, users: e.target.checked } }))} className="accent-emerald-500" />
                  Users
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.pages.audit} disabled={!tenantAccessPolicy.pages.audit} onChange={(e) => updateEditPermissions((p) => ({ ...p, pages: { ...p.pages, audit: e.target.checked } }))} className="accent-emerald-500" />
                  Audit
                </label>
              </div>

              <p className="text-sm font-semibold mt-4 mb-3">Feature Access</p>
              <div className="grid sm:grid-cols-2 gap-2 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.dashboardUploadAudio} disabled={!tenantAccessPolicy.features.dashboardUploadAudio} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, dashboardUploadAudio: e.target.checked } }))} className="accent-emerald-500" />
                  Dashboard: Upload Audio
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.dashboardSelectSavedAudio} disabled={!tenantAccessPolicy.features.dashboardSelectSavedAudio} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, dashboardSelectSavedAudio: e.target.checked } }))} className="accent-emerald-500" />
                  Dashboard: Select Saved Audio
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.dashboardTranscribe} disabled={!tenantAccessPolicy.features.dashboardTranscribe} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, dashboardTranscribe: e.target.checked } }))} className="accent-emerald-500" />
                  Dashboard: Transcribe
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.dashboardEditTranscriptionHistory} disabled={!tenantAccessPolicy.features.dashboardEditTranscriptionHistory} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, dashboardEditTranscriptionHistory: e.target.checked } }))} className="accent-emerald-500" />
                  Dashboard: Edit Transcription History
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.formatingOpenSettings} disabled={!tenantAccessPolicy.features.formatingOpenSettings} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, formatingOpenSettings: e.target.checked } }))} className="accent-emerald-500" />
                  Formating: Open Settings
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.formatingGenerateFinalFormat} disabled={!tenantAccessPolicy.features.formatingGenerateFinalFormat} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, formatingGenerateFinalFormat: e.target.checked } }))} className="accent-emerald-500" />
                  Formating: Generate Final Format
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.usersEditAccess} disabled={!tenantAccessPolicy.features.usersEditAccess} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, usersEditAccess: e.target.checked } }))} className="accent-emerald-500" />
                  Users: Edit Access
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.usersDisable} disabled={!tenantAccessPolicy.features.usersDisable} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, usersDisable: e.target.checked } }))} className="accent-emerald-500" />
                  Users: Disable/Enable
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editPermissions.features.usersDelete} disabled={!tenantAccessPolicy.features.usersDelete} onChange={(e) => updateEditPermissions((p) => ({ ...p, features: { ...p.features, usersDelete: e.target.checked } }))} className="accent-emerald-500" />
                  Users: Delete
                </label>
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row justify-end gap-3">
              <button onClick={closeEdit} className="w-full sm:w-auto px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm font-medium">Cancel</button>
              <button
                onClick={saveUser}
                disabled={saving || (!canUsersEditAccess && !canUsersDisable)}
                className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-600 rounded-lg text-sm font-medium"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
