"use client";

import { useAuth } from "@/lib/auth-context";
import Navbar from "@/components/Navbar";
import PlainTextEditor from "@/components/ui/PlainTextEditor";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useMemo } from "react";
import { hasPageAccess } from "@/lib/permissions";
import {
  AudioLines,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Clock3,
  Database,
  FileAudio,
  Mic,
  RefreshCw,
  Search,
} from "lucide-react";

interface Recording {
  id: string;
  fileName: string;
  storagePath?: string;
  downloadUrl?: string;
  playbackUrl?: string | null;
  mimeType: string | null;
  fileSize: number | null;
  duration: number | null;
  userId: string;
  userEmail: string | null;
  userName: string | null;
  tenantId: string;
  transcribed: boolean;
  transcriptionId: string | null;
  transcriptionText: string | null;
  transcriptionFileName: string | null;
  transcriptionLanguage: string | null;
  transcriptionDuration: number | null;
  transcriberName: string | null;
  transcriberEmail: string | null;
  transcribedAt: string | null;
  source?: string | null;
  sessionId?: string | null;
  sessionName?: string | null;
  createdAt: string;
}

const RECORDINGS_PAGE_SIZE = 12;

const formatDuration = (seconds: number) => {
  const rounded = Math.max(0, Math.round(seconds));
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

const extensionToMime: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  opus: "audio/ogg",
};

const inferMimeFromFileName = (fileName?: string | null) => {
  if (!fileName) return null;
  const match = /\.([a-zA-Z0-9]+)$/.exec(fileName.trim());
  if (!match) return null;
  return extensionToMime[match[1].toLowerCase()] || null;
};

const normalizeAudioBlob = (
  blob: Blob,
  mimeHint?: string | null,
  fileNameHint?: string | null
) => {
  const candidate =
    (mimeHint || "").trim() ||
    inferMimeFromFileName(fileNameHint) ||
    inferMimeFromFileName(typeof fileNameHint === "string" ? fileNameHint.split("?")[0] : null) ||
    "audio/mpeg";

  const blobType = (blob.type || "").trim().toLowerCase();
  const hasUsableType = blobType.startsWith("audio/") && blobType !== "audio/octet-stream";

  if (hasUsableType) {
    return blob;
  }

  return new Blob([blob], { type: candidate });
};

function UniversalAudioPreview({
  sourceUrl,
  fallbackUrl,
  mimeType,
  fileName,
  getAuthToken,
}: {
  sourceUrl: string;
  fallbackUrl?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
  getAuthToken?: () => Promise<string | null>;
}) {
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [triedSecureFallback, setTriedSecureFallback] = useState(false);

  useEffect(() => {
    setPreviewSrc(null);
    setStatus("idle");
    setTriedSecureFallback(false);
  }, [fallbackUrl, sourceUrl]);

  useEffect(() => {
    return () => {
      if (previewSrc && previewSrc.startsWith("blob:")) {
        URL.revokeObjectURL(previewSrc);
      }
    };
  }, [previewSrc]);

  const loadSecureFallback = useCallback(async () => {
    try {
      setStatus("loading");
      const token = getAuthToken ? await getAuthToken() : null;
      const response = await fetch(sourceUrl, {
        headers: token
          ? {
              Authorization: `Bearer ${token}`,
            }
          : undefined,
      });
      if (!response.ok) {
        throw new Error("Secure preview fetch failed");
      }

      const blob = await response.blob();
      const normalized = normalizeAudioBlob(blob, mimeType, fileName || sourceUrl);
      const objectUrl = URL.createObjectURL(normalized);

      setPreviewSrc((previous) => {
        if (previous && previous.startsWith("blob:")) {
          URL.revokeObjectURL(previous);
        }
        return objectUrl;
      });
      setStatus("ready");
      return true;
    } catch {
      setPreviewSrc((previous) => {
        if (previous && previous.startsWith("blob:")) {
          URL.revokeObjectURL(previous);
        }
        return null;
      });
      setStatus("error");
      return false;
    }
  }, [fileName, getAuthToken, mimeType, sourceUrl]);

  const handleLoadPreview = useCallback(() => {
    if (fallbackUrl) {
      setPreviewSrc((previous) => {
        if (previous && previous.startsWith("blob:")) {
          URL.revokeObjectURL(previous);
        }
        return fallbackUrl;
      });
      setStatus("ready");
      setTriedSecureFallback(false);
      return;
    }

    setTriedSecureFallback(true);
    void loadSecureFallback();
  }, [fallbackUrl, loadSecureFallback]);

  const handleAudioError = useCallback(() => {
    if (triedSecureFallback) {
      setStatus("error");
      return;
    }

    setTriedSecureFallback(true);
    void loadSecureFallback();
  }, [loadSecureFallback, triedSecureFallback]);

  return (
    <div className="space-y-2">
      {status === "idle" && (
        <button
          type="button"
          onClick={handleLoadPreview}
          className="inline-flex items-center rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium px-3 py-1.5"
        >
          Load Audio Preview
        </button>
      )}
      {status === "loading" && (
        <p className="text-xs text-slate-300">Loading audio preview...</p>
      )}
      {previewSrc ? (
        <audio
          controls
          src={previewSrc}
          className="w-full rounded-lg"
          preload="metadata"
          onError={handleAudioError}
        />
      ) : (
        status === "error" && <p className="text-xs text-red-300">Unable to load this audio preview.</p>
      )}
      {status === "error" && (
        <p className="text-xs text-amber-300">
          Tried direct playback and secure fallback, but this file still failed.
        </p>
      )}
    </div>
  );
}

