"use client";

import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import { useEffect, useState, useRef, useCallback } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import Navbar from "@/components/Navbar";
import PlainTextEditor from "@/components/ui/PlainTextEditor";
import {
  FULL_ACCESS_PERMISSIONS,
  DEFAULT_USER_PERMISSIONS,
  UserPermissions,
  hasFeatureAccess,
  hasPageAccess,
  intersectPermissions,
} from "@/lib/permissions";
import {
  BarChart3,
  ClipboardList,
  Clock3,
  FileText,
  Gift,
  Headphones,
  Mic,
  UploadCloud,
  Users,
  WandSparkles,
} from "lucide-react";

interface Transcription {
  id: string;
  fileName: string;
  originalFileName: string | null;
  text: string;
  formattedText?: string | null;
  formattedAt?: string | null;
  duration: number | null;
  language: string | null;
  createdAt: string;
  user: {
    name: string;
    email: string;
  };
}

interface TenantUserMeta {
  tenant: {
    id: string;
    name: string | null;
    active: boolean;
  };
  limits: {
    maxUsers: number | null;
    maxAdmins: number | null;
    maxTranscriptionHours: number | null;
  };
  usage: {
    transcriptionHours: number;
    transcriptionSeconds: number;
    transcriptionCount: number;
  };
  counts: {
    users: number;
    admins: number;
  };
  accessPolicy: UserPermissions;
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

interface SavedRecording {
  id: string;
  fileName: string;
  mimeType: string | null;
  fileSize: number | null;
  duration: number | null;
  createdAt: string;
  transcribed?: boolean;
}

interface FormattingPromptOption {
  id: string;
  name: string;
}

export default function Dashboard() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const highDurationWarningMinutes = Math.max(
    Number(process.env.NEXT_PUBLIC_HIGH_DURATION_WARNING_MINUTES || "20"),
    1
  );
  const [transcriptions, setTranscriptions] = useState<Transcription[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loadingTranscriptions, setLoadingTranscriptions] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFileDurationSeconds, setSelectedFileDurationSeconds] = useState<number | null>(null);
  const [selectedRecordingId, setSelectedRecordingId] = useState("");
  const [savedRecordings, setSavedRecordings] = useState<SavedRecording[]>([]);
  const [loadingSavedRecordings, setLoadingSavedRecordings] = useState(false);
  const [customFileName, setCustomFileName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);
  const [isDragging, setIsDragging] = useState(false);

  const [userMeta, setUserMeta] = useState<TenantUserMeta | null>(null);
  const [userMetaLoading, setUserMetaLoading] = useState(false);
  const [userMetaError, setUserMetaError] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserSubmitting, setNewUserSubmitting] = useState(false);
  const [newUserSuccess, setNewUserSuccess] = useState("");
  const [newUserError, setNewUserError] = useState("");
  const [showUserPassword, setShowUserPassword] = useState(false);
  const [newUserPermissions, setNewUserPermissions] = useState<UserPermissions>(
    DEFAULT_USER_PERMISSIONS
  );
  const [liveUsageSeconds, setLiveUsageSeconds] = useState<number | null>(null);
  const [liveUsageCount, setLiveUsageCount] = useState<number | null>(null);
  const [editingTranscription, setEditingTranscription] = useState<Transcription | null>(null);
  const [editFileName, setEditFileName] = useState("");
  const [editText, setEditText] = useState("");
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState("");
  const [historyTarget, setHistoryTarget] = useState<Transcription | null>(null);
  const [historyLogs, setHistoryLogs] = useState<AuditLog[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyReverting, setHistoryReverting] = useState<string | null>(null);
  const [formatOpeningId, setFormatOpeningId] = useState<string | null>(null);
  const [formatPrompts, setFormatPrompts] = useState<FormattingPromptOption[]>([]);
  const [selectedFormatPromptId, setSelectedFormatPromptId] = useState("");
  const [formatPromptByTranscriptionId, setFormatPromptByTranscriptionId] = useState<
    Record<string, string>
  >({});
  const [loadingFormatPrompts, setLoadingFormatPrompts] = useState(false);
  const canAccessUsersPage = profile
    ? hasPageAccess(profile.role, profile.permissions, "users")
    : false;
  const companyAccessPolicy = userMeta?.accessPolicy || FULL_ACCESS_PERMISSIONS;

  const formatDuration = (totalSeconds: number) => {
    const rounded = Math.max(0, Math.round(totalSeconds));
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    const seconds = rounded % 60;
    if (hours > 0) {
      return `${hours}h ${minutes}m ${seconds}s`;
    }
    if (minutes > 0) {
      return `${minutes}m ${seconds}s`;
    }
    return `${seconds}s`;
  };

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    if (profile?.role === "SUPERADMIN") router.replace("/superadmin");
  }, [user, profile, loading, router]);

  // Fetch transcriptions on mount
  useEffect(() => {
    if (user && profile) {
      fetchTranscriptions();
      fetchSavedRecordings();
      if (hasPageAccess(profile.role, profile.permissions, "formating")) {
        fetchFormattingPrompts();
      }
    }
  }, [user, profile]);

  useEffect(() => {
    if (user && profile?.role === "ADMIN" && canAccessUsersPage) {
      fetchUserMeta();
    }
  }, [user, profile, canAccessUsersPage]);

  useEffect(() => {
    if (!profile || !profile.tenantId) {
      return;
    }

    // USER role can lack direct Firestore read access to tenant docs.
    // Avoid attaching a realtime listener that would throw permission-denied in console.
    if (profile.role !== "ADMIN") {
      setLiveUsageSeconds(null);
      setLiveUsageCount(null);
      return;
    }

    const tenantDocRef = doc(db, "tenants", profile.tenantId);

    const unsubscribe = onSnapshot(
      tenantDocRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          setLiveUsageSeconds(0);
          setLiveUsageCount(0);
          return;
        }
        const usage = snapshot.data()?.usage || {};
        const transcriptionSeconds =
          typeof usage.transcriptionSeconds === "number"
            ? usage.transcriptionSeconds
            : Math.round(
                (typeof usage.transcriptionHours === "number"
                  ? usage.transcriptionHours
                  : 0) * 3600
              );
        const transcriptionCount =
          typeof usage.transcriptionCount === "number" ? usage.transcriptionCount : 0;
        setLiveUsageSeconds(transcriptionSeconds);
        setLiveUsageCount(transcriptionCount);
      },
      (err) => {
        const code = typeof (err as any)?.code === "string" ? (err as any).code : "";
        if (code === "permission-denied") {
          setLiveUsageSeconds(null);
          setLiveUsageCount(null);
          return;
        }
        console.error("Realtime usage listener failed:", err);
      }
    );

    return () => unsubscribe();
  }, [profile]);

  const fetchJsonWithAuthRetry = useCallback(
    async (url: string, init: RequestInit = {}) => {
      if (!user) {
        throw new Error("Not authenticated");
      }

      const execute = async (forceRefresh: boolean) => {
        const token = await user.getIdToken(forceRefresh);
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${token}`);

        const response = await fetch(url, {
          ...init,
          headers,
          cache: init.cache ?? "no-store",
        });

        const data = await response.json().catch(() => ({}));
        return { response, data };
      };

      let result = await execute(false);
      if (result.response.status === 401) {
        result = await execute(true);
      }

      return result;
    },
    [user]
  );

  const handleSessionAuthFailure = useCallback(
    (status: number, data: any) => {
      if (status === 409 && data?.error === "session-conflict") {
        setError("Your session was replaced by another login. Please sign in again.");
        router.replace("/login");
        return true;
      }

      if (status === 401) {
        setError("Your session expired. Please sign in again.");
        router.replace("/login");
        return true;
      }

      return false;
    },
    [router]
  );

  const fetchTranscriptions = async () => {
    if (!user) return;
    try {
      setLoadingTranscriptions(true);
      setError("");
      const { response, data } = await fetchJsonWithAuthRetry("/api/transcribe?limit=150");

      if (response.ok) {
        setTranscriptions(data.transcriptions || []);
      } else {
        if (handleSessionAuthFailure(response.status, data)) {
          return;
        }
        setError(data.error || "Failed to fetch transcriptions");
      }
    } catch (err) {
      console.error("Failed to fetch transcriptions:", err);
      setError("Failed to fetch transcriptions");
    } finally {
      setLoadingTranscriptions(false);
    }
  };

  const fetchSavedRecordings = async () => {
    if (!user) return;
    try {
      setLoadingSavedRecordings(true);
      const { response, data } = await fetchJsonWithAuthRetry(
        "/api/recordings?availableOnly=true"
      );

      if (response.ok) {
        setSavedRecordings(data.recordings || []);
      } else {
        setSavedRecordings([]);
        if (handleSessionAuthFailure(response.status, data)) {
          return;
        }
        setError(data.error || "Failed to load saved recordings");
      }
    } catch (err) {
      console.error("Failed to fetch saved recordings:", err);
      setSavedRecordings([]);
      setError("Failed to load saved recordings");
    } finally {
      setLoadingSavedRecordings(false);
    }
  };

  const fetchFormattingPrompts = async () => {
    if (!user) return;
    try {
      setLoadingFormatPrompts(true);
      const { response, data } = await fetchJsonWithAuthRetry("/api/formating");
      if (!response.ok) {
        setFormatPrompts([]);
        setSelectedFormatPromptId("");

        if (handleSessionAuthFailure(response.status, data)) {
          return;
        }

        setError(data.error || "Failed to load formatting prompts");
        return;
      }

      const rawPrompts: unknown[] = Array.isArray(data.prompts) ? data.prompts : [];
      const prompts: FormattingPromptOption[] = rawPrompts
        .map((item) => {
          const source = item as { id?: unknown; name?: unknown };
          if (typeof source.id !== "string" || typeof source.name !== "string") {
            return null;
          }
          return {
            id: source.id,
            name: source.name,
          };
        })
        .filter((item): item is FormattingPromptOption => !!item);

      setFormatPrompts(prompts);
      const defaultPromptId =
        typeof data.defaultPromptId === "string" ? data.defaultPromptId : "";

      setSelectedFormatPromptId((prev) => {
        if (prev && prompts.some((item) => item.id === prev)) {
          return prev;
        }
        if (defaultPromptId && prompts.some((item) => item.id === defaultPromptId)) {
          return defaultPromptId;
        }
        return prompts[0]?.id || "";
      });
    } catch (err) {
      console.warn("Failed to load formatting prompts:", err);
      setFormatPrompts([]);
      setSelectedFormatPromptId("");
      setError("Failed to load formatting prompts");
    } finally {
      setLoadingFormatPrompts(false);
    }
  };

  useEffect(() => {
    if (transcriptions.length === 0 || formatPrompts.length === 0) {
      return;
    }

    const validPromptIds = new Set(formatPrompts.map((item) => item.id));
    const fallbackPromptId =
      (selectedFormatPromptId && validPromptIds.has(selectedFormatPromptId)
        ? selectedFormatPromptId
        : formatPrompts[0]?.id) || "";

    if (!fallbackPromptId) {
      return;
    }

    setFormatPromptByTranscriptionId((prev) => {
      const next: Record<string, string> = {};
      let changed = false;

      for (const item of transcriptions) {
        const existing = prev[item.id];
        if (existing && validPromptIds.has(existing)) {
          next[item.id] = existing;
          continue;
        }

        next[item.id] = fallbackPromptId;
        if (existing !== fallbackPromptId) {
          changed = true;
        }
      }

      const prevKeys = Object.keys(prev);
      if (prevKeys.length !== Object.keys(next).length) {
        changed = true;
      }

      return changed ? next : prev;
    });
  }, [formatPrompts, selectedFormatPromptId, transcriptions]);

  const fetchUserMeta = async () => {
    if (!user) return;
    try {
      setUserMetaLoading(true);
      setUserMetaError("");
      const { response, data } = await fetchJsonWithAuthRetry("/api/tenants/users");

      if (response.ok) {
        setUserMeta(data);
        if (data?.accessPolicy) {
          setNewUserPermissions((prev) =>
            intersectPermissions(prev, data.accessPolicy as UserPermissions)
          );
        }
      } else {
        if (handleSessionAuthFailure(response.status, data)) {
          return;
        }
        setUserMetaError(data.error || "Failed to load user limits");
      }
    } catch (err) {
      console.error("Failed to fetch user limits:", err);
      setUserMetaError("Failed to load user limits");
    } finally {
      setUserMetaLoading(false);
    }
  };

  const detectAudioDuration = async (file: File) => {
    return new Promise<number | null>((resolve) => {
      const audio = document.createElement("audio");
      const objectUrl = URL.createObjectURL(file);

      const cleanup = () => {
        URL.revokeObjectURL(objectUrl);
        audio.removeAttribute("src");
      };

      audio.preload = "metadata";
      audio.src = objectUrl;

      audio.onloadedmetadata = () => {
        const duration = Number(audio.duration);
        cleanup();
        resolve(Number.isFinite(duration) && duration > 0 ? duration : null);
      };

      audio.onerror = () => {
        cleanup();
        resolve(null);
      };
    });
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const duration = await detectAudioDuration(file);
      setSelectedFile(file);
      setSelectedFileDurationSeconds(duration);
      setSelectedRecordingId("");
      setCustomFileName("");
      setError("");
    }
  };

  const extractDroppedFile = (e: React.DragEvent) => {
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      const item = Array.from(e.dataTransfer.items).find(
        (entry) => entry.kind === "file"
      );
      return item?.getAsFile() || null;
    }
    return e.dataTransfer.files?.[0] || null;
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current += 1;
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      setIsDragging(false);
      dragCounter.current = 0;
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = 0;
    setIsDragging(false);
    const file = extractDroppedFile(e);
    if (file) {
      const duration = await detectAudioDuration(file);
      setSelectedFile(file);
      setSelectedFileDurationSeconds(duration);
      setSelectedRecordingId("");
      setCustomFileName("");
      setError("");
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!selectedFile && !selectedRecordingId) return;

    if (
      typeof selectedFileDurationSeconds === "number" &&
      selectedFileDurationSeconds > highDurationWarningMinutes * 60
    ) {
      const durationMinutes = Math.ceil(selectedFileDurationSeconds / 60);
      const confirmed = window.confirm(
        `This audio is about ${durationMinutes} minutes. Long files increase transcription cost. Do you want to continue?`
      );
      if (!confirmed) {
        return;
      }
    }

    setError("");
    setSuccess("");
    setUploading(true);
    setUploadProgress(0);

    try {
      const token = await user.getIdToken();

      let recordingIdToTranscribe = selectedRecordingId;

      if (!recordingIdToTranscribe && selectedFile) {
        const initResponse = await fetch("/api/recordings/upload-session", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            fileName: selectedFile.name,
            mimeType: selectedFile.type || "application/octet-stream",
            fileSize: selectedFile.size,
            duration: typeof selectedFileDurationSeconds === "number" ? selectedFileDurationSeconds : 0,
          }),
        });

        const initPayload = await initResponse.json().catch(() => ({}));
        if (!initResponse.ok) {
          throw new Error(initPayload.error || "Failed to initialize upload");
        }

        const uploadUrl =
          typeof initPayload.uploadUrl === "string" ? initPayload.uploadUrl : "";
        const recordingId =
          typeof initPayload.recordingId === "string" ? initPayload.recordingId : "";

        if (!uploadUrl || !recordingId) {
          throw new Error("Failed to initialize upload session.");
        }

        await new Promise<void>((resolve, reject) => {
          const uploadXhr = new XMLHttpRequest();

          uploadXhr.upload.addEventListener("progress", (event) => {
            if (event.lengthComputable) {
              const percentComplete = (event.loaded / event.total) * 100;
              setUploadProgress(percentComplete);
            }
          });

          uploadXhr.addEventListener("load", () => {
            if (uploadXhr.status >= 200 && uploadXhr.status < 300) {
              setUploadProgress(100);
              resolve();
              return;
            }
            reject(new Error("File upload failed before transcription."));
          });

          uploadXhr.addEventListener("error", () => {
            reject(new Error("Network error during file upload"));
          });

          uploadXhr.open("PUT", uploadUrl, true);
          uploadXhr.setRequestHeader(
            "Content-Type",
            selectedFile.type || "application/octet-stream"
          );
          uploadXhr.send(selectedFile);
        });

        recordingIdToTranscribe = recordingId;
      }

      if (!recordingIdToTranscribe) {
        throw new Error("No audio source selected");
      }

      const transcribeFormData = new FormData();
      transcribeFormData.append("recordingId", recordingIdToTranscribe);
      if (customFileName.trim()) {
        transcribeFormData.append("customName", customFileName.trim());
      }

      const transcribeResponse = await fetch("/api/transcribe", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: transcribeFormData,
      });

      const responsePayload = await transcribeResponse.json().catch(() => ({}));
      if (!transcribeResponse.ok) {
        throw new Error(responsePayload.error || "Upload failed");
      }

      if (responsePayload.cached) {
        setSuccess("Duplicate audio detected. Reused existing transcription without reprocessing.");
      } else {
        setSuccess(
          `Audio transcribed successfully! (${responsePayload.language?.toUpperCase() || "ENGLISH"})`
        );
      }
      setSelectedFile(null);
      setSelectedFileDurationSeconds(null);
      setSelectedRecordingId("");
      setCustomFileName("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setUploadProgress(0);

      await fetchTranscriptions();
      await fetchSavedRecordings();
    } catch (err: any) {
      setError(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setSuccess("Transcription copied to clipboard!");
    setTimeout(() => setSuccess(""), 2000);
  };

  const openEditModal = (transcription: Transcription) => {
    setEditingTranscription(transcription);
    setEditFileName(transcription.fileName);
    setEditText(transcription.text);
    setEditError("");
  };

  const handleEditSave = async () => {
    if (!editingTranscription || !user) return;
    setEditSubmitting(true);
    setEditError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/transcribe/${editingTranscription.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            fileName: editFileName,
            text: editText,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setEditError(data.error || "Failed to update transcription");
        return;
      }

      setTranscriptions((prev) =>
        prev.map((item) =>
          item.id === editingTranscription.id
            ? {
                ...item,
                fileName: data.transcription.fileName,
                text: data.transcription.text,
              }
            : item
        )
      );
      setEditingTranscription(null);
    } catch (err: any) {
      setEditError(err.message || "Failed to update transcription");
    } finally {
      setEditSubmitting(false);
    }
  };

  const openHistory = async (transcription: Transcription) => {
    if (!user) return;
    setHistoryTarget(transcription);
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/audit?targetId=${transcription.id}&limit=50`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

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
      const response = await fetch(
        `/api/transcribe/${historyTarget.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            fileName: previous.fileName,
            text: previous.text,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setHistoryError(data.error || "Failed to revert transcription");
        return;
      }

      setTranscriptions((prev) =>
        prev.map((item) =>
          item.id === historyTarget.id
            ? {
                ...item,
                fileName: data.transcription.fileName,
                text: data.transcription.text,
              }
            : item
        )
      );
    } catch (err: any) {
      setHistoryError(err.message || "Failed to revert transcription");
    } finally {
      setHistoryReverting(null);
    }
  };

  const handleFormatAndOpen = async (transcription: Transcription) => {
    if (!user) return;
    if (!canAccessFormatingPage) {
      setError("You do not have access to formatting.");
      return;
    }

    if (transcription.formattedText) {
      router.push(`/formating?transcriptionId=${encodeURIComponent(transcription.id)}`);
      return;
    }

    if (!canGenerateFinalFormat) {
      setError("You do not have permission to generate final format.");
      return;
    }

    setFormatOpeningId(transcription.id);
    setError("");

    try {
      const token = await user.getIdToken();
      const promptIdForTranscription =
        formatPromptByTranscriptionId[transcription.id] || selectedFormatPromptId;

      if (!promptIdForTranscription) {
        throw new Error("Select a formatting prompt first.");
      }

      const formatResponse = await fetch("/api/formating", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          transcriptionId: transcription.id,
          promptId: promptIdForTranscription,
          settings: {
            outputType: "report",
            tone: "professional",
            includeTitle: true,
            strictGrammar: true,
          },
        }),
      });

      const formatData = await formatResponse.json().catch(() => ({}));
      if (!formatResponse.ok) {
        throw new Error(formatData.error || "Failed to format transcription");
      }

      setTranscriptions((prev) =>
        prev.map((item) =>
          item.id === transcription.id
            ? {
                ...item,
                formattedText:
                  typeof formatData?.transcription?.formattedText === "string"
                    ? formatData.transcription.formattedText
                    : item.formattedText || null,
                formattedAt: new Date().toISOString(),
              }
            : item
        )
      );

      router.push(`/formating?transcriptionId=${encodeURIComponent(transcription.id)}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to format transcription";
      setError(message);
    } finally {
      setFormatOpeningId(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!canAccessUsersPage) {
      setNewUserError("You do not have access to manage users.");
      return;
    }

    setNewUserError("");
    setNewUserSuccess("");
    setNewUserSubmitting(true);

    try {
      const token = await user.getIdToken();
      const effectivePermissions = intersectPermissions(
        newUserPermissions,
        companyAccessPolicy
      );
      const response = await fetch("/api/tenants/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          userName: newUserName,
          userEmail: newUserEmail,
          userPassword: newUserPassword,
          permissions: effectivePermissions,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setNewUserError(data.error || "Failed to create user");
        return;
      }

      setNewUserSuccess(`User created for ${data.user.email}`);
      setNewUserName("");
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserPermissions(DEFAULT_USER_PERMISSIONS);
      setShowUserPassword(false);
      fetchUserMeta();
    } catch (err: any) {
      setNewUserError(err.message || "Failed to create user");
    } finally {
      setNewUserSubmitting(false);
    }
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="animate-pulse text-slate-700 text-xl">Loading...</div>
      </div>
    );
  }

  const selectedSavedRecording =
    savedRecordings.find((item) => item.id === selectedRecordingId) || null;

  const canUseDashboardPage = hasPageAccess(profile.role, profile.permissions, "dashboard");
  const canDashboardUploadAudio = hasFeatureAccess(
    profile.role,
    profile.permissions,
    "dashboardUploadAudio"
  );
  const canDashboardSelectSavedAudio = hasFeatureAccess(
    profile.role,
    profile.permissions,
    "dashboardSelectSavedAudio"
  );
  const canDashboardTranscribe = hasFeatureAccess(
    profile.role,
    profile.permissions,
    "dashboardTranscribe"
  );
  const canDashboardEditHistory = hasFeatureAccess(
    profile.role,
    profile.permissions,
    "dashboardEditTranscriptionHistory"
  );
  const canAccessRecordPage = hasPageAccess(profile.role, profile.permissions, "record");
  const canAccessRecordingsPage = hasPageAccess(
    profile.role,
    profile.permissions,
    "recordings"
  );
  const canAccessTranscriptionsPage = hasPageAccess(
    profile.role,
    profile.permissions,
    "transcriptions"
  );
  const canAccessFormatingPage = hasPageAccess(
    profile.role,
    profile.permissions,
    "formating"
  );
  const canGenerateFinalFormat = hasFeatureAccess(
    profile.role,
    profile.permissions,
    "formatingGenerateFinalFormat"
  );
  const canAccessAuditPage = hasPageAccess(profile.role, profile.permissions, "audit");
  const canAccessReferralPage = profile.role === "USER" || profile.role === "ADMIN";
  const recentTranscription = transcriptions[0] || null;
  const totalTranscribedSeconds = transcriptions.reduce(
    (sum, item) => sum + (item.duration || 0),
    0
  );
  const usageSeconds =
    liveUsageSeconds ?? userMeta?.usage.transcriptionSeconds ?? totalTranscribedSeconds;
  const usageCount = liveUsageCount ?? userMeta?.usage.transcriptionCount ?? transcriptions.length;
  const usageHours = usageSeconds / 3600;

  if (!canUseDashboardPage) {
    const fallback = hasPageAccess(profile.role, profile.permissions, "record")
      ? "/record"
      : hasPageAccess(profile.role, profile.permissions, "recordings")
      ? "/recordings"
      : hasPageAccess(profile.role, profile.permissions, "transcriptions")
      ? "/transcriptions"
      : "/login";
    router.replace(fallback);
    return null;
  }

  return (
    <div
      className="min-h-screen bg-white marketing-dashboard-theme pt-24"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {isDragging && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <div className="border-2 border-dashed border-emerald-400 rounded-3xl px-10 py-16 text-center max-w-xl w-full mx-6">
            <div className="text-6xl mb-4">🎧</div>
            <h3 className="text-2xl font-bold text-white mb-2">Drop your audio file</h3>
            <p className="text-slate-300">
              Release to upload and start transcription.
            </p>
          </div>
        </div>
      )}
      {editingTranscription && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl p-4 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">Edit Transcription</h3>
              <button
                onClick={() => setEditingTranscription(null)}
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
                onClick={() => setEditingTranscription(null)}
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
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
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
      <Navbar />

      <div className="max-w-7xl mx-auto p-4 sm:p-8">
        <div className="mb-8 rounded-3xl border border-slate-800 bg-slate-900 px-5 py-6 sm:px-6 sm:py-7 shadow-[0_24px_60px_rgba(2,6,23,0.22)]">
          <div className="flex flex-col gap-5">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold tracking-wide text-emerald-300">
                <BarChart3 className="h-3.5 w-3.5" />
                Dashboard Overview
              </p>
              <h2 className="mt-3 text-2xl sm:text-3xl font-bold text-white">
                Welcome back, {profile.name || "Team"}
              </h2>
              <p className="mt-2 text-slate-400 text-sm sm:text-base">
                Track transcription usage and jump into your most important actions quickly.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="rounded-2xl border border-slate-700 bg-slate-800/70 p-4">
                <p className="text-xs uppercase tracking-wide text-slate-400">Transcriptions this cycle</p>
                <p className="mt-2 text-2xl font-bold text-white">{usageCount}</p>
                <p className="mt-1 text-xs text-slate-500">Resets on plan reactivation</p>
              </div>
              <div className="rounded-2xl border border-slate-700 bg-slate-800/70 p-4">
                <p className="text-xs uppercase tracking-wide text-slate-400">Usage this cycle</p>
                <p className="mt-2 text-2xl font-bold text-white">{usageHours.toFixed(2)}h</p>
                <p className="mt-1 text-xs text-slate-500">{formatDuration(usageSeconds)} total audio</p>
              </div>
              <div className="rounded-2xl border border-slate-700 bg-slate-800/70 p-4">
                <p className="text-xs uppercase tracking-wide text-slate-400">Latest activity</p>
                <p className="mt-2 text-sm font-semibold text-white line-clamp-1">
                  {recentTranscription?.fileName || "No transcriptions yet"}
                </p>
                <p className="mt-1 text-xs text-slate-500 inline-flex items-center gap-1.5">
                  <Clock3 className="h-3.5 w-3.5" />
                  {recentTranscription
                    ? new Date(recentTranscription.createdAt).toLocaleString()
                    : "Upload your first audio file"}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Quick Navigation */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 mb-8">
          {canAccessRecordPage && (
            <button
              onClick={() => router.push("/record")}
              className="group flex items-center gap-3 bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-white px-4 py-4 rounded-2xl text-sm font-semibold transition-all hover:shadow-md"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/30 group-hover:bg-emerald-500/20"><Mic className="h-5 w-5" /></span>
              <span>Record Audio</span>
            </button>
          )}
          {canAccessRecordingsPage && (
            <button
              onClick={() => router.push("/recordings")}
              className="group flex items-center gap-3 bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-white px-4 py-4 rounded-2xl text-sm font-semibold transition-all hover:shadow-md"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-400/30 group-hover:bg-cyan-500/20"><Headphones className="h-5 w-5" /></span>
              <span>Recordings</span>
            </button>
          )}
          {canAccessTranscriptionsPage && (
            <button
              onClick={() => router.push("/transcriptions")}
              className="group flex items-center gap-3 bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-white px-4 py-4 rounded-2xl text-sm font-semibold transition-all hover:shadow-md"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-400/30 group-hover:bg-indigo-500/20"><FileText className="h-5 w-5" /></span>
              <span>Transcriptions</span>
            </button>
          )}
          {canAccessFormatingPage && (
            <button
              onClick={() => router.push("/formating")}
              className="group flex items-center gap-3 bg-slate-900 border border-slate-800 hover:border-violet-500/40 text-white px-4 py-4 rounded-2xl text-sm font-semibold transition-all hover:shadow-md"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-400 ring-1 ring-violet-400/30 group-hover:bg-violet-500/20"><WandSparkles className="h-5 w-5" /></span>
              <span>Formating</span>
            </button>
          )}
          {canAccessAuditPage && (
            <button
              onClick={() => router.push("/audit")}
              className="group flex items-center gap-3 bg-slate-900 border border-slate-800 hover:border-amber-500/40 text-white px-4 py-4 rounded-2xl text-sm font-semibold transition-all hover:shadow-md"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-400/30 group-hover:bg-amber-500/20"><ClipboardList className="h-5 w-5" /></span>
              <span>Audit Log</span>
            </button>
          )}
          {canAccessReferralPage && (
            <button
              onClick={() => router.push("/refer-and-earn")}
              className="group flex items-center gap-3 bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-white px-4 py-4 rounded-2xl text-sm font-semibold transition-all hover:shadow-md"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/30 group-hover:bg-emerald-500/20"><Gift className="h-5 w-5" /></span>
              <span>Refer &amp; Earn</span>
            </button>
          )}
        </div>

        {/* Header */}
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-3xl font-bold text-white mb-2">Transcribe Audio</h2>
            <p className="text-slate-400">
              Upload your audio files to convert them to transcribed text. Supported formats: MP3,
              WAV, WebM, MP4, M4A, OGG, FLAC
            </p>
          </div>
        </div>

        {/* Alerts */}
        {error && (
          <div className="mb-6 p-4 bg-red-950 border border-red-700 rounded-lg text-red-200">
            {error}
          </div>
        )}
        {success && (
          <div className="mb-6 p-4 bg-emerald-950 border border-emerald-700 rounded-lg text-emerald-200">
            {success}
          </div>
        )}

        {/* Upload Section */}
        <div className="grid lg:grid-cols-3 gap-8 mb-12">
          <div className="lg:col-span-1">
            <div className="bg-slate-900 border-2 border-dashed border-slate-700 rounded-2xl p-8">
              {!canDashboardTranscribe && (
                <div className="mb-4 p-3 rounded-lg bg-amber-900/30 border border-amber-500/30 text-amber-200 text-sm">
                  You do not have access to upload and transcribe audio.
                </div>
              )}
              <form onSubmit={handleUpload}>
                <div className="text-center">
                  <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800 text-emerald-400">
                    <UploadCloud className="h-7 w-7" />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2">Upload Audio File</h3>
                  <p className="text-slate-400 text-sm mb-6">
                    Drag and drop your audio file or click to select
                  </p>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/*"
                    onChange={handleFileSelect}
                    disabled={uploading}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading || !canDashboardUploadAudio}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-600 text-white px-4 py-3 rounded-lg font-medium transition-colors mb-4"
                  >
                    Choose File
                  </button>

                  <div className="mb-4 text-left">
                    <label className="block text-xs text-slate-400 mb-2">
                      Or select from saved recordings
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={selectedRecordingId}
                        onChange={(e) => {
                          setSelectedRecordingId(e.target.value);
                          setSelectedFile(null);
                          setSelectedFileDurationSeconds(null);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        disabled={uploading || loadingSavedRecordings || !canDashboardSelectSavedAudio}
                        className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                      >
                        <option value="">
                          {loadingSavedRecordings ? "Loading saved audios..." : "Select a saved audio"}
                        </option>
                        {savedRecordings.map((recording) => (
                          <option key={recording.id} value={recording.id}>
                            {recording.fileName}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={fetchSavedRecordings}
                        disabled={uploading || loadingSavedRecordings}
                        className="bg-slate-800 hover:bg-slate-700 disabled:bg-slate-700 text-slate-300 px-3 py-2 rounded-lg text-xs font-medium"
                      >
                        Refresh
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-2">
                      Saved audios appear here only until they are transcribed once.
                    </p>
                  </div>

                  {selectedFile && (
                    <div className="mb-4 p-3 bg-slate-800 rounded-lg">
                      <p className="text-sm text-emerald-400 font-medium break-words">
                        📄 {selectedFile.name}
                      </p>
                      <p className="text-xs text-slate-400 mt-1">
                        {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                      {typeof selectedFileDurationSeconds === "number" && (
                        <p className="text-xs text-slate-400 mt-1">
                          ~{Math.ceil(selectedFileDurationSeconds / 60)} min
                        </p>
                      )}
                      {typeof selectedFileDurationSeconds === "number" &&
                        selectedFileDurationSeconds > highDurationWarningMinutes * 60 && (
                          <p className="text-xs text-amber-300 mt-2">
                            Long recording warning: this may increase transcription cost.
                          </p>
                        )}
                    </div>
                  )}

                  {selectedSavedRecording && (
                    <div className="mb-4 p-3 bg-slate-800 rounded-lg text-left">
                      <p className="text-sm text-emerald-400 font-medium break-words">
                        ☁️ {selectedSavedRecording.fileName}
                      </p>
                      {typeof selectedSavedRecording.fileSize === "number" && (
                        <p className="text-xs text-slate-400 mt-1">
                          {(selectedSavedRecording.fileSize / 1024 / 1024).toFixed(2)} MB
                        </p>
                      )}
                      {typeof selectedSavedRecording.duration === "number" &&
                        selectedSavedRecording.duration > 0 && (
                          <p className="text-xs text-slate-400 mt-1">
                            ~{Math.ceil(selectedSavedRecording.duration / 60)} min
                          </p>
                        )}
                    </div>
                  )}

                  <div className="mb-4 text-left">
                    <label className="block text-xs text-slate-400 mb-2">
                      Custom audio name (optional)
                    </label>
                    <input
                      type="text"
                      value={customFileName}
                      onChange={(e) => setCustomFileName(e.target.value)}
                      placeholder={
                        selectedFile
                          ? selectedFile.name
                          : selectedSavedRecording?.fileName || "Enter a name"
                      }
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                        disabled={uploading || !canDashboardUploadAudio}
                    />
                  </div>

                  {uploadProgress > 0 && uploading && (
                    <div className="mb-4">
                      <div className="w-full bg-slate-800 rounded-full h-2 mb-2">
                        <div
                          className="bg-emerald-500 h-2 rounded-full transition-all duration-300"
                          style={{ width: `${uploadProgress}%` }}
                        ></div>
                      </div>
                      <p className="text-xs text-slate-400">{Math.round(uploadProgress)}%</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={(!selectedFile && !selectedRecordingId) || uploading || !canDashboardTranscribe}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-600 text-white px-4 py-3 rounded-lg font-medium transition-colors"
                  >
                    {uploading ? "Transcribing..." : "Transcribe Audio"}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Recent Transcription */}
          {transcriptions.length > 0 && (
            <div className="lg:col-span-2">
              <div className="bg-slate-900 rounded-2xl border border-slate-800 p-6">
                <h3 className="text-xl font-bold text-white mb-4">Latest Transcription</h3>
                <div className="space-y-3">
                  <div>
                    <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">File Name</p>
                    <p className="text-white font-medium">{transcriptions[0].fileName}</p>
                    {transcriptions[0].originalFileName &&
                      transcriptions[0].originalFileName !== transcriptions[0].fileName && (
                        <p className="text-xs text-slate-500 mt-1">
                          Original: {transcriptions[0].originalFileName}
                        </p>
                      )}
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">
                      Transcribed Text
                    </p>
                    <PlainTextEditor
                      value={transcriptions[0].text}
                      rows={10}
                      className="max-h-64 overflow-y-auto"
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 pt-3">
                    {transcriptions[0].duration && (
                      <div>
                        <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">
                          Duration
                        </p>
                        <p className="text-emerald-400 font-medium">
                          {Math.round(transcriptions[0].duration)}s
                        </p>
                      </div>
                    )}
                    {transcriptions[0].language && (
                      <div>
                        <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">
                          Language
                        </p>
                        <p className="text-emerald-400 font-medium">
                          {transcriptions[0].language.toUpperCase()}
                        </p>
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => copyToClipboard(transcriptions[0].text)}
                    className="w-full mt-4 bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                  >
                    Copy Text
                  </button>
                  {canAccessFormatingPage && !transcriptions[0].formattedText && (
                    <div className="mt-2">
                      <label className="block text-xs text-slate-500 uppercase tracking-wide mb-1">
                        Formatting Prompt
                      </label>
                      <select
                        value={formatPromptByTranscriptionId[transcriptions[0].id] || ""}
                        onChange={(e) =>
                          setFormatPromptByTranscriptionId((prev) => ({
                            ...prev,
                            [transcriptions[0].id]: e.target.value,
                          }))
                        }
                        disabled={loadingFormatPrompts || formatPrompts.length === 0}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 disabled:text-slate-500"
                      >
                        <option value="">
                          {loadingFormatPrompts ? "Loading prompts..." : "Select prompt"}
                        </option>
                        {formatPrompts.map((prompt) => (
                          <option key={prompt.id} value={prompt.id}>
                            {prompt.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {canAccessFormatingPage && (
                    <button
                      onClick={() => handleFormatAndOpen(transcriptions[0])}
                      disabled={
                        formatOpeningId === transcriptions[0].id ||
                        (!transcriptions[0].formattedText &&
                          !(formatPromptByTranscriptionId[transcriptions[0].id] || ""))
                      }
                      className="w-full mt-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                    >
                      {formatOpeningId === transcriptions[0].id
                        ? "Formatting..."
                        : transcriptions[0].formattedText
                        ? "Open In Formatting"
                        : "Format & Open"}
                    </button>
                  )}
                  {canDashboardEditHistory && (
                    <button
                      onClick={() => openEditModal(transcriptions[0])}
                      className="w-full mt-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                    >
                      Edit Transcription
                    </button>
                  )}
                  {canDashboardEditHistory && (
                    <button
                      onClick={() => openHistory(transcriptions[0])}
                      className="w-full mt-2 bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                    >
                      History
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Transcriptions History */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-4">
            <h3 className="text-2xl font-bold text-white">Transcription History</h3>
          </div>

          {loadingTranscriptions ? (
            <div className="flex items-center justify-center p-8">
              <div className="animate-pulse text-emerald-400">Loading transcriptions...</div>
            </div>
          ) : transcriptions.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
              <p className="text-slate-400">No transcriptions yet. Upload an audio file to get started!</p>
            </div>
          ) : (
            <div className="space-y-3">
              {transcriptions.slice(0, 9).map((transcription) => (
                <div
                  key={transcription.id}
                  className="bg-slate-900 border border-slate-800 rounded-xl p-4 hover:border-slate-700 transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-medium mb-1">{transcription.fileName}</p>
                      {transcription.originalFileName &&
                        transcription.originalFileName !== transcription.fileName && (
                          <p className="text-xs text-slate-500 mb-2">
                            Original: {transcription.originalFileName}
                          </p>
                        )}
                      <p className="text-slate-300 text-sm mb-2 line-clamp-2">
                        {transcription.text}
                      </p>
                      <div className="flex gap-4 text-xs text-slate-500">
                        <span>{new Date(transcription.createdAt).toLocaleDateString()}</span>
                        {transcription.language && (
                          <span className="text-emerald-400">
                            {transcription.language.toUpperCase()}
                          </span>
                        )}
                        {transcription.duration && <span>{Math.round(transcription.duration)}s</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 sm:justify-end">
                      <button
                        onClick={() => copyToClipboard(transcription.text)}
                        className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1 rounded text-sm font-medium transition-colors whitespace-nowrap"
                      >
                        Copy
                      </button>
                      {canAccessFormatingPage && !transcription.formattedText && (
                        <select
                          value={formatPromptByTranscriptionId[transcription.id] || ""}
                          onChange={(e) =>
                            setFormatPromptByTranscriptionId((prev) => ({
                              ...prev,
                              [transcription.id]: e.target.value,
                            }))
                          }
                          disabled={loadingFormatPrompts || formatPrompts.length === 0}
                          className="bg-slate-800 border border-slate-700 rounded px-3 py-1 text-sm text-slate-100 disabled:text-slate-500"
                        >
                          <option value="">
                            {loadingFormatPrompts ? "Loading prompts..." : "Select prompt"}
                          </option>
                          {formatPrompts.map((prompt) => (
                            <option key={prompt.id} value={prompt.id}>
                              {prompt.name}
                            </option>
                          ))}
                        </select>
                      )}
                      {canAccessFormatingPage && (
                        <button
                          onClick={() => handleFormatAndOpen(transcription)}
                          disabled={
                            formatOpeningId === transcription.id ||
                            (!transcription.formattedText &&
                              !(formatPromptByTranscriptionId[transcription.id] || ""))
                          }
                          className="bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-white px-3 py-1 rounded text-sm font-medium transition-colors whitespace-nowrap"
                        >
                          {formatOpeningId === transcription.id
                            ? "Formatting..."
                            : transcription.formattedText
                            ? "Open Formatting"
                            : "Format"}
                        </button>
                      )}
                      {canDashboardEditHistory && (
                        <button
                          onClick={() => openEditModal(transcription)}
                          className="bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 px-3 py-1 rounded text-sm font-medium transition-colors whitespace-nowrap"
                        >
                          Edit
                        </button>
                      )}
                      {canDashboardEditHistory && (
                        <button
                          onClick={() => openHistory(transcription)}
                          className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1 rounded text-sm font-medium transition-colors whitespace-nowrap"
                        >
                          History
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {transcriptions.length > 9 && (
                <p className="text-center text-sm text-slate-500 pt-2">
                  Showing 9 of {transcriptions.length} transcriptions.
                  <button
                    onClick={() => router.push("/transcriptions")}
                    className="ml-1 text-emerald-400 hover:text-emerald-300 underline underline-offset-2 font-medium transition-colors"
                  >
                    View all
                  </button>
                </p>
              )}
            </div>
          )}
        </div>

        {profile.role === "ADMIN" && canAccessUsersPage && (
          <div className="mt-12">
            <h3 className="text-2xl font-bold text-white mb-4">User Management</h3>

            {userMetaError && (
              <div className="mb-4 p-4 bg-red-950 border border-red-700 rounded-lg text-red-200">
                {userMetaError}
              </div>
            )}

            <div className="grid lg:grid-cols-3 gap-6">
              <div className="lg:col-span-1 bg-slate-900 border border-slate-800 rounded-2xl p-6">
                <h4 className="text-lg font-semibold text-white mb-3">Usage & Limits</h4>
                {userMetaLoading ? (
                  <p className="text-slate-400">Loading limits...</p>
                ) : userMeta ? (
                  <div className="space-y-3 text-sm">
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Users</span>
                      <span>
                        {userMeta.counts.users} / {userMeta.limits.maxUsers ?? "Unlimited"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Admins</span>
                      <span>
                        {userMeta.counts.admins} / {userMeta.limits.maxAdmins ?? "Unlimited"}
                      </span>
                    </div>
                    <div className="text-slate-300">
                      <div className="flex items-center justify-between">
                        <span>Transcription Time</span>
                        <span>
                          {formatDuration(
                            liveUsageSeconds ?? userMeta.usage.transcriptionSeconds
                          )} / {" "}
                          {typeof userMeta.limits.maxTranscriptionHours === "number"
                            ? `${userMeta.limits.maxTranscriptionHours}h`
                            : "Unlimited"}
                        </span>
                      </div>
                      {typeof userMeta.limits.maxTranscriptionHours === "number" &&
                        userMeta.limits.maxTranscriptionHours > 0 && (
                          <div className="mt-2 h-2 bg-slate-800 rounded-full">
                            <div
                              className="h-2 rounded-full bg-emerald-500"
                              style={{
                                width: `${Math.min(
                                  ((liveUsageSeconds ??
                                    userMeta.usage.transcriptionSeconds) /
                                    (userMeta.limits.maxTranscriptionHours * 3600)) *
                                    100,
                                  100
                                )}%`,
                              }}
                            />
                          </div>
                        )}
                    </div>
                    <div className="text-xs text-slate-500">
                      Company: {userMeta.tenant.name || "Your company"}
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-500">No limits data available.</p>
                )}
              </div>

              <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-6">
                <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <h4 className="text-lg font-semibold text-white">Create User</h4>
                  <button
                    type="button"
                    onClick={() => router.push("/admin/users")}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 px-3 py-2 rounded-lg text-sm font-semibold transition-colors"
                  >
                    <Users className="h-4 w-4" />
                    <span>Manage Users</span>
                  </button>
                </div>

                {newUserError && (
                  <div className="mb-4 p-3 bg-red-950 border border-red-700 rounded-lg text-red-200 text-sm">
                    {newUserError}
                  </div>
                )}
                {newUserSuccess && (
                  <div className="mb-4 p-3 bg-emerald-950 border border-emerald-700 rounded-lg text-emerald-200 text-sm">
                    {newUserSuccess}
                  </div>
                )}

                <form onSubmit={handleCreateUser} className="grid gap-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm text-slate-300 mb-2">Name</label>
                      <input
                        type="text"
                        value={newUserName}
                        onChange={(e) => setNewUserName(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-sm text-slate-300 mb-2">Email</label>
                      <input
                        type="email"
                        value={newUserEmail}
                        onChange={(e) => setNewUserEmail(e.target.value)}
                        required
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm text-slate-300 mb-2">Temporary Password</label>
                    <div className="relative">
                      <input
                        type={showUserPassword ? "text" : "password"}
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                        required
                        minLength={8}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowUserPassword(!showUserPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-200"
                      >
                        {showUserPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </div>

                  <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-4">
                    <p className="text-sm font-semibold text-white mb-3">Access to Pages</p>
                    <div className="grid sm:grid-cols-2 gap-2 text-sm">
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.dashboard}
                          disabled={!companyAccessPolicy.pages.dashboard}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, dashboard: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Dashboard
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.record}
                          disabled={!companyAccessPolicy.pages.record}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, record: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Record Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.recordings}
                          disabled={!companyAccessPolicy.pages.recordings}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, recordings: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Recordings Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.transcriptions}
                          disabled={!companyAccessPolicy.pages.transcriptions}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, transcriptions: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Transcriptions Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.sessions}
                          disabled={!companyAccessPolicy.pages.sessions}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, sessions: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Sessions Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.formating}
                          disabled={!companyAccessPolicy.pages.formating}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, formating: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Formating Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.support}
                          disabled={!companyAccessPolicy.pages.support}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, support: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Support Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.profile}
                          disabled={!companyAccessPolicy.pages.profile}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, profile: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Profile Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.notifications}
                          disabled={!companyAccessPolicy.pages.notifications}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, notifications: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Notification Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.users}
                          disabled={!companyAccessPolicy.pages.users}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, users: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Users Page
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.pages.audit}
                          disabled={!companyAccessPolicy.pages.audit}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              pages: { ...prev.pages, audit: e.target.checked },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Audit Page
                      </label>
                    </div>

                    <p className="text-sm font-semibold text-white mt-4 mb-3">Feature Access</p>
                    <div className="grid sm:grid-cols-2 gap-2 text-sm">
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.dashboardUploadAudio}
                          disabled={!companyAccessPolicy.features.dashboardUploadAudio}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                dashboardUploadAudio: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Dashboard: Upload Audio
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.dashboardSelectSavedAudio}
                          disabled={!companyAccessPolicy.features.dashboardSelectSavedAudio}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                dashboardSelectSavedAudio: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Dashboard: Select Saved Audio
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.dashboardTranscribe}
                          disabled={!companyAccessPolicy.features.dashboardTranscribe}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                dashboardTranscribe: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Dashboard: Transcribe
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.dashboardEditTranscriptionHistory}
                          disabled={!companyAccessPolicy.features.dashboardEditTranscriptionHistory}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                dashboardEditTranscriptionHistory: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Dashboard: Edit Transcription History
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.formatingOpenSettings}
                          disabled={!companyAccessPolicy.features.formatingOpenSettings}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                formatingOpenSettings: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Formating: Open Settings
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.formatingGenerateFinalFormat}
                          disabled={!companyAccessPolicy.features.formatingGenerateFinalFormat}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                formatingGenerateFinalFormat: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Formating: Generate Final Format
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.usersEditAccess}
                          disabled={!companyAccessPolicy.features.usersEditAccess}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                usersEditAccess: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Users: Edit Access
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.usersDisable}
                          disabled={!companyAccessPolicy.features.usersDisable}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                usersDisable: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Users: Disable/Enable
                      </label>
                      <label className="flex items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          checked={newUserPermissions.features.usersDelete}
                          disabled={!companyAccessPolicy.features.usersDelete}
                          onChange={(e) =>
                            setNewUserPermissions((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                usersDelete: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        Users: Delete
                      </label>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={newUserSubmitting}
                    className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                  >
                    {newUserSubmitting ? "Creating..." : "Create User"}
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
