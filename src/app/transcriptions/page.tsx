"use client";

import { useAuth } from "@/lib/auth-context";
import Navbar from "@/components/Navbar";
import PlainTextEditor from "@/components/ui/PlainTextEditor";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { hasFeatureAccess, hasPageAccess } from "@/lib/permissions";
import {
  ArrowLeft,
  Clipboard,
  Clock3,
  FileAudio,
  FileText,
  History,
  Languages,
  PencilLine,
  Search,
} from "lucide-react";

interface TranscriptionItem {
  id: string;
  fileName: string;
  originalFileName: string | null;
  text: string;
  transcriptionMode?: "BATCH" | "REALTIME";
  sendForFormatting?: boolean;
  realtimeSessionOpen?: boolean;
  duration: number | null;
  language: string | null;
  createdAt: string;
  user: {
    name: string;
    email: string;
  };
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
  metadata: Record<string, any> | null;
  createdAt: string;
}

const TRANSCRIPTIONS_PAGE_SIZE = 12;

export default function TranscriptionsByNamePage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const [transcriptions, setTranscriptions] = useState<TranscriptionItem[]>([]);
  const [loadingTranscriptions, setLoadingTranscriptions] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [editing, setEditing] = useState<TranscriptionItem | null>(null);
  const [editFileName, setEditFileName] = useState("");
  const [editText, setEditText] = useState("");
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState("");

  const [historyTarget, setHistoryTarget] = useState<TranscriptionItem | null>(null);
  const [historyLogs, setHistoryLogs] = useState<AuditLog[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyReverting, setHistoryReverting] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (profile?.role === "SUPERADMIN") {
      router.replace("/superadmin");
      return;
    }
    if (profile && !hasPageAccess(profile.role, profile.permissions, "transcriptions")) {
      router.replace("/dashboard");
    }
  }, [user, profile, loading, router]);

  useEffect(() => {
    if (user && profile) {
      fetchTranscriptions();
    }
  }, [user, profile]);

  const fetchTranscriptions = async () => {
    try {
      setLoadingTranscriptions(true);
      setError("");
      const token = await user?.getIdToken();
      const response = await fetch("/api/transcribe?limit=150", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        const items = data.transcriptions || [];
        setTranscriptions(items);
        if (items.length > 0) {
          setSelectedId((current) => current ?? items[0].id);
        } else {
          setSelectedId(null);
        }
      } else {
        setError("Failed to load transcriptions");
      }
    } catch (err) {
      console.error("Failed to fetch transcriptions:", err);
      setError("Failed to load transcriptions");
    } finally {
      setLoadingTranscriptions(false);
    }
  };

  const filteredTranscriptions = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return transcriptions;
    return transcriptions.filter((item) => {
      const matches =
        (item.fileName || "").toLowerCase().includes(normalized) ||
        (item.originalFileName || "").toLowerCase().includes(normalized) ||
        (item.text || "").toLowerCase().includes(normalized) ||
        (item.language || "").toLowerCase().includes(normalized) ||
        (item.transcriptionMode || "").toLowerCase().includes(normalized) ||
        (item.user?.name || "").toLowerCase().includes(normalized) ||
        (item.user?.email || "").toLowerCase().includes(normalized);

      return matches;
    });
  }, [transcriptions, query]);

  const totalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredTranscriptions.length / TRANSCRIPTIONS_PAGE_SIZE));
  }, [filteredTranscriptions.length]);

  const paginatedTranscriptions = useMemo(() => {
    const start = (currentPage - 1) * TRANSCRIPTIONS_PAGE_SIZE;
    return filteredTranscriptions.slice(start, start + TRANSCRIPTIONS_PAGE_SIZE);
  }, [filteredTranscriptions, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [query]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  useEffect(() => {
    if (filteredTranscriptions.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filteredTranscriptions.some((item) => item.id === selectedId)) {
      setSelectedId(filteredTranscriptions[0].id);
    }
  }, [filteredTranscriptions, selectedId]);

  const selectedTranscription = filteredTranscriptions.find(
    (item) => item.id === selectedId
  );

  const canEditTranscriptions = profile
    ? hasFeatureAccess(
        profile.role,
        profile.permissions,
        "dashboardEditTranscriptionHistory"
      )
    : false;

  const canViewHistory = profile
    ? hasFeatureAccess(
        profile.role,
        profile.permissions,
        "dashboardEditTranscriptionHistory"
      )
    : false;

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const openEdit = (item: TranscriptionItem) => {
    setEditing(item);
    setEditFileName(item.fileName);
    setEditText(item.text);
    setEditError("");
  };

  const handleEditSave = async () => {
    if (!editing || !user) return;
    setEditSubmitting(true);
    setEditError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/transcribe/${editing.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: editFileName,
          text: editText,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setEditError(data.error || "Failed to update transcription");
        return;
      }

      setTranscriptions((prev) =>
        prev.map((item) =>
          item.id === editing.id
            ? {
                ...item,
                fileName: data.transcription.fileName,
                text: data.transcription.text,
              }
            : item
        )
      );
      setEditing(null);
    } catch (err: any) {
      setEditError(err.message || "Failed to update transcription");
    } finally {
      setEditSubmitting(false);
    }
  };

  const openHistory = async (item: TranscriptionItem) => {
    if (!user) return;
    setHistoryTarget(item);
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/audit?targetId=${item.id}&limit=50`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setHistoryLogs(data.logs || []);
      } else {
        const data = await response.json().catch(() => ({}));
        setHistoryError(data.error || "Failed to load history");
      }
    } catch (err: any) {
      setHistoryError(err.message || "Failed to load history");
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleRevert = async (log: AuditLog) => {
    if (!historyTarget || !user) return;
    const previous = log.metadata?.previous;
    if (!previous) return;
    setHistoryReverting(log.id);

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/transcribe/${historyTarget.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: previous.fileName,
          text: previous.text,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setHistoryError(data.error || "Failed to revert transcription");
        return;
      }

      setTranscriptions((prev) =>
        prev.map((entry) =>
          entry.id === historyTarget.id
            ? {
                ...entry,
                fileName: data.transcription.fileName,
                text: data.transcription.text,
              }
            : entry
        )
      );
    } catch (err: any) {
      setHistoryError(err.message || "Failed to revert transcription");
    } finally {
      setHistoryReverting(null);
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
    <div className="min-h-screen bg-white marketing-dashboard-theme pt-24">
      <Navbar />

      <div className="max-w-7xl mx-auto p-4 sm:p-8">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-white inline-flex items-center gap-2">
              <FileText className="h-7 w-7 text-emerald-400" />
              Transcriptions by Audio Name
            </h1>
            <p className="text-slate-400 mt-1">
              Search transcriptions by the audio name used during upload.
            </p>
          </div>
          <button
            onClick={() => router.push("/dashboard")}
            className="inline-flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </button>
        </div>

        <div className="mb-6">
          <div className="relative">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="File name, user, language, mode, or transcript text..."
              className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-4 py-3 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {error && (
          <div className="mb-6 p-4 bg-red-950 border border-red-700 rounded-lg text-red-200">
            {error}
          </div>
        )}

        {loadingTranscriptions ? (
          <div className="flex items-center justify-center p-8">
            <div className="animate-pulse text-emerald-400">Loading transcriptions...</div>
          </div>
        ) : filteredTranscriptions.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
            <p className="text-slate-400">No transcriptions found for that audio name.</p>
          </div>
        ) : (
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1 space-y-3">
              <p className="text-xs text-slate-500">
                Showing {(currentPage - 1) * TRANSCRIPTIONS_PAGE_SIZE + 1}-{(currentPage - 1) * TRANSCRIPTIONS_PAGE_SIZE + paginatedTranscriptions.length} of {filteredTranscriptions.length} filtered transcriptions ({transcriptions.length} total)
              </p>
              {paginatedTranscriptions.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full text-left rounded-2xl border p-4 transition-colors ${
                    item.id === selectedId
                      ? "border-emerald-500/60 bg-emerald-500/10"
                      : "border-slate-800 bg-slate-900 hover:border-slate-700"
                  }`}
                >
                  <p className="text-white font-medium truncate inline-flex items-center gap-2">
                    <FileAudio className="h-4 w-4 text-emerald-400" />
                    {item.fileName}
                  </p>
                  {item.originalFileName && item.originalFileName !== item.fileName && (
                    <p className="text-xs text-slate-500 truncate">
                      Original: {item.originalFileName}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 mt-2">
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </button>
              ))}

              {filteredTranscriptions.length > TRANSCRIPTIONS_PAGE_SIZE && (
                <div className="pt-1 flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">Page {currentPage} of {totalPages}</p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage <= 1}
                      className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed bg-slate-900 text-slate-200 hover:bg-slate-800"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={currentPage >= totalPages}
                      className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed bg-slate-900 text-slate-200 hover:bg-slate-800"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6">
              {selectedTranscription ? (
                <div className="space-y-4">
                  <div>
                    <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Audio Name</p>
                    <p className="text-white font-medium">{selectedTranscription.fileName}</p>
                    {selectedTranscription.originalFileName &&
                      selectedTranscription.originalFileName !== selectedTranscription.fileName && (
                        <p className="text-xs text-slate-500 mt-1">
                          Original: {selectedTranscription.originalFileName}
                        </p>
                      )}
                  </div>

                  <div>
                    <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">
                      Transcribed Text
                    </p>
                    <PlainTextEditor
                      value={selectedTranscription.text}
                      rows={14}
                      className="max-h-96 overflow-y-auto"
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">User</p>
                      <p className="text-slate-200">
                        {selectedTranscription.user.name || selectedTranscription.user.email}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Created</p>
                      <p className="text-slate-200">
                        {new Date(selectedTranscription.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {selectedTranscription.language && (
                      <div>
                        <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Language</p>
                        <p className="text-emerald-400 inline-flex items-center gap-1.5">
                          <Languages className="h-4 w-4" />
                          {selectedTranscription.language.toUpperCase()}
                        </p>
                      </div>
                    )}
                    {selectedTranscription.duration && (
                      <div>
                        <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Duration</p>
                        <p className="text-emerald-400 inline-flex items-center gap-1.5">
                          <Clock3 className="h-4 w-4" />
                          {Math.round(selectedTranscription.duration)}s
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
                    <button
                      onClick={() => copyToClipboard(selectedTranscription.text)}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                    >
                      <Clipboard className="h-4 w-4" />
                      Copy Text
                    </button>
                    {canEditTranscriptions && (
                      <button
                        onClick={() => openEdit(selectedTranscription)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                      >
                        <PencilLine className="h-4 w-4" />
                        Edit Transcription
                      </button>
                    )}
                    {canViewHistory && (
                      <button
                        onClick={() => openHistory(selectedTranscription)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                      >
                        <History className="h-4 w-4" />
                        History
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-slate-400">Select a transcription to view details.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl p-4 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">Edit Transcription</h3>
              <button
                onClick={() => setEditing(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>

            {editError && (
              <div className="mb-4 p-3 bg-red-950 border border-red-700 rounded-lg text-red-200 text-sm">
                {editError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-sm text-slate-300 mb-2">Audio Name</label>
                <input
                  value={editFileName}
                  onChange={(e) => setEditFileName(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-sm text-slate-300 mb-2">Transcribed Text</label>
                <textarea
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  rows={8}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3">
              <button
                onClick={() => setEditing(null)}
                className="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleEditSave}
                disabled={editSubmitting}
                className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
              >
                {editSubmitting ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {historyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl p-4 sm:p-6 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">Edit History</h3>
              <button
                onClick={() => setHistoryTarget(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                ✕
              </button>
            </div>

            {historyError && (
              <div className="mb-4 p-3 bg-red-950 border border-red-700 rounded-lg text-red-200 text-sm">
                {historyError}
              </div>
            )}

            {historyLoading ? (
              <div className="py-10 text-center text-emerald-400">Loading history...</div>
            ) : historyLogs.length === 0 ? (
              <div className="py-10 text-center text-slate-400">No edit history yet.</div>
            ) : (
              <div className="space-y-3">
                {historyLogs.map((log) => (
                  <div
                    key={log.id}
                    className="border border-slate-800 rounded-lg p-4"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm text-emerald-300 font-semibold">
                          {log.action}
                        </p>
                        <p className="text-xs text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                          {log.actor.name || log.actor.email} ({log.actor.role})
                        </p>
                      </div>
                      {log.metadata?.previous && (
                        <button
                          onClick={() => handleRevert(log)}
                          disabled={historyReverting === log.id}
                          className="bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 px-3 py-1 rounded text-xs font-medium transition-colors"
                        >
                          {historyReverting === log.id ? "Reverting..." : "Revert"}
                        </button>
                      )}
                    </div>
                    {log.metadata?.previous && (
                      <div className="mt-3 text-xs text-slate-500">
                        Previous name: {log.metadata.previous.fileName}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
