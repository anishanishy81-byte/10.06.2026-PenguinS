"use client";

import { useAuth } from "@/lib/auth-context";
import Navbar from "@/components/Navbar";
import { hasPageAccess } from "@/lib/permissions";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Mic, Pause, Plus, Save, Square, Trash2, UploadCloud } from "lucide-react";

type SessionStatus = "draft" | "completed";

type RecordingSession = {
  id: string;
  name: string;
  status: SessionStatus;
  duration: number;
  draftDownloadUrl: string | null;
  draftMimeType: string | null;
  updatedAt: string;
  createdAt: string;
  lockOwnerId?: string | null;
  lockOwnerName?: string | null;
  lockOwnerEmail?: string | null;
  lockPlatform?: string | null;
  lockExpiresAt?: string | null;
};

type RecorderState = "idle" | "recording";

type AudioInputOption = {
  deviceId: string;
  label: string;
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

const inferMimeFromName = (value?: string | null) => {
  if (!value) return null;
  const clean = value.split("?")[0] || value;
  const match = /\.([a-zA-Z0-9]+)$/.exec(clean.trim());
  if (!match) return null;
  return extensionToMime[match[1].toLowerCase()] || null;
};

const normalizeAudioBlob = (
  blob: Blob,
  mimeHint?: string | null,
  fileNameOrUrlHint?: string | null
) => {
  const preferredType =
    (mimeHint || "").trim() || inferMimeFromName(fileNameOrUrlHint) || "audio/mpeg";
  const blobType = (blob.type || "").trim().toLowerCase();
  const hasUsableType = blobType.startsWith("audio/") && blobType !== "audio/octet-stream";

  if (hasUsableType) {
    return blob;
  }

  return new Blob([blob], { type: preferredType });
};

const formatDuration = (seconds: number) => {
  const rounded = Math.max(0, Math.round(seconds));
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

const pickMimeType = () => {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/ogg",
    "audio/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
};

const getFocusedIsTypingElement = () => {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || el.isContentEditable;
};

const parseIsoDate = (value?: string | null) => {
  if (!value) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return ms;
};

const getSessionLockBadge = (session: RecordingSession, currentUserId?: string | null) => {
  const expiresAt = parseIsoDate(session.lockExpiresAt);
  const isActive = !!session.lockOwnerId && !!expiresAt && expiresAt > Date.now();

  if (!isActive) {
    return {
      text: "Available",
      tone: "available" as const,
    };
  }

  if (currentUserId && session.lockOwnerId === currentUserId) {
    return {
      text: "Opened by you",
      tone: "self" as const,
    };
  }

  const holder =
    (typeof session.lockOwnerName === "string" && session.lockOwnerName.trim()) ||
    (typeof session.lockOwnerEmail === "string" && session.lockOwnerEmail.trim()) ||
    "another user";

  const platform =
    session.lockPlatform === "desktop" ? "desktop" :
    session.lockPlatform === "web" ? "web" :
    "session";

  return {
    text: `Opened by ${holder} on ${platform}`,
    tone: "other" as const,
  };
};

const audioBufferToWavBlob = (buffers: AudioBuffer[]) => {
  const sampleRate = 16000;
  const channelCount = 1;
  const totalSamples = buffers.reduce(
    (sum, buf) => sum + Math.ceil((buf.duration || 0) * sampleRate),
    0
  );

  const pcm = new Float32Array(totalSamples);
  let offset = 0;

  for (const buffer of buffers) {
    const channel = buffer.getChannelData(0);
    const ratio = buffer.sampleRate / sampleRate;
    const targetLen = Math.ceil(channel.length / Math.max(ratio, 0.00001));
    for (let i = 0; i < targetLen; i += 1) {
      const src = Math.min(channel.length - 1, Math.floor(i * ratio));
      pcm[offset + i] = channel[src] || 0;
    }
    offset += targetLen;
  }

  const bytesPerSample = 2;
  const blockAlign = channelCount * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = pcm.length * bytesPerSample;
  const wav = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wav);

  const writeString = (pos: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(pos + i, value.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let index = 44;
  for (let i = 0; i < pcm.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(index, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    index += 2;
  }

  return new Blob([wav], { type: "audio/wav" });
};

const mergeBlobsToWav = async (blobs: Blob[]) => {
  if (blobs.length === 0) {
    return null;
  }

  if (blobs.length === 1) {
    return blobs[0];
  }

  const firstType = (blobs[0]?.type || "").trim().toLowerCase();
  const allSameAudioType =
    !!firstType &&
    firstType.startsWith("audio/") &&
    blobs.every((blob) => (blob.type || "").trim().toLowerCase() === firstType);

  const totalBytes = blobs.reduce(
    (sum, blob) => sum + (typeof blob.size === "number" ? Math.max(0, blob.size) : 0),
    0
  );
  const decodeThresholdBytes = 96 * 1024 * 1024;

  if (allSameAudioType && totalBytes >= decodeThresholdBytes) {
    return new Blob(blobs, { type: firstType });
  }

  const contextCtor =
    (window as any).AudioContext ||
    (window as any).webkitAudioContext;
  if (!contextCtor) {
    return new Blob(blobs, { type: blobs[0].type || "audio/webm" });
  }

  const context = new contextCtor();
  try {
    const buffers: AudioBuffer[] = [];
    for (const blob of blobs) {
      const arrayBuffer = await blob.arrayBuffer();
      const decoded = await context.decodeAudioData(arrayBuffer.slice(0));
      buffers.push(decoded);
    }
    return audioBufferToWavBlob(buffers);
  } catch (error) {
    if (allSameAudioType) {
      return new Blob(blobs, { type: firstType });
    }
    throw error;
  } finally {
    await context.close().catch(() => undefined);
  }
};

export default function SessionsPage() {
  const { user, profile, loading, setIdleLogoutExemption } = useAuth();
  const router = useRouter();

  const [sessions, setSessions] = useState<RecordingSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [completingSession, setCompletingSession] = useState(false);
  const [deletingSession, setDeletingSession] = useState(false);

  const [recorderState, setRecorderState] = useState<RecorderState>("idle");
  const [liveSeconds, setLiveSeconds] = useState(0);
  const [sessionNameInput, setSessionNameInput] = useState("");
  const [audioInputs, setAudioInputs] = useState<AudioInputOption[]>([]);
  const [selectedAudioInputId, setSelectedAudioInputId] = useState("");
  const [loadingAudioInputs, setLoadingAudioInputs] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const newSegmentBlobsRef = useRef<Blob[]>([]);
  const recorderStopPromiseRef = useRef<Promise<void> | null>(null);
  const recorderStopResolveRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);
  const liveOffsetRef = useRef<number>(0);
  const selectedSessionIdRef = useRef<string | null>(null);

  const [baseBlob, setBaseBlob] = useState<Blob | null>(null);
  const [newSegmentBlobs, setNewSegmentBlobs] = useState<Blob[]>([]);

  const [draftAudioPreviewUrl, setDraftAudioPreviewUrl] = useState<string | null>(null);
  const [patchedAudioPreviewUrl, setPatchedAudioPreviewUrl] = useState<string | null>(null);

  const selectedSession = useMemo(
    () => sessions.find((session) => session.id === selectedSessionId) || null,
    [sessions, selectedSessionId]
  );

  useEffect(() => {
    const shouldBlockIdleLogout =
      Boolean(selectedSessionId) || recorderState === "recording";
    setIdleLogoutExemption("sessions-open-session", shouldBlockIdleLogout);
    return () => {
      setIdleLogoutExemption("sessions-open-session", false);
    };
  }, [recorderState, selectedSessionId, setIdleLogoutExemption]);

  const totalDurationSeconds = (selectedSession?.duration || 0) + liveSeconds;

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const resetRecorder = useCallback(() => {
    clearTimer();
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {}
    }
    recorderRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    setLiveSeconds(0);
    liveOffsetRef.current = 0;
    chunksRef.current = [];
    setRecorderState("idle");
  }, [clearTimer]);

  useEffect(() => {
    return () => {
      if (draftAudioPreviewUrl) {
        URL.revokeObjectURL(draftAudioPreviewUrl);
      }
    };
  }, [draftAudioPreviewUrl]);

  useEffect(() => {
    return () => {
      if (patchedAudioPreviewUrl) {
        URL.revokeObjectURL(patchedAudioPreviewUrl);
      }
    };
  }, [patchedAudioPreviewUrl]);

  useEffect(() => {
    return () => resetRecorder();
  }, [resetRecorder]);

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (!hasPageAccess(profile.role, profile.permissions, "sessions")) {
      router.replace("/dashboard");
    }
  }, [loading, profile, router, user]);

  const fetchSessions = useCallback(async (options?: { silent?: boolean }) => {
    try {
      if (!options?.silent) {
        setLoadingSessions(true);
      }
      setError("");
      const token = await user?.getIdToken();
      const response = await fetch("/api/sessions", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to load sessions");
      }
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch (err: any) {
      setError(err?.message || "Failed to load sessions");
    } finally {
      if (!options?.silent) {
        setLoadingSessions(false);
      }
    }
  }, [user]);

  const acquireSessionLock = useCallback(
    async (sessionId: string, platform: "web" | "desktop" = "web") => {
      const token = await user?.getIdToken();
      const response = await fetch(`/api/sessions/${sessionId}/lock`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ platform }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409) {
          const openedBy =
            typeof data?.openedBy === "string" && data.openedBy.trim()
              ? data.openedBy.trim()
              : "another user";
          throw new Error(`This session is currently open by ${openedBy}.`);
        }

        throw new Error(data.error || "Failed to open session");
      }
    },
    [user]
  );

  const releaseSessionLock = useCallback(
    async (sessionId: string) => {
      const token = await user?.getIdToken();
      await fetch(`/api/sessions/${sessionId}/lock`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }).catch(() => undefined);
    },
    [user]
  );

  useEffect(() => {
    selectedSessionIdRef.current = selectedSessionId;
  }, [selectedSessionId]);

  useEffect(() => {
    newSegmentBlobsRef.current = newSegmentBlobs;
  }, [newSegmentBlobs]);

  useEffect(() => {
    if (user && profile) {
      fetchSessions();
    }
  }, [fetchSessions, profile, user]);

  useEffect(() => {
    if (!user || !profile) {
      return;
    }

    const interval = setInterval(() => {
      if (selectedSessionIdRef.current) {
        return;
      }
      void fetchSessions({ silent: true });
    }, 12_000);

    return () => clearInterval(interval);
  }, [fetchSessions, profile, user]);

  const waitForRecorderFlush = useCallback(async () => {
    if (!recorderStopPromiseRef.current) {
      return;
    }
    await recorderStopPromiseRef.current;
    await new Promise<void>((resolve) => {
      setTimeout(() => resolve(), 0);
    });
  }, []);

  const refreshAudioInputs = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }

    setLoadingAudioInputs(true);
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === "audioinput");
      const options = mics.map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Microphone ${index + 1}`,
      }));
      setAudioInputs(options);

      if (
        selectedAudioInputId &&
        !options.some((option) => option.deviceId === selectedAudioInputId)
      ) {
        setSelectedAudioInputId("");
      }

      if (!selectedAudioInputId && options.length > 0) {
        setSelectedAudioInputId(options[0].deviceId);
      }
    } catch {
      // ignore device enumeration errors
    } finally {
      setLoadingAudioInputs(false);
    }
  }, [selectedAudioInputId]);

  useEffect(() => {
    void refreshAudioInputs();
    const handleDeviceChange = () => {
      void refreshAudioInputs();
    };

    navigator.mediaDevices?.addEventListener?.("devicechange", handleDeviceChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", handleDeviceChange);
    };
  }, [refreshAudioInputs]);

  const loadSessionDraftBlob = useCallback(async (session: RecordingSession | null) => {
    setBaseBlob(null);
    newSegmentBlobsRef.current = [];
    setNewSegmentBlobs([]);
    setLiveSeconds(0);
    if (draftAudioPreviewUrl) {
      URL.revokeObjectURL(draftAudioPreviewUrl);
      setDraftAudioPreviewUrl(null);
    }

    if (!session?.draftDownloadUrl) {
      return;
    }

    try {
      const token = await user?.getIdToken();
      let response = await fetch(`/api/sessions/${session.id}/audio`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        response = await fetch(session.draftDownloadUrl);
        if (!response.ok) {
          throw new Error("Failed to load draft audio");
        }
      }

      const blob = await response.blob();
      const normalizedBlob = normalizeAudioBlob(
        blob,
        session.draftMimeType,
        session.draftDownloadUrl
      );
      setBaseBlob(normalizedBlob);
      const url = URL.createObjectURL(normalizedBlob);
      setDraftAudioPreviewUrl(url);
    } catch {
      setError("Could not load existing draft audio. You can still continue recording.");
    }
  }, [draftAudioPreviewUrl, user]);

  const renameSession = useCallback(
    async (sessionId: string, nextNameRaw: string) => {
      const current = sessions.find((item) => item.id === sessionId);
      const fallbackName =
        (current?.name && current.name.trim()) ||
        `Session ${new Date().toLocaleString()}`;
      const nextName = nextNameRaw.trim() || fallbackName;

      if (current && current.name === nextName) {
        return nextName;
      }

      const token = await user?.getIdToken();
      const response = await fetch(`/api/sessions/${sessionId}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: nextName }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to update session name");
      }

      const updatedName =
        typeof data?.session?.name === "string" && data.session.name.trim()
          ? data.session.name.trim()
          : nextName;

      setSessions((prev) =>
        prev.map((item) =>
          item.id === sessionId
            ? {
                ...item,
                name: updatedName,
              }
            : item
        )
      );

      return updatedName;
    },
    [sessions, user]
  );

  const selectSession = useCallback(
    async (session: RecordingSession) => {
      const previousSelectedSessionId = selectedSessionIdRef.current;
      if (previousSelectedSessionId === session.id) {
        return;
      }

      try {
        setError("");
        await acquireSessionLock(session.id, "web");
      } catch (err: any) {
        const message = err?.message || "Failed to open session";
        setError(message);
        if (typeof window !== "undefined") {
          window.alert(message);
        }
        return;
      }

      if (previousSelectedSessionId && previousSelectedSessionId !== session.id) {
        await releaseSessionLock(previousSelectedSessionId);
      }

      resetRecorder();
      setSelectedSessionId(session.id);
      setSessionNameInput(session.name || "");
      setNotice("");
      setError("");
      liveOffsetRef.current = 0;
      await loadSessionDraftBlob(session);
    },
    [acquireSessionLock, loadSessionDraftBlob, releaseSessionLock, resetRecorder]
  );

  useEffect(() => {
    if (!selectedSessionId) {
      return;
    }

    const interval = setInterval(() => {
      void acquireSessionLock(selectedSessionId, "web").catch((err: any) => {
        const message = err?.message || "Session lock was lost.";
        setError(message);
      });
    }, 15_000);

    return () => clearInterval(interval);
  }, [acquireSessionLock, selectedSessionId]);

  useEffect(() => {
    return () => {
      const activeSessionId = selectedSessionIdRef.current;
      if (activeSessionId) {
        void releaseSessionLock(activeSessionId);
      }
    };
  }, [releaseSessionLock]);

  const createSession = useCallback(async () => {
    try {
      setCreatingSession(true);
      setError("");
      const token = await user?.getIdToken();
      const response = await fetch("/api/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to create session");
      }

      const created = data.session as RecordingSession;
      setSessions((prev) => [created, ...prev]);
      await selectSession(created);
    } catch (err: any) {
      setError(err?.message || "Failed to create session");
    } finally {
      setCreatingSession(false);
    }
  }, [selectSession, user]);

  const startRecording = useCallback(async () => {
    if (!selectedSession) {
      setError("Select a session first.");
      return;
    }

    try {
      setError("");
      const updatedName = await renameSession(selectedSession.id, sessionNameInput);
      setSessionNameInput(updatedName);

      const audioConstraints: MediaTrackConstraints | boolean = selectedAudioInputId
        ? { deviceId: { exact: selectedAudioInputId } }
        : true;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      streamRef.current = stream;

      // Refresh devices after permission grant so labels appear in browsers that hide labels pre-consent.
      void refreshAudioInputs();

      const mimeType = pickMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorderStopPromiseRef.current = new Promise<void>((resolve) => {
        recorderStopResolveRef.current = resolve;
      });
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        try {
          const mime = recorder.mimeType || mimeType || "audio/webm";
          const blob = new Blob(chunksRef.current, { type: mime });
          if (blob.size > 0) {
            const next = [...newSegmentBlobsRef.current, blob];
            newSegmentBlobsRef.current = next;
            setNewSegmentBlobs(next);
          }
        } finally {
          const resolve = recorderStopResolveRef.current;
          recorderStopResolveRef.current = null;
          recorderStopPromiseRef.current = null;
          if (resolve) {
            resolve();
          }
        }
        chunksRef.current = [];
      };

      recorder.start(400);
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      liveOffsetRef.current = liveSeconds;
      setRecorderState("recording");

      clearTimer();
      timerRef.current = setInterval(() => {
        const elapsed = Math.max(0, (Date.now() - startedAtRef.current) / 1000);
        setLiveSeconds(liveOffsetRef.current + elapsed);
      }, 250);
    } catch (err: any) {
      setError(err?.message || "Failed to start recording");
    }
  }, [
    clearTimer,
    liveSeconds,
    refreshAudioInputs,
    renameSession,
    selectedAudioInputId,
    selectedSession,
    sessionNameInput,
  ]);

  const stopRecording = useCallback(() => {
    clearTimer();
    const elapsed = Math.max(0, (Date.now() - startedAtRef.current) / 1000);
    const nextLiveSeconds = liveOffsetRef.current + elapsed;
    setLiveSeconds(nextLiveSeconds);
    liveOffsetRef.current = nextLiveSeconds;

    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    recorderRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    setRecorderState("idle");
  }, [clearTimer]);

  const buildMergedBlob = useCallback(async () => {
    const parts: Blob[] = [];
    if (baseBlob) {
      parts.push(baseBlob);
    }
    for (const part of newSegmentBlobsRef.current) {
      parts.push(part);
    }
    return mergeBlobsToWav(parts);
  }, [baseBlob]);

  const uploadBlobToSignedUrl = useCallback(
    (uploadUrl: string, blob: Blob, mimeType: string) =>
      new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.timeout = 60 * 60 * 1000;

        xhr.addEventListener("load", () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
            return;
          }

          reject(new Error("Direct upload failed while sending audio."));
        });

        xhr.addEventListener("error", () => {
          reject(new Error("Network error during direct audio upload."));
        });

        xhr.addEventListener("timeout", () => {
          reject(new Error("Audio upload timed out. Please retry."));
        });

        xhr.open("PUT", uploadUrl, true);
        xhr.setRequestHeader("Content-Type", mimeType || "application/octet-stream");
        xhr.send(blob);
      }),
    []
  );

  const uploadDraftViaDirectStorage = useCallback(
    async ({
      sessionId,
      merged,
      duration,
      token,
    }: {
      sessionId: string;
      merged: Blob;
      duration: number;
      token: string;
    }) => {
      const mimeType = merged.type || "audio/wav";

      const initResponse = await fetch(
        `/api/sessions/${sessionId}/audio?transport=direct-init`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ mimeType }),
        }
      );

      const initData = await initResponse.json().catch(() => ({}));
      if (!initResponse.ok) {
        throw new Error(initData.error || "Failed to initialize draft upload");
      }

      const uploadUrl =
        typeof initData?.uploadUrl === "string" ? initData.uploadUrl.trim() : "";
      const storagePath =
        typeof initData?.storagePath === "string" ? initData.storagePath.trim() : "";
      const uploadMime =
        typeof initData?.mimeType === "string" && initData.mimeType.trim()
          ? initData.mimeType.trim()
          : mimeType;

      if (!uploadUrl || !storagePath) {
        throw new Error("Failed to initialize draft upload session");
      }

      await uploadBlobToSignedUrl(uploadUrl, merged, uploadMime);

      const completeResponse = await fetch(
        `/api/sessions/${sessionId}/audio?transport=direct-complete`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            storagePath,
            duration,
            mimeType: uploadMime,
          }),
        }
      );

      const completeData = await completeResponse.json().catch(() => ({}));
      if (!completeResponse.ok) {
        throw new Error(completeData.error || "Failed to finalize draft upload");
      }
    },
    [uploadBlobToSignedUrl]
  );

  const publishRecordingViaDirectStorage = useCallback(
    async ({
      name,
      merged,
      duration,
      token,
    }: {
      name: string;
      merged: Blob;
      duration: number;
      token: string;
    }) => {
      const initResponse = await fetch("/api/recordings/upload-session", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fileName: `${name || "Session recording"}.wav`,
          mimeType: merged.type || "application/octet-stream",
          fileSize: merged.size,
          duration,
        }),
      });

      const initData = await initResponse.json().catch(() => ({}));
      if (!initResponse.ok) {
        throw new Error(initData.error || "Failed to initialize recording upload");
      }

      const uploadUrl =
        typeof initData?.uploadUrl === "string" ? initData.uploadUrl.trim() : "";
      const recordingId =
        typeof initData?.recordingId === "string" ? initData.recordingId.trim() : "";

      if (!uploadUrl || !recordingId) {
        throw new Error("Failed to initialize recording upload session");
      }

      await uploadBlobToSignedUrl(
        uploadUrl,
        merged,
        merged.type || "application/octet-stream"
      );

      return recordingId;
    },
    [uploadBlobToSignedUrl]
  );

  useEffect(() => {
    let active = true;
    let nextObjectUrl: string | null = null;

    const refreshPatchedPreview = async () => {
      const hasAudio = !!baseBlob || newSegmentBlobs.length > 0;
      if (!hasAudio) {
        setPatchedAudioPreviewUrl((previous) => {
          if (previous) {
            URL.revokeObjectURL(previous);
          }
          return null;
        });
        return;
      }

      const merged = await buildMergedBlob();
      if (!merged) {
        setPatchedAudioPreviewUrl((previous) => {
          if (previous) {
            URL.revokeObjectURL(previous);
          }
          return null;
        });
        return;
      }

      nextObjectUrl = URL.createObjectURL(merged);
      if (!active) {
        URL.revokeObjectURL(nextObjectUrl);
        return;
      }

      setPatchedAudioPreviewUrl((previous) => {
        if (previous) {
          URL.revokeObjectURL(previous);
        }
        return nextObjectUrl;
      });
    };

    void refreshPatchedPreview();

    return () => {
      active = false;
      if (nextObjectUrl) {
        URL.revokeObjectURL(nextObjectUrl);
      }
    };
  }, [baseBlob, buildMergedBlob, newSegmentBlobs]);

  const saveDraft = async () => {
    if (!selectedSession) {
      setError("Select a session first.");
      return;
    }
    if (recorderState === "recording") {
      setError("Stop recording before saving draft.");
      return;
    }

    await waitForRecorderFlush();
    const merged = await buildMergedBlob();
    if (!merged) {
      setError("No audio available to save.");
      return;
    }

    try {
      setSavingDraft(true);
      setError("");
      const updatedName = await renameSession(selectedSession.id, sessionNameInput);
      setSessionNameInput(updatedName);

      const token = await user?.getIdToken();
      if (!token) {
        throw new Error("Your session has expired. Please sign in again.");
      }

      const roundedDuration = Math.max(0, Math.round(totalDurationSeconds));
      try {
        await uploadDraftViaDirectStorage({
          sessionId: selectedSession.id,
          merged,
          duration: roundedDuration,
          token,
        });
      } catch {
        const formData = new FormData();
        formData.append("audio", merged, `${updatedName || "session"}.wav`);
        formData.append("duration", String(roundedDuration));

        const response = await fetch(`/api/sessions/${selectedSession.id}/audio`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || "Failed to save draft");
        }
      }

      setBaseBlob(merged);
      newSegmentBlobsRef.current = [];
      setNewSegmentBlobs([]);
      setLiveSeconds(0);
      setNotice("Draft saved.");
      await fetchSessions();
      await releaseSessionLock(selectedSession.id);
      selectedSessionIdRef.current = null;
      setSelectedSessionId(null);
      setSessionNameInput("");
      liveOffsetRef.current = 0;
    } catch (err: any) {
      setError(err?.message || "Failed to save draft");
    } finally {
      setSavingDraft(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!selectedSessionId) return;
      if (getFocusedIsTypingElement()) return;

      if (event.code === "Space") {
        if (event.repeat) return;

        event.preventDefault();
        if (recorderState === "recording") {
          stopRecording();
        } else {
          startRecording();
        }
        return;
      }

      if (event.code === "Enter") {
        if (event.repeat) return;
        if (recorderState === "recording") return;

        event.preventDefault();
        void saveDraft();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [recorderState, saveDraft, selectedSessionId, startRecording, stopRecording]);

  const completeSession = useCallback(async () => {
    if (!selectedSession) {
      setError("Select a session first.");
      return;
    }
    if (recorderState === "recording") {
      setError("Stop recording before completing the session.");
      return;
    }

    await waitForRecorderFlush();
    const merged = await buildMergedBlob();
    if (!merged) {
      setError("No audio to publish.");
      return;
    }

    try {
      setCompletingSession(true);
      setError("");
      setNotice("");
      const updatedName = await renameSession(selectedSession.id, sessionNameInput);
      setSessionNameInput(updatedName);

      const token = await user?.getIdToken();
      if (!token) {
        throw new Error("Your session has expired. Please sign in again.");
      }

      const roundedDuration = Math.max(0, Math.round(totalDurationSeconds));
      let recordingId = "";

      try {
        recordingId = await publishRecordingViaDirectStorage({
          name: updatedName || "Session recording",
          merged,
          duration: roundedDuration,
          token,
        });
      } catch {
        const formData = new FormData();
        formData.append("audio", merged, `${updatedName || "Session recording"}.wav`);
        formData.append("name", updatedName || "Session recording");
        formData.append("duration", String(roundedDuration));

        const saveRecordingResponse = await fetch("/api/recordings", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        });

        const saveRecordingData = await saveRecordingResponse.json().catch(() => ({}));
        if (!saveRecordingResponse.ok) {
          throw new Error(saveRecordingData.error || "Failed to publish recording");
        }

        recordingId =
          typeof saveRecordingData?.recording?.id === "string"
            ? saveRecordingData.recording.id
            : "";
      }

      if (!recordingId) {
        throw new Error("Recording published but ID missing.");
      }

      const completeResponse = await fetch(`/api/sessions/${selectedSession.id}/complete`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ recordingId }),
      });

      const completeData = await completeResponse.json().catch(() => ({}));
      if (!completeResponse.ok) {
        throw new Error(completeData.error || "Failed to mark session complete");
      }

      setNotice("Session completed and published to Recordings.");
      await releaseSessionLock(selectedSession.id);
      selectedSessionIdRef.current = null;
      setSelectedSessionId(null);
      setSessionNameInput("");
      setBaseBlob(null);
      newSegmentBlobsRef.current = [];
      setNewSegmentBlobs([]);
      setLiveSeconds(0);
      await fetchSessions();
    } catch (err: any) {
      setError(err?.message || "Failed to complete session");
    } finally {
      setCompletingSession(false);
    }
  }, [
    buildMergedBlob,
    fetchSessions,
    recorderState,
    renameSession,
    waitForRecorderFlush,
    selectedSession,
    sessionNameInput,
    totalDurationSeconds,
    releaseSessionLock,
    publishRecordingViaDirectStorage,
    user,
  ]);

  const deleteSession = useCallback(async () => {
    if (!selectedSession) {
      setError("Select a session first.");
      return;
    }
    if (recorderState === "recording") {
      setError("Stop recording before deleting the session.");
      return;
    }

    const confirmed = window.confirm(
      `Delete session \"${selectedSession.name}\" permanently? This cannot be undone.`
    );
    if (!confirmed) {
      return;
    }

    try {
      setDeletingSession(true);
      setError("");
      setNotice("");

      const token = await user?.getIdToken();
      const response = await fetch(`/api/sessions/${selectedSession.id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to delete session");
      }

      await releaseSessionLock(selectedSession.id);
      setSessions((prev) => prev.filter((entry) => entry.id !== selectedSession.id));
      selectedSessionIdRef.current = null;
      setSelectedSessionId(null);
      setSessionNameInput("");
      setBaseBlob(null);
      newSegmentBlobsRef.current = [];
      setNewSegmentBlobs([]);
      setLiveSeconds(0);
      liveOffsetRef.current = 0;
      setNotice("Session deleted.");
    } catch (err: any) {
      setError(err?.message || "Failed to delete session");
    } finally {
      setDeletingSession(false);
    }
  }, [recorderState, releaseSessionLock, selectedSession, user]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <Loader2 className="h-10 w-10 text-emerald-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 marketing-dashboard-theme pt-24">
      <Navbar />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">Sessions</h1>
            <p className="text-sm text-slate-600 mt-1">
              Draft sessions stay private until you complete and publish them.
            </p>
          </div>
          <button
            onClick={createSession}
            disabled={creatingSession}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-4 py-2 disabled:opacity-60"
          >
            {creatingSession ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            New Session
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {notice}
          </div>
        )}

        <div className="grid lg:grid-cols-[320px,1fr] gap-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-700 mb-3">Open Draft Sessions</h2>
            {loadingSessions ? (
              <div className="text-sm text-slate-500">Loading sessions...</div>
            ) : sessions.length === 0 ? (
              <div className="text-sm text-slate-500">No draft sessions yet.</div>
            ) : (
              <div className="space-y-2">
                {sessions.map((session) => (
                  <button
                    key={session.id}
                    onClick={() => selectSession(session)}
                    disabled={selectedSessionId === session.id}
                    className={`w-full text-left rounded-xl border px-3 py-2 transition-colors ${
                      selectedSessionId === session.id
                        ? "border-emerald-400 bg-emerald-50"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    {(() => {
                      const badge = getSessionLockBadge(session, user?.uid || null);
                      const badgeClass =
                        badge.tone === "self"
                          ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                          : badge.tone === "other"
                          ? "bg-red-50 border-red-200 text-red-700"
                          : "bg-slate-50 border-slate-200 text-slate-600";

                      return (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium truncate">{session.name}</p>
                            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${badgeClass}`}>
                              {badge.text}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">
                            {formatDuration(session.duration || 0)} · {new Date(session.updatedAt).toLocaleString()}
                          </p>
                        </>
                      );
                    })()}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            {!selectedSession ? (
              <div className="text-sm text-slate-500">Select a session to start or continue recording.</div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 uppercase tracking-wide">Current Session</p>
                    <h3 className="text-xl font-semibold mt-1">{selectedSession.name}</h3>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2">
                    <p className="text-xs text-slate-500">Total Duration</p>
                    <p className="text-lg font-semibold text-emerald-700">{formatDuration(totalDurationSeconds)}</p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                  Press <span className="font-semibold text-slate-900">Space</span> to start/pause recording and <span className="font-semibold text-slate-900">Enter</span> to save draft.
                </div>

                <div>
                  <label className="block text-xs text-slate-500 uppercase tracking-wide mb-1">Session Name</label>
                  <input
                    type="text"
                    value={sessionNameInput}
                    onChange={(e) => setSessionNameInput(e.target.value)}
                    placeholder="Enter custom session name"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-500 uppercase tracking-wide mb-1">Microphone</label>
                  <select
                    value={selectedAudioInputId}
                    onChange={(e) => setSelectedAudioInputId(e.target.value)}
                    disabled={recorderState === "recording" || loadingAudioInputs}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60"
                  >
                    {audioInputs.length === 0 ? (
                      <option value="">Default microphone</option>
                    ) : (
                      audioInputs.map((input) => (
                        <option key={input.deviceId} value={input.deviceId}>
                          {input.label}
                        </option>
                      ))
                    )}
                  </select>
                  <p className="mt-1 text-xs text-slate-500">
                    {loadingAudioInputs
                      ? "Detecting connected microphones..."
                      : `${audioInputs.length || 1} microphone${audioInputs.length === 1 ? "" : "s"} available`}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Draft Audio Preview</p>
                  {patchedAudioPreviewUrl || draftAudioPreviewUrl || selectedSession.draftDownloadUrl ? (
                    <audio
                      controls
                      src={
                        patchedAudioPreviewUrl ||
                        draftAudioPreviewUrl ||
                        selectedSession.draftDownloadUrl ||
                        undefined
                      }
                      className="w-full"
                    />
                  ) : (
                    <p className="text-sm text-slate-500">No saved draft audio yet.</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {recorderState === "recording" ? (
                    <button
                      onClick={stopRecording}
                      className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-white font-semibold px-4 py-2"
                    >
                      <Pause className="h-4 w-4" />
                      Pause Recording
                    </button>
                  ) : (
                    <button
                      onClick={startRecording}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-4 py-2"
                    >
                      <Mic className="h-4 w-4" />
                      Start Recording
                    </button>
                  )}

                  <button
                    onClick={saveDraft}
                    disabled={savingDraft || recorderState === "recording"}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 disabled:opacity-60"
                  >
                    {savingDraft ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Save Draft
                  </button>

                  <button
                    onClick={completeSession}
                    disabled={completingSession || recorderState === "recording"}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold px-4 py-2 disabled:opacity-60"
                  >
                    {completingSession ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                    Complete Session
                  </button>

                  <button
                    onClick={deleteSession}
                    disabled={deletingSession || recorderState === "recording" || savingDraft || completingSession}
                    className="inline-flex items-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold px-4 py-2 disabled:opacity-60"
                  >
                    {deletingSession ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    Delete Session
                  </button>
                </div>

                <div className="grid sm:grid-cols-3 gap-3 text-sm">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-slate-500">Draft Audio</p>
                    <p className="text-slate-900 font-medium">{baseBlob ? "Loaded" : "None"}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-slate-500">New Segments</p>
                    <p className="text-slate-900 font-medium">{newSegmentBlobs.length}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-slate-500">Recorder State</p>
                    <p className="text-slate-900 font-medium inline-flex items-center gap-2">
                      {recorderState === "recording" ? <Square className="h-3.5 w-3.5 text-red-400" /> : <Pause className="h-3.5 w-3.5 text-slate-400" />}
                      {recorderState}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