export default function RecordingsPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [loadingRecordings, setLoadingRecordings] = useState(true);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "transcribed" | "untranscribed">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copySuccess, setCopySuccess] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (!hasPageAccess(profile.role, profile.permissions, "recordings")) {
      router.replace("/dashboard");
    }
  }, [user, profile, loading, router]);

  useEffect(() => {
    if (user && profile) {
      fetchRecordings();
    }
  }, [user, profile]);

  const fetchRecordings = async () => {
    try {
      setLoadingRecordings(true);
      setError("");
      const token = await user?.getIdToken();
      const response = await fetch("/api/recordings", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        setRecordings(data.recordings || []);
      } else {
        const data = await response.json().catch(() => ({}));
        setError(data.error || "Failed to load recordings");
      }
    } catch (err) {
      console.error("Failed to fetch recordings:", err);
      setError("Failed to load recordings");
    } finally {
      setLoadingRecordings(false);
    }
  };

  const filteredRecordings = useMemo(() => {
    return recordings.filter((rec) => {
      // Status filter
      if (filterStatus === "transcribed" && !rec.transcribed) return false;
      if (filterStatus === "untranscribed" && rec.transcribed) return false;

      // Text search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          (rec.fileName || "").toLowerCase().includes(q) ||
          (rec.userName || "").toLowerCase().includes(q) ||
          (rec.userEmail || "").toLowerCase().includes(q) ||
          (rec.transcriberName || "").toLowerCase().includes(q) ||
          (rec.transcriberEmail || "").toLowerCase().includes(q) ||
          (rec.transcriptionText || "").toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [recordings, filterStatus, searchQuery]);

  const totalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredRecordings.length / RECORDINGS_PAGE_SIZE));
  }, [filteredRecordings.length]);

  const paginatedRecordings = useMemo(() => {
    const start = (currentPage - 1) * RECORDINGS_PAGE_SIZE;
    return filteredRecordings.slice(start, start + RECORDINGS_PAGE_SIZE);
  }, [filteredRecordings, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterStatus]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const stats = useMemo(() => {
    const total = recordings.length;
    const transcribed = recordings.filter((r) => r.transcribed).length;
    const totalDuration = recordings.reduce((sum, r) => sum + (r.duration || 0), 0);
    const totalSize = recordings.reduce((sum, r) => sum + (r.fileSize || 0), 0);
    return { total, transcribed, untranscribed: total - transcribed, totalDuration, totalSize };
  }, [recordings]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopySuccess("Copied!");
    setTimeout(() => setCopySuccess(""), 2000);
  };

  const getAuthToken = useCallback(async () => {
    try {
      return (await user?.getIdToken()) || null;
    } catch {
      return null;
    }
  }, [user]);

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
        {/* Header */}
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold inline-flex items-center gap-2"><AudioLines className="h-7 w-7 text-emerald-500" />Recordings</h1>
            <p className="text-slate-400 mt-1">
              All audio recordings — see transcriptions, who recorded, and who transcribed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              onClick={() => router.push("/record")}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
            >
              <Mic className="h-4 w-4" />
              <span>New Recording</span>
            </button>
            <button
              onClick={fetchRecordings}
              disabled={loadingRecordings}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${loadingRecordings ? "animate-spin" : ""}`} />
              <span>{loadingRecordings ? "Refreshing…" : "Refresh"}</span>
            </button>
          </div>
        </div>

        {/* Stats cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide">Total</p>
            <p className="text-2xl font-bold text-white mt-1 inline-flex items-center gap-2"><Database className="h-5 w-5 text-slate-400" />{stats.total}</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide">Transcribed</p>
            <p className="text-2xl font-bold text-emerald-400 mt-1 inline-flex items-center gap-2"><CheckCircle2 className="h-5 w-5" />{stats.transcribed}</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide">Pending</p>
            <p className="text-2xl font-bold text-amber-400 mt-1 inline-flex items-center gap-2"><Clock3 className="h-5 w-5" />{stats.untranscribed}</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <p className="text-xs text-slate-500 uppercase tracking-wide">Total Duration</p>
            <p className="text-2xl font-bold text-blue-400 mt-1 inline-flex items-center gap-2">
              <Clock3 className="h-5 w-5" />
              {stats.totalDuration > 0 ? formatDuration(stats.totalDuration) : "—"}
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="grid sm:grid-cols-2 gap-3 mb-6">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Search</label>
            <div className="relative">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="File name, recorder, transcriber, or text…"
                className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Transcription Status</label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as "all" | "transcribed" | "untranscribed")}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">All Recordings</option>
              <option value="transcribed">Transcribed Only</option>
              <option value="untranscribed">Not Yet Transcribed</option>
            </select>
          </div>
        </div>

        {/* Copy success */}
        {copySuccess && (
          <div className="mb-4 p-3 rounded-lg bg-emerald-900/40 border border-emerald-500/40 text-emerald-300 text-sm">
            {copySuccess}
          </div>
        )}

        {error && (
          <div className="mb-4 p-4 bg-red-950 border border-red-700 rounded-lg text-red-200">
            {error}
          </div>
        )}

        {/* Recordings List */}
        {loadingRecordings ? (
          <div className="flex items-center justify-center p-12">
            <div className="animate-pulse text-emerald-400">Loading recordings...</div>
          </div>
        ) : filteredRecordings.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
            {recordings.length === 0 ? (
              <div>
                <p className="mb-3 inline-flex items-center justify-center h-12 w-12 rounded-full bg-emerald-500/15 text-emerald-400"><FileAudio className="h-6 w-6" /></p>
                <p className="text-slate-400 mb-4">No recordings yet.</p>
                <button
                  onClick={() => router.push("/record")}
                  className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-2 rounded-lg text-sm font-semibold transition-colors"
                >
                  <Mic className="h-4 w-4" />
                  <span>Record Your First Audio</span>
                </button>
              </div>
            ) : (
              <p className="text-slate-400">No recordings matching your filters.</p>
            )}
          </div>
        ) : (
          <>
            <p className="text-xs text-slate-500 mb-3">
              Showing {(currentPage - 1) * RECORDINGS_PAGE_SIZE + 1}-{(currentPage - 1) * RECORDINGS_PAGE_SIZE + paginatedRecordings.length} of {filteredRecordings.length} filtered recordings ({recordings.length} total)
            </p>

            <div className="space-y-3">
              {paginatedRecordings.map((rec) => {
                const isExpanded = expandedId === rec.id;
                return (
                  <div
                    key={rec.id}
                    className={`bg-slate-900 border rounded-2xl overflow-hidden transition-colors ${
                      rec.transcribed
                        ? "border-emerald-800/40 hover:border-emerald-700/60"
                        : "border-slate-800 hover:border-slate-700"
                    }`}
                  >
                    {/* Header row */}
                    <button
                      className="w-full text-left p-4 focus:outline-none"
                      onClick={() => setExpandedId(isExpanded ? null : rec.id)}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <span className={`inline-flex items-center justify-center h-10 w-10 rounded-xl flex-shrink-0 ${
                            rec.transcribed
                              ? "bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30"
                              : "bg-blue-500/15 text-blue-400 ring-1 ring-blue-500/30"
                          }`}>
                            {rec.transcribed ? <Clipboard className="h-5 w-5" /> : <FileAudio className="h-5 w-5" />}
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-white font-semibold text-sm truncate">
                                {rec.fileName}
                              </p>
                              {rec.transcribed ? (
                                <span className="text-[10px] bg-emerald-600/20 text-emerald-300 px-2 py-0.5 rounded-full font-medium">
                                  Transcribed
                                </span>
                              ) : (
                                <span className="text-[10px] bg-amber-600/20 text-amber-300 px-2 py-0.5 rounded-full font-medium">
                                  Pending
                                </span>
                              )}
                              {rec.source === "session" && (
                                <span className="text-[10px] bg-blue-600/20 text-blue-300 px-2 py-0.5 rounded-full font-medium">
                                  Recorded Using Session
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                              <span className="text-xs text-slate-400">
                                <span className="inline-flex items-center gap-1"><Mic className="h-3.5 w-3.5" />{rec.userName || rec.userEmail || "Unknown"}</span>
                              </span>
                              {rec.duration != null && rec.duration > 0 && (
                                <span className="text-xs text-slate-500">
                                  <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{formatDuration(rec.duration)}</span>
                                </span>
                              )}
                              {rec.fileSize != null && (
                                <span className="text-xs text-slate-500">
                                  {formatBytes(rec.fileSize)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="text-xs text-slate-500 whitespace-nowrap">
                            {new Date(rec.createdAt).toLocaleDateString()}
                          </span>
                          <span className="text-slate-600 text-xs">{isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</span>
                        </div>
                      </div>
                    </button>

                    {/* Expanded details */}
                    {isExpanded && (
                      <div className="px-4 pb-4 border-t border-slate-800 pt-3 space-y-4">
                        {/* Recording details */}
                        <div className="grid sm:grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                              Recording Details
                            </h4>
                            <div className="text-sm space-y-1">
                              <p className="text-slate-300">
                                <span className="text-slate-500">Recorded by: </span>
                                {rec.userName || "—"}
                                {rec.userEmail && (
                                  <span className="text-slate-500 ml-1">({rec.userEmail})</span>
                                )}
                              </p>
                              <p className="text-slate-300">
                                <span className="text-slate-500">Date: </span>
                                {new Date(rec.createdAt).toLocaleString()}
                              </p>
                              {rec.duration != null && rec.duration > 0 && (
                                <p className="text-slate-300">
                                  <span className="text-slate-500">Duration: </span>
                                  {formatDuration(rec.duration)}
                                </p>
                              )}
                              {rec.fileSize != null && (
                                <p className="text-slate-300">
                                  <span className="text-slate-500">Size: </span>
                                  {formatBytes(rec.fileSize)}
                                </p>
                              )}
                              {rec.mimeType && (
                                <p className="text-slate-300">
                                  <span className="text-slate-500">Format: </span>
                                  {rec.mimeType}
                                </p>
                              )}
                              {rec.source === "session" && (
                                <p className="text-slate-300">
                                  <span className="text-slate-500">Source: </span>
                                  {rec.sessionName ? `Session (${rec.sessionName})` : "Session"}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Transcription details */}
                          <div className="space-y-2">
                            <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                              Transcription
                            </h4>
                            {rec.transcribed ? (
                              <div className="text-sm space-y-1">
                                <p className="text-slate-300">
                                  <span className="text-slate-500">Transcribed by: </span>
                                  {rec.transcriberName || rec.transcriberEmail || rec.userName || "—"}
                                  {rec.transcriberEmail && rec.transcriberEmail !== rec.transcriberName && (
                                    <span className="text-slate-500 ml-1">({rec.transcriberEmail})</span>
                                  )}
                                </p>
                                {rec.transcribedAt && (
                                  <p className="text-slate-300">
                                    <span className="text-slate-500">Date: </span>
                                    {new Date(rec.transcribedAt).toLocaleString()}
                                  </p>
                                )}
                                {rec.transcriptionLanguage && (
                                  <p className="text-slate-300">
                                    <span className="text-slate-500">Language: </span>
                                    {rec.transcriptionLanguage.toUpperCase()}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div>
                                <p className="text-sm text-amber-300/70">Not yet transcribed</p>
                                <button
                                  onClick={() => router.push("/dashboard")}
                                  className="mt-2 text-xs inline-flex items-center gap-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 px-3 py-1.5 rounded-lg font-medium transition-colors"
                                >
                                  <Mic className="h-3.5 w-3.5" />
                                  Go to Dashboard to Transcribe
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Audio player */}
                        {(rec.playbackUrl || rec.downloadUrl) && (
                          <div>
                            <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                              Audio Preview
                            </h4>
                            <UniversalAudioPreview
                              sourceUrl={`/api/recordings/${rec.id}/audio`}
                              fallbackUrl={rec.playbackUrl || rec.downloadUrl || null}
                              mimeType={rec.mimeType}
                              fileName={rec.fileName}
                              getAuthToken={getAuthToken}
                            />
                          </div>
                        )}

                        {/* Transcription text */}
                        {rec.transcribed && rec.transcriptionText && (
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                                Transcribed Text
                              </h4>
                              <button
                                onClick={() => copyToClipboard(rec.transcriptionText!)}
                                className="text-xs inline-flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1 rounded font-medium transition-colors"
                              >
                                <Clipboard className="h-3.5 w-3.5" />
                                Copy
                              </button>
                            </div>
                            <div className="bg-slate-800 rounded-lg p-4 max-h-64 overflow-y-auto">
                              <PlainTextEditor
                                value={rec.transcriptionText}
                                rows={10}
                                className="max-h-56 overflow-y-auto"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {filteredRecordings.length > RECORDINGS_PAGE_SIZE && (
              <div className="mt-4 flex items-center justify-between gap-3">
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
          </>
        )}
      </main>
    </div>
  );
}
