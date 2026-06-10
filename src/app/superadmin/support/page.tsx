"use client";

import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

type SupportThread = {
  tenantId: string;
  tenantName: string;
  companyEmail: string | null;
  lastMessageAt: string;
  lastPreview: string;
  count: number;
  pendingCount?: number;
};

type SupportMessage = {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string | null;
  messageType: "message" | "task";
  createdAt: string;
  supportStatus?: "pending" | "replied" | null;
  repliedAt?: string | null;
  repliedByName?: string | null;
  replyMessageId?: string | null;
  replyToMessageId?: string | null;
  task?: {
    title: string;
    completed: boolean;
    completedByName?: string | null;
  } | null;
  attachment?: {
    type: "transcription" | "recording" | "link" | "note";
    id?: string | null;
    label?: string | null;
    url?: string | null;
  } | null;
};

type ItemRef = { id: string; label: string };

export default function SuperadminSupportPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [activeTenantId, setActiveTenantId] = useState("");
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [selectedPendingMessageId, setSelectedPendingMessageId] = useState("");

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);

  const [attachmentType, setAttachmentType] = useState<"none" | "transcription" | "recording" | "link" | "note">("none");
  const [attachmentRef, setAttachmentRef] = useState("");
  const [attachmentLabel, setAttachmentLabel] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [transcriptions, setTranscriptions] = useState<ItemRef[]>([]);
  const [recordings, setRecordings] = useState<ItemRef[]>([]);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const activeThread = useMemo(
    () => threads.find((thread) => thread.tenantId === activeTenantId) || null,
    [threads, activeTenantId]
  );

  const pendingMessages = useMemo(
    () =>
      messages.filter(
        (msg) => msg.senderRole !== "SUPERADMIN" && msg.messageType === "message" && msg.supportStatus !== "replied"
      ),
    [messages]
  );

  const selectedPendingMessage = useMemo(
    () => pendingMessages.find((msg) => msg.id === selectedPendingMessageId) || null,
    [pendingMessages, selectedPendingMessageId]
  );

  const fetchThreads = useCallback(async (background = false) => {
    if (!user || !profile || profile.role !== "SUPERADMIN") return;
    if (!background) setLoadingThreads(true);

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/support?all=true", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to load support threads");
      }

      const nextThreads = Array.isArray(data.threads) ? data.threads : [];
      setThreads(nextThreads);
      setActiveTenantId((prev) => {
        if (prev && nextThreads.some((thread: SupportThread) => thread.tenantId === prev)) {
          return prev;
        }
        return nextThreads[0]?.tenantId || "";
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load support threads");
    } finally {
      if (!background) setLoadingThreads(false);
    }
  }, [user, profile]);

  const fetchMessages = useCallback(async (background = false) => {
    if (!user || !profile || profile.role !== "SUPERADMIN") return;
    if (!activeTenantId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }
    if (!background) setLoadingMessages(true);

    try {
      const token = await user.getIdToken();
      const [chatRes, transRes, recRes] = await Promise.all([
        fetch(`/api/support?tenantId=${encodeURIComponent(activeTenantId)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }),
        fetch("/api/transcribe?limit=200", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }),
        fetch("/api/recordings?availableOnly=true", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }),
      ]);

      const chatData = await chatRes.json().catch(() => ({}));
      const transData = await transRes.json().catch(() => ({}));
      const recData = await recRes.json().catch(() => ({}));

      if (!chatRes.ok) {
        throw new Error(chatData.error || "Failed to load support messages");
      }

      setMessages(Array.isArray(chatData.messages) ? chatData.messages : []);
      setSelectedPendingMessageId((prev) => {
        const pending = Array.isArray(chatData.messages)
          ? (chatData.messages as SupportMessage[]).filter(
              (msg) => msg.senderRole !== "SUPERADMIN" && msg.messageType === "message" && msg.supportStatus !== "replied"
            )
          : [];

        if (prev && pending.some((msg) => msg.id === prev)) {
          return prev;
        }
        return pending[0]?.id || "";
      });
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load support messages");
    } finally {
      if (!background) setLoadingMessages(false);
    }
  }, [user, profile, activeTenantId]);

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (profile.role !== "SUPERADMIN") {
      router.replace("/dashboard");
      return;
    }
    void fetchThreads();
  }, [loading, user, profile, router, fetchThreads]);

  useEffect(() => {
    if (!loading && profile?.role === "SUPERADMIN") {
      void fetchMessages();
    }
  }, [loading, profile, fetchMessages]);

  useEffect(() => {
    if (loading || profile?.role !== "SUPERADMIN") return;

    const timer = setInterval(() => {
      void fetchThreads(true);
      void fetchMessages(true);
    }, 12000);

    return () => clearInterval(timer);
  }, [loading, profile, fetchThreads, fetchMessages]);

  const sendReply = async () => {
    if (!user || !activeTenantId || !selectedPendingMessageId) return;

    setSending(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const attachment =
        attachmentType === "none"
          ? null
          : {
              type: attachmentType,
              id:
                attachmentType === "transcription" || attachmentType === "recording"
                  ? attachmentRef || null
                  : null,
              label: attachmentLabel || null,
              url: attachmentType === "link" ? attachmentUrl || null : null,
            };

      const response = await fetch("/api/support", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tenantId: activeTenantId,
          text: text.trim(),
          replyToMessageId: selectedPendingMessageId,
          attachment,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to send reply");
      }

      setText("");
      setAttachmentType("none");
      setAttachmentRef("");
      setAttachmentLabel("");
      setAttachmentUrl("");
      setSuccess("Reply sent. The support request has been marked as replied and removed from pending.");
      await fetchMessages(true);
      await fetchThreads(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reply");
    } finally {
      setSending(false);
    }
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-700">
        Loading...
      </div>
    );
  }

  if (profile.role !== "SUPERADMIN") {
    return null;
  }

  return (
    <div className="support-theme p-4 sm:p-8 space-y-5 bg-white min-h-screen text-slate-900">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
        <h1 className="text-2xl sm:text-3xl font-bold">Support Center</h1>
        <p className="text-slate-600 mt-1 text-sm">
          View all support requests raised by companies and send replies to users/admins.
        </p>
      </section>

      {error && <div className="rounded-lg border border-red-500/40 bg-red-900/40 p-3 text-sm text-red-200">{error}</div>}
      {success && <div className="rounded-lg border border-emerald-500/40 bg-emerald-900/40 p-3 text-sm text-emerald-200">{success}</div>}

      <section className="grid lg:grid-cols-12 gap-5">
        <aside className="lg:col-span-4 rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h3 className="font-semibold mb-3">All Support Threads</h3>
          <div className="space-y-2 max-h-[620px] overflow-y-auto pr-1">
            {loadingThreads ? (
              <p className="text-sm text-emerald-400">Loading support threads...</p>
            ) : threads.length === 0 ? (
              <p className="text-sm text-slate-500">No support requests raised yet.</p>
            ) : (
              threads.map((thread) => (
                <button
                  key={thread.tenantId}
                  type="button"
                  onClick={() => setActiveTenantId(thread.tenantId)}
                  className={`w-full text-left rounded-lg border p-3 transition-colors ${
                    activeTenantId === thread.tenantId
                      ? "border-violet-500/60 bg-violet-600/10"
                      : "border-slate-700 bg-slate-800/50 hover:border-slate-600"
                  }`}
                >
                  <p className="text-sm font-medium">{thread.tenantName}</p>
                  <p className="text-xs text-slate-400 mt-1 truncate">{thread.companyEmail || "No company email"}</p>
                  <p className="text-xs text-slate-500 mt-1 truncate">{thread.lastPreview}</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {thread.count} messages • {thread.lastMessageAt ? new Date(thread.lastMessageAt).toLocaleString() : ""}
                  </p>
                  <p className="text-[11px] text-amber-300 mt-1">Pending: {thread.pendingCount || 0}</p>
                </button>
              ))
            )}
          </div>
        </aside>

        <div className="lg:col-span-8 rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h3 className="font-semibold mb-3">
            Messages {activeThread ? `• ${activeThread.tenantName}` : ""}
          </h3>

          <div className="mb-4 rounded-xl border border-slate-700 bg-slate-800/60 p-3">
            <p className="text-sm font-semibold text-slate-200 mb-2">Pending Support Requests</p>
            {!activeTenantId ? (
              <p className="text-xs text-slate-500">Select a company to view pending requests.</p>
            ) : pendingMessages.length === 0 ? (
              <p className="text-xs text-emerald-300">No pending support requests in this thread.</p>
            ) : (
              <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                {pendingMessages.map((msg) => (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => setSelectedPendingMessageId(msg.id)}
                    className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition-colors ${
                      selectedPendingMessageId === msg.id
                        ? "border-violet-500/60 bg-violet-600/10"
                        : "border-slate-700 bg-slate-900/50 hover:border-slate-600"
                    }`}
                  >
                    <p className="text-slate-200 truncate">{msg.text || "(No text)"}</p>
                    <p className="text-slate-500 mt-1">{msg.senderName} • {new Date(msg.createdAt).toLocaleString()}</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1 mb-4">
            {!activeTenantId ? (
              <p className="text-sm text-slate-400">Select a support thread to view messages.</p>
            ) : loadingMessages ? (
              <p className="text-sm text-emerald-400">Loading messages...</p>
            ) : messages.length === 0 ? (
              <p className="text-sm text-slate-400">No messages yet for this company.</p>
            ) : (
              messages.map((msg) => {
                const mine = msg.senderId === profile.uid;

                return (
                  <div key={msg.id} className={`rounded-xl border p-3 ${mine ? "border-violet-500/40 bg-violet-600/10" : "border-slate-700 bg-slate-800/50"}`}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold">
                          {msg.senderName} {msg.senderRole === "SUPERADMIN" ? "(Support)" : `(${msg.senderRole})`}
                        </p>
                        {msg.senderRole !== "SUPERADMIN" && (
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-full border ${
                              msg.supportStatus === "replied"
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                            }`}
                          >
                            {msg.supportStatus === "replied" ? "Replied" : "Pending"}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">{new Date(msg.createdAt).toLocaleString()}</p>
                    </div>

                    {msg.senderRole !== "SUPERADMIN" && msg.supportStatus === "replied" && msg.repliedByName && (
                      <p className="text-xs text-emerald-300 mb-1">Replied by {msg.repliedByName}</p>
                    )}

                    {msg.messageType === "task" && msg.task ? (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-600/10 p-2.5 mb-2">
                        <p className="text-xs uppercase tracking-wide text-amber-200">Task</p>
                        <p className="text-sm mt-1">{msg.task.title}</p>
                        {msg.task.completed ? (
                          <p className="text-xs text-emerald-300 mt-1">Completed by {msg.task.completedByName || "user"}</p>
                        ) : (
                          <p className="text-xs text-amber-200 mt-1">Pending</p>
                        )}
                      </div>
                    ) : null}

                    {msg.text && <p className="text-sm whitespace-pre-wrap">{msg.text}</p>}

                    {msg.attachment?.type && (
                      <div className="mt-2 rounded-md border border-slate-700 bg-slate-900/60 p-2 text-xs text-slate-300">
                        <p className="font-medium">Attachment: {msg.attachment.type}</p>
                        {msg.attachment.label && <p className="mt-0.5">{msg.attachment.label}</p>}
                        {msg.attachment.id && <p className="text-slate-400">Ref: {msg.attachment.id}</p>}
                        {msg.attachment.url && (
                          <a href={msg.attachment.url} target="_blank" className="text-violet-300 hover:underline" rel="noreferrer">
                            Open link
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="rounded-xl border border-slate-700 bg-slate-800/60 p-3 space-y-3">
            <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300">
              {selectedPendingMessage ? (
                <>
                  Replying to: <span className="text-white">{selectedPendingMessage.senderName}</span> — {selectedPendingMessage.text || "(No text)"}
                </>
              ) : (
                "Select a pending support message above before sending a reply."
              )}
            </div>

            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              placeholder="Type your support reply to this company..."
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
            />

            <div className="grid sm:grid-cols-3 gap-2">
              <select
                value={attachmentType}
                onChange={(e) => {
                  setAttachmentType(e.target.value as "none" | "transcription" | "recording" | "link" | "note");
                  setAttachmentRef("");
                }}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
              >
                <option value="none">No attachment</option>
                <option value="transcription">Attach transcription</option>
                <option value="recording">Attach recording</option>
                <option value="link">Attach link</option>
                <option value="note">Attach note reference</option>
              </select>

              {(attachmentType === "transcription" || attachmentType === "recording") && (
                <select
                  value={attachmentRef}
                  onChange={(e) => setAttachmentRef(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm sm:col-span-2"
                >
                  <option value="">Select item</option>
                  {(attachmentType === "transcription" ? transcriptions : recordings).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              )}

              {attachmentType === "link" && (
                <input
                  value={attachmentUrl}
                  onChange={(e) => setAttachmentUrl(e.target.value)}
                  placeholder="https://..."
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm sm:col-span-2"
                />
              )}

              {attachmentType !== "none" && (
                <input
                  value={attachmentLabel}
                  onChange={(e) => setAttachmentLabel(e.target.value)}
                  placeholder="Attachment label (optional)"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm sm:col-span-3"
                />
              )}
            </div>

            <div className="flex justify-end">
              <button
                onClick={sendReply}
                disabled={sending || !activeTenantId || !selectedPendingMessageId}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:bg-slate-400 text-white text-sm font-semibold"
              >
                {sending ? "Sending..." : "Send Reply"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <style jsx global>{`
        .support-theme .bg-slate-900 {
          background-color: #ffffff !important;
        }

        .support-theme .bg-slate-900\/60,
        .support-theme .bg-slate-800,
        .support-theme .bg-slate-800\/60,
        .support-theme .bg-slate-800\/50 {
          background-color: #f8fafc !important;
        }

        .support-theme .border-slate-800,
        .support-theme .border-slate-700,
        .support-theme .border-slate-600 {
          border-color: #e2e8f0 !important;
        }

        .support-theme .text-white,
        .support-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .support-theme .text-slate-200,
        .support-theme .text-slate-300,
        .support-theme .text-slate-400 {
          color: #475569 !important;
        }

        .support-theme .text-slate-500,
        .support-theme .placeholder\:text-slate-500::placeholder {
          color: #64748b !important;
        }

        .support-theme .text-violet-300 {
          color: #5b21b6 !important;
        }

        .support-theme .text-emerald-300,
        .support-theme .text-emerald-200 {
          color: #047857 !important;
        }

        .support-theme .text-amber-300,
        .support-theme .text-amber-200 {
          color: #92400e !important;
        }

        .support-theme .text-red-200 {
          color: #b91c1c !important;
        }

        .support-theme .bg-violet-600\/10,
        .support-theme .bg-violet-500\/15 {
          background-color: #f5f3ff !important;
        }

        .support-theme .border-violet-500\/60,
        .support-theme .border-violet-500\/40 {
          border-color: #c4b5fd !important;
        }

        .support-theme .bg-emerald-500\/10,
        .support-theme .bg-emerald-900\/40 {
          background-color: #ecfdf5 !important;
        }

        .support-theme .bg-red-500\/10,
        .support-theme .bg-red-900\/40 {
          background-color: #fef2f2 !important;
        }

        .support-theme .bg-amber-500\/10,
        .support-theme .bg-amber-600\/10 {
          background-color: #fffbeb !important;
        }

        .support-theme .border-emerald-500\/40,
        .support-theme .border-emerald-500\/30 {
          border-color: #a7f3d0 !important;
        }

        .support-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .support-theme .border-amber-500\/40,
        .support-theme .border-amber-500\/30 {
          border-color: #fde68a !important;
        }

        .support-theme input,
        .support-theme select,
        .support-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .support-theme input::placeholder,
        .support-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .support-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .support-theme input:-webkit-autofill,
        .support-theme input:-webkit-autofill:hover,
        .support-theme input:-webkit-autofill:focus,
        .support-theme textarea:-webkit-autofill,
        .support-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }

        .support-theme button.bg-white,
        .support-theme button.bg-slate-50,
        .support-theme button.bg-slate-100 {
          border: 1px solid #0f172a !important;
        }
      `}</style>
    </div>
  );
}
