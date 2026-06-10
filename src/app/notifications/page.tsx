"use client";

import Navbar from "@/components/Navbar";
import { useAuth } from "@/lib/auth-context";
import { hasPageAccess } from "@/lib/permissions";
import {
  Bell,
  CheckCheck,
  Send,
  CircleAlert,
  CheckCircle2,
  ClipboardCheck,
  Mic,
  FileText,
  Link2,
  ExternalLink,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type AssignableUser = {
  id: string;
  name: string | null;
  email: string | null;
};

type NotificationItem = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
  referenceId?: string;
  senderName?: string;
  senderRole?: string;
  task?: {
    title: string;
    description?: string | null;
    status: "pending" | "accepted" | "completed";
    acceptedAt?: string | null;
    acceptedBy?: string | null;
    acceptedByName?: string | null;
    completedAt?: string | null;
    completedBy?: string | null;
    completedByName?: string | null;
    attachment?: {
      type: "transcription" | "recording" | "file" | "link" | "note";
      id?: string | null;
      label?: string | null;
      url?: string | null;
      note?: string | null;
    } | null;
  } | null;
};

type ItemRef = { id: string; label: string };

export default function NotificationsPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [sending, setSending] = useState(false);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);

  const [title, setTitle] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [sendAsTask, setSendAsTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [superadminTenantId, setSuperadminTenantId] = useState("");
  const [attachmentType, setAttachmentType] = useState<"none" | "transcription" | "recording" | "file" | "link" | "note">("none");
  const [attachmentRef, setAttachmentRef] = useState("");
  const [attachmentLabel, setAttachmentLabel] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [attachmentNote, setAttachmentNote] = useState("");
  const [transcriptions, setTranscriptions] = useState<ItemRef[]>([]);
  const [recordings, setRecordings] = useState<ItemRef[]>([]);

  const fetchNotifications = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/notifications", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to fetch notifications");
      }
      setItems(Array.isArray(data.notifications) ? data.notifications : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch notifications");
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (!hasPageAccess(profile.role, profile.permissions, "notifications")) {
      router.replace("/dashboard");
      return;
    }
    void fetchNotifications();
  }, [fetchNotifications, loading, profile, router, user]);

  useEffect(() => {
    const fetchAssignableUsers = async () => {
      if (!user || !profile) return;
      if (profile.role !== "ADMIN" && profile.role !== "SUPERADMIN") return;

      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/tenants/users?includeUsers=true", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return;
        const users = Array.isArray(data.users)
          ? data.users.map((u: { id: string; name: string | null; email: string | null }) => ({
              id: u.id,
              name: u.name,
              email: u.email,
            }))
          : [];
        setAssignableUsers(users);
      } catch {
        // Ignore and keep UI usable
      }
    };

    void fetchAssignableUsers();
  }, [user, profile]);

  useEffect(() => {
    const fetchTaskAttachmentRefs = async () => {
      if (!user || !profile) return;
      if (profile.role !== "ADMIN" && profile.role !== "SUPERADMIN") return;

      try {
        const token = await user.getIdToken();
        const [transRes, recRes] = await Promise.all([
          fetch("/api/transcribe?limit=200", {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }),
          fetch("/api/recordings?availableOnly=true", {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }),
        ]);

        const transData = await transRes.json().catch(() => ({}));
        const recData = await recRes.json().catch(() => ({}));

        setTranscriptions(
          Array.isArray(transData.transcriptions)
            ? transData.transcriptions.map((t: { id: string; fileName?: string; originalFileName?: string }) => ({
                id: t.id,
                label: t.fileName || t.originalFileName || t.id,
              }))
            : []
        );

        setRecordings(
          Array.isArray(recData.recordings)
            ? recData.recordings.map((r: { id: string; fileName?: string }) => ({
                id: r.id,
                label: r.fileName || r.id,
              }))
            : []
        );
      } catch {
        // keep page usable
      }
    };

    void fetchTaskAttachmentRefs();
  }, [user, profile]);

  const markAllRead = async () => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ markAll: true }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to mark all read");
      }
      await fetchNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update notifications");
    }
  };

  const sendNotification = async () => {
    if (!user || !profile) return;
    setError("");
    setSuccess("");
    setSending(true);

    try {
      const token = await user.getIdToken();
      const attachment =
        sendAsTask && attachmentType !== "none"
          ? {
              type: attachmentType,
              id:
                attachmentType === "transcription" || attachmentType === "recording"
                  ? attachmentRef || null
                  : null,
              label: attachmentLabel || null,
              url:
                attachmentType === "link" || attachmentType === "file"
                  ? attachmentUrl || null
                  : null,
              note: attachmentType === "note" ? attachmentNote || null : null,
            }
          : null;

      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tenantId: profile.role === "SUPERADMIN" ? superadminTenantId.trim() || null : undefined,
          title: title.trim(),
          body: bodyText.trim(),
          sendAsTask,
          taskTitle: taskTitle.trim(),
          recipientUserIds: selectedUserIds,
          attachment,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to send notification");
      }

      setSuccess(data.message || "Notification sent");
      setTitle("");
      setBodyText("");
      setTaskTitle("");
      setSendAsTask(false);
      setSelectedUserIds([]);
      setAttachmentType("none");
      setAttachmentRef("");
      setAttachmentLabel("");
      setAttachmentUrl("");
      setAttachmentNote("");
      await fetchNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send notification");
    } finally {
      setSending(false);
    }
  };

  const acceptTask = async (notificationId: string) => {
    if (!user) return;
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ acceptTaskId: notificationId }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to accept task");
      }

      setSuccess("Task accepted.");
      await fetchNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to accept task");
    }
  };

  const completeTask = async (notificationId: string) => {
    if (!user) return;
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ completeTaskId: notificationId }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to complete task");
      }

      setSuccess("Task marked as completed.");
      await fetchNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to complete task");
    }
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen marketing-dashboard-theme flex items-center justify-center text-emerald-700 font-medium">
        Loading notifications...
      </div>
    );
  }

  return (
    <div className="min-h-screen marketing-dashboard-theme text-slate-900">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 pb-10 pt-24 sm:px-6 lg:px-8">
        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 flex items-center gap-2">
              <Bell className="h-7 w-7 text-emerald-600" />
              Notification Center
            </h1>
            <p className="text-sm text-slate-600 mt-1">Support chat alerts, tasks, and updates</p>
          </div>
          <button
            onClick={markAllRead}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            <CheckCheck className="h-4 w-4" />
            Mark all read
          </button>
        </section>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex items-start gap-2">
            <CircleAlert className="mt-0.5 h-4 w-4" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4" />
            <span>{success}</span>
          </div>
        )}

        {(profile.role === "ADMIN" || profile.role === "SUPERADMIN") && (
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 space-y-4">
            <h3 className="font-semibold text-slate-900 flex items-center gap-2">
              <Send className="h-4 w-4 text-emerald-600" />
              Send Notification
            </h3>
            <p className="text-xs text-slate-600">
              Send announcements or task notifications directly to company users.
            </p>

            {profile.role === "SUPERADMIN" && (
              <input
                value={superadminTenantId}
                onChange={(e) => setSuperadminTenantId(e.target.value)}
                placeholder="Target tenant id"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100"
              />
            )}

            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Notification title"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100"
            />

            <textarea
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              rows={3}
              placeholder="Write details here..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100"
            />

            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={sendAsTask}
                onChange={(e) => setSendAsTask(e.target.checked)}
                className="accent-emerald-600"
              />
              Send as task notification
            </label>

            {sendAsTask && (
              <div className="space-y-3 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-3 sm:p-4">
                <input
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Task title"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100"
                />

                <div className="grid sm:grid-cols-3 gap-2">
                  <select
                    value={attachmentType}
                    onChange={(e) => {
                      setAttachmentType(e.target.value as "none" | "transcription" | "recording" | "file" | "link" | "note");
                      setAttachmentRef("");
                      setAttachmentUrl("");
                      setAttachmentNote("");
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100"
                  >
                    <option value="none">No attachment</option>
                    <option value="transcription">Attach transcription</option>
                    <option value="recording">Attach recording</option>
                    <option value="file">Attach file link</option>
                    <option value="link">Attach link</option>
                    <option value="note">Attach note</option>
                  </select>

                  {(attachmentType === "transcription" || attachmentType === "recording") && (
                    <select
                      value={attachmentRef}
                      onChange={(e) => setAttachmentRef(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 sm:col-span-2"
                    >
                      <option value="">Select item</option>
                      {(attachmentType === "transcription" ? transcriptions : recordings).map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {(attachmentType === "file" || attachmentType === "link") && (
                    <input
                      value={attachmentUrl}
                      onChange={(e) => setAttachmentUrl(e.target.value)}
                      placeholder={attachmentType === "file" ? "File URL" : "https://..."}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 sm:col-span-2"
                    />
                  )}

                  {attachmentType === "note" && (
                    <input
                      value={attachmentNote}
                      onChange={(e) => setAttachmentNote(e.target.value)}
                      placeholder="Note details"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 sm:col-span-2"
                    />
                  )}

                  {attachmentType !== "none" && (
                    <input
                      value={attachmentLabel}
                      onChange={(e) => setAttachmentLabel(e.target.value)}
                      placeholder="Attachment label (optional)"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 sm:col-span-3"
                    />
                  )}
                </div>
              </div>
            )}

            {assignableUsers.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
                <p className="text-xs text-slate-600 mb-2">Assign to specific users (optional)</p>
                <div className="grid sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                  {assignableUsers.map((u) => {
                    const selected = selectedUserIds.includes(u.id);
                    return (
                      <label key={u.id} className="flex items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(e) => {
                            setSelectedUserIds((prev) =>
                              e.target.checked ? [...prev, u.id] : prev.filter((id) => id !== u.id)
                            );
                          }}
                          className="accent-emerald-600"
                        />
                        <span>{u.name || u.email || "User"}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                onClick={sendNotification}
                disabled={sending}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:bg-slate-300 disabled:text-slate-500"
              >
                <Send className="h-4 w-4" />
                {sending ? "Sending..." : "Send Notification"}
              </button>
            </div>
          </section>
        )}

        <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          {loadingData ? (
            <p className="text-emerald-700 text-sm">Loading notifications...</p>
          ) : items.length === 0 ? (
            <p className="text-slate-600 text-sm">No notifications yet.</p>
          ) : (
            <div className="space-y-2">
              {items.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-lg border p-3 ${
                    item.read ? "border-slate-200 bg-white" : "border-emerald-200 bg-emerald-50/70"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                      <p className="text-sm text-slate-700 mt-1 whitespace-pre-wrap">{item.body}</p>
                      {item.task && (
                        <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                          <p className="text-xs uppercase tracking-wide text-amber-700 flex items-center gap-1.5">
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            Task
                          </p>
                          <p className="text-sm mt-1 text-slate-900 font-medium">{item.task.title}</p>
                          {item.task.description && (
                            <p className="text-xs text-slate-700 mt-1 whitespace-pre-wrap">{item.task.description}</p>
                          )}

                          {item.task.attachment?.type && (
                            <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700">
                              <p className="font-medium flex items-center gap-1.5">
                                {item.task.attachment.type === "recording" && <Mic className="h-3.5 w-3.5 text-emerald-600" />}
                                {item.task.attachment.type === "transcription" && <FileText className="h-3.5 w-3.5 text-emerald-600" />}
                                {(item.task.attachment.type === "file" || item.task.attachment.type === "link") && <Link2 className="h-3.5 w-3.5 text-emerald-600" />}
                                Attachment: {item.task.attachment.type}
                              </p>
                              {item.task.attachment.label && <p className="mt-0.5">{item.task.attachment.label}</p>}
                              {item.task.attachment.id && <p className="text-slate-500">Ref: {item.task.attachment.id}</p>}
                              {item.task.attachment.note && <p className="text-slate-700 mt-1">{item.task.attachment.note}</p>}
                              {item.task.attachment.url && (
                                <a
                                  href={item.task.attachment.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 mt-1 text-emerald-700 hover:underline"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  Open attachment
                                </a>
                              )}
                            </div>
                          )}

                          {item.task.status === "completed" ? (
                            <p className="text-xs text-emerald-700 mt-2">
                              Completed by {item.task.completedByName || "user"}
                            </p>
                          ) : item.task.status === "accepted" ? (
                            <div className="mt-2 flex items-center gap-2 flex-wrap">
                              <p className="text-xs text-emerald-700">
                                Accepted by {item.task.acceptedByName || "user"}
                              </p>
                              {profile.role !== "SUPERADMIN" && (
                                <button
                                  onClick={() => completeTask(item.id)}
                                  className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
                                >
                                  Mark Complete
                                </button>
                              )}
                            </div>
                          ) : (
                            profile.role !== "SUPERADMIN" && (
                              <button
                                onClick={() => acceptTask(item.id)}
                                className="mt-2 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
                              >
                                Accept Task
                              </button>
                            )
                          )}
                        </div>
                      )}
                      <p className="text-[11px] text-slate-500 mt-1">{new Date(item.createdAt).toLocaleString()}</p>
                    </div>
                    {!item.read && <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">new</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
