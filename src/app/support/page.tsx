"use client";

import Navbar from "@/components/Navbar";
import { useAuth } from "@/lib/auth-context";
import { hasPageAccess } from "@/lib/permissions";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Headset,
  Link as LinkIcon,
  MessageSquare,
  Mic,
  RefreshCw,
  Send,
  Users,
} from "lucide-react";

type Participant = {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  support: boolean;
};

type SupportMessage = {
  id: string;
  tenantId: string;
  senderId: string;
  senderName: string;
  senderEmail: string | null;
  senderRole: string;
  text: string | null;
  messageType: "message" | "task";
  supportStatus?: "pending" | "replied" | null;
  repliedAt?: string | null;
  repliedByName?: string | null;
  attachment?: {
    type: "transcription" | "recording" | "link" | "note";
    id?: string | null;
    label?: string | null;
    url?: string | null;
  } | null;
  task?: {
    title: string;
    completed: boolean;
    completedAt: string | null;
    completedBy: string | null;
    completedByName?: string | null;
  } | null;
  createdAt: string;
};

type ItemRef = { id: string; label: string };
type SupportThread = {
  tenantId: string;
  tenantName: string;
  companyEmail: string | null;
  lastMessageAt: string;
  lastPreview: string;
  count: number;
};

export default function SupportPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [activeTenantId, setActiveTenantId] = useState("");
  const [transcriptions, setTranscriptions] = useState<ItemRef[]>([]);
  const [recordings, setRecordings] = useState<ItemRef[]>([]);

  const [loadingData, setLoadingData] = useState(true);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState("");
  const [attachmentType, setAttachmentType] = useState<"none" | "transcription" | "recording" | "link" | "note">("none");
  const [attachmentRef, setAttachmentRef] = useState("");
  const [attachmentLabel, setAttachmentLabel] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fetchAll = useCallback(async (options?: { background?: boolean }) => {
    if (!user || !profile) return;
    const background = options?.background === true;
    if (!background) {
      setLoadingData(true);
    }
    setError("");

    try {
      const token = await user.getIdToken();
      const activeTenant =
        profile.role === "SUPERADMIN" ? activeTenantId.trim() : profile.tenantId || "";

      if (profile.role === "SUPERADMIN" && !activeTenant) {
        setParticipants([]);
        setMessages([]);
        return;
      }

      const [chatRes, transRes, recRes] = await Promise.all([
        fetch(
          profile.role === "SUPERADMIN"
            ? `/api/support?tenantId=${encodeURIComponent(activeTenant)}`
            : "/api/support",
          { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
        ),
        fetch("/api/transcribe?limit=200", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }),
        fetch("/api/recordings?availableOnly=true", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }),
      ]);

      const chatData = await chatRes.json().catch(() => ({}));
      const transData = await transRes.json().catch(() => ({}));
      const recData = await recRes.json().catch(() => ({}));

      if (!chatRes.ok && !(profile.role === "SUPERADMIN" && !activeTenant)) {
        throw new Error(chatData.error || "Failed to load support chat");
      }

      setParticipants(Array.isArray(chatData.participants) ? chatData.participants : []);
      setMessages(Array.isArray(chatData.messages) ? chatData.messages : []);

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
      setError(err instanceof Error ? err.message : "Failed to load support data");
    } finally {
      if (!background) {
        setLoadingData(false);
      }
    }
  }, [user, profile, activeTenantId]);

  const fetchThreads = useCallback(async () => {
    if (!user || !profile || profile.role !== "SUPERADMIN") return;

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

      const list = Array.isArray(data.threads) ? data.threads : [];
      setThreads(list);
      if (!activeTenantId && list.length > 0) {
        setActiveTenantId(list[0].tenantId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load support threads");
    }
  }, [user, profile, activeTenantId]);

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }

    if (!hasPageAccess(profile.role, profile.permissions, "support")) {
      router.replace("/dashboard");
      return;
    }

    if (profile.role === "SUPERADMIN") {
      void fetchThreads();
    }
    void fetchAll();
    const timer = setInterval(() => {
      if (profile.role === "SUPERADMIN") {
        void fetchThreads();
      }
      void fetchAll({ background: true });
    }, 12000);

    return () => clearInterval(timer);
  }, [fetchAll, fetchThreads, loading, profile, router, user]);

  const visibleParticipants = useMemo(
    () =>
      participants.filter((p) => {
        if (p.support) return true;
        return !!p.email;
      }),
    [participants]
  );

  const sendMessage = async () => {
    if (!user || !profile) return;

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
          tenantId: profile.role === "SUPERADMIN" ? activeTenantId : undefined,
          text: text.trim(),
          attachment,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to send message");
      }

      setText("");
      setAttachmentType("none");
      setAttachmentRef("");
      setAttachmentLabel("");
      setAttachmentUrl("");
      setSuccess("Message sent successfully.");
      await fetchAll({ background: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSending(false);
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
      <main className="max-w-7xl mx-auto p-4 sm:p-8 space-y-5">
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
          <h1 className="text-2xl sm:text-3xl font-bold inline-flex items-center gap-2"><Headset className="h-7 w-7 text-emerald-500" />Support Chat</h1>
          <p className="text-slate-400 mt-1 text-sm">
            Support channel is between company users and superadmin support only.
          </p>
        </section>

        {error && <div className="rounded-lg border border-red-500/40 bg-red-900/40 p-3 text-sm text-red-200">{error}</div>}
        {success && <div className="rounded-lg border border-emerald-500/40 bg-emerald-900/40 p-3 text-sm text-emerald-200">{success}</div>}

        <section className="grid lg:grid-cols-12 gap-5">
          <aside className="lg:col-span-4 rounded-2xl border border-slate-800 bg-slate-900 p-4">
            {profile.role === "SUPERADMIN" ? (
              <>
                <h3 className="font-semibold mb-3">All Support Threads</h3>
                <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                  {threads.map((thread) => (
                    <button
                      key={thread.tenantId}
                      type="button"
                      onClick={() => setActiveTenantId(thread.tenantId)}
                      className={`w-full text-left rounded-lg border p-3 transition-colors ${
                        activeTenantId === thread.tenantId
                          ? "border-emerald-500/60 bg-emerald-600/10"
                          : "border-slate-700 bg-slate-800/50 hover:border-slate-600"
                      }`}
                    >
                      <p className="text-sm font-medium">{thread.tenantName}</p>
                      <p className="text-xs text-slate-400 mt-1 truncate">{thread.companyEmail || "No company email"}</p>
                      <p className="text-xs text-slate-500 mt-1 truncate">{thread.lastPreview}</p>
                    </button>
                  ))}
                  {threads.length === 0 && <p className="text-sm text-slate-500">No support threads yet.</p>}
                </div>
              </>
            ) : (
              <>
                <h3 className="font-semibold mb-3 inline-flex items-center gap-2"><Users className="h-4 w-4 text-emerald-500" />Support Team</h3>
                <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                  {visibleParticipants.map((p) => (
                    <div key={p.id} className="rounded-lg border border-slate-700 bg-slate-800/50 p-3">
                      <p className="text-sm font-medium">{p.name || p.email || "Unknown"}</p>
                      <p className="text-xs text-slate-400 mt-1">Support (Superadmin)</p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">{p.email || "—"}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </aside>

          <div className="lg:col-span-8 rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="font-semibold mb-3 inline-flex items-center gap-2"><MessageSquare className="h-4 w-4 text-emerald-500" />Messages</h3>

            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1 mb-4">
              {loadingData ? (
                <p className="text-sm text-emerald-400">Loading messages...</p>
              ) : messages.length === 0 ? (
                <p className="text-sm text-slate-400">No messages yet. Start the conversation.</p>
              ) : (
                messages.map((msg) => {
                  const mine = msg.senderId === profile.uid;
                  return (
                    <div key={msg.id} className={`rounded-xl border p-3 ${mine ? "border-emerald-500/40 bg-emerald-600/10" : "border-slate-700 bg-slate-800/50"}`}>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold">
                            {msg.senderName} {msg.senderRole === "SUPERADMIN" ? "(Support)" : ""}
                          </p>
                          {msg.senderRole !== "SUPERADMIN" && (
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full border ${
                                msg.supportStatus === "replied"
                                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                  : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                              }`}
                            >
                              {msg.supportStatus === "replied" ? "Replied" : "Pending Reply"}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">{new Date(msg.createdAt).toLocaleString()}</p>
                      </div>

                      {msg.senderRole !== "SUPERADMIN" && msg.supportStatus === "replied" && msg.repliedByName && (
                        <p className="text-xs text-emerald-300 mb-1">Reply sent by {msg.repliedByName}</p>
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
                            <a href={msg.attachment.url} target="_blank" className="inline-flex items-center gap-1 text-emerald-400 hover:underline" rel="noreferrer">
                              <LinkIcon className="h-3.5 w-3.5" />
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
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                placeholder="Write your message to company users/support..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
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
                  <div className="sm:col-span-3 text-[11px] text-slate-500 inline-flex items-center gap-1.5">
                    <Mic className="h-3.5 w-3.5" />
                    Choose a source item and optionally add a label.
                  </div>
                )}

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
                  onClick={sendMessage}
                  disabled={sending}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-sm font-semibold"
                >
                  {sending ? <><RefreshCw className="h-4 w-4 animate-spin" /><span>Sending...</span></> : <><Send className="h-4 w-4" /><span>Send</span></>}
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
