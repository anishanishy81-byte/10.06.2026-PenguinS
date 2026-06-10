"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

interface SpeechRecognitionEvent extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultList;
}
interface SpeechRecognitionResultList {
  readonly length: number;
  item(index: number): SpeechRecognitionResult;
  [index: number]: SpeechRecognitionResult;
}
interface SpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  item(index: number): SpeechRecognitionAlternative;
  [index: number]: SpeechRecognitionAlternative;
}
interface SpeechRecognitionAlternative {
  readonly transcript: string;
  readonly confidence: number;
}
interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string;
  readonly message: string;
}
interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

import { useAuth } from "@/lib/auth-context";
import Navbar from "@/components/Navbar";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useCallback } from "react";
import { hasPageAccess } from "@/lib/permissions";
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Flag,
  Hand,
  HardDrive,
  Mic,
  Pause,
  Play,
  Save,
  SquareX,
  Trash2,
  User,
} from "lucide-react";

type RecordingState = "idle" | "listening" | "recording" | "paused" | "finalized";
type Command = "start" | "stop";
type RecordingMode = "hands-free" | "manual";

type ChunkEntry = {
  blob: Blob;
  startMs: number;
  endMs: number;
};

type TimeWindow = {
  startMs: number;
  endMs: number;
};

const COMMAND_DEBOUNCE_MS = 60;
const COMMAND_EXCLUDE_PRE_MS = 1600;
const COMMAND_EXCLUDE_POST_MS = 450;
const TIMESLICE_MS = 1000;
const COMMAND_CONTEXT_WORDS = 6;
const DIRECT_START_REGEX = /\bhey\s+(?:penguin|pengin|pengwin|pengwen|pengwinn|pengguin)\s+start\b/;
const DIRECT_STOP_REGEX = /\bhey\s+(?:penguin|pengin|pengwin|pengwen|pengwinn|pengguin)\s+stop\b/;

// Mobile browsers kill SpeechRecognition aggressively.
// Strategy: on mobile use continuous=false (cleaner per-utterance sessions), restart
// instantly after clean endings, and only apply backoff after real errors.
const IS_MOBILE = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile|webOS/i.test(navigator.userAgent);

// Mobile: clean end (no preceding error) restarts in 30 ms — barely perceptible.
// Only error-preceded endings backoff, capped at 500 ms.
const RECOG_MOBILE_CLEAN_RESTART_MS = 30;
const RECOG_MOBILE_ERROR_MAX_BACKOFF_MS = 500;

// Desktop: clean onend should restart quickly; only real errors should back off.
const RECOG_DESKTOP_CLEAN_RESTART_MS = 30;
const RECOG_DESKTOP_INITIAL_BACKOFF_MS = 100;
const RECOG_DESKTOP_ERROR_MAX_BACKOFF_MS = 3000;

// Grace period before the UI shows the red dot.
// 4 s on mobile hides all normal restart gaps so the dot stays green.
const LISTENER_GRACE_MS = IS_MOBILE ? 4000 : 800;

// Watchdog: force-restart recognition if silent or dead.
const WATCHDOG_SILENCE_MS = IS_MOBILE ? 4000 : 10000;
const WATCHDOG_INTERVAL_MS = IS_MOBILE ? 2000 : 4000;
const DEVICE_REFRESH_INTERVAL_MS = 2000;
const HANDS_FREE_UNDER_EVALUATION = true;

function hasSpeechRecognition(): boolean {
  if (typeof window === "undefined") return false;
  return !!(
    (window as any).SpeechRecognition ||
    (window as any).webkitSpeechRecognition
  );
}

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/ogg",
    "audio/mp4",
    "audio/mpeg",
    "audio/wav",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function overlaps(a: TimeWindow, b: TimeWindow): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

function normalizeSpeech(text: string): string {
  const lowered = text
    .toLowerCase()
    .replace(/heypenguin/g, "hey penguin")
    .replace(
      /\b(penguin|pengin|pengwin|pengwen|pengwinn|pengguin)(start|stop)\b/g,
      "$1 $2"
    );

  return lowered
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectCommand(text: string): Command | null {
  const normalized = normalizeSpeech(text);

  if (!normalized) return null;

  if (DIRECT_START_REGEX.test(normalized)) return "start";
  if (DIRECT_STOP_REGEX.test(normalized)) return "stop";

  return null;
}

export default function RecordPage() {
  const { user, profile, loading, setIdleLogoutExemption } = useAuth();
  const router = useRouter();

  const [state, setState] = useState<RecordingState>("idle");
  const [error, setError] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [fileName, setFileName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState("");
  const [saveError, setSaveError] = useState("");
  const [voiceLog, setVoiceLog] = useState<string[]>([]);
  const [lastCommand, setLastCommand] = useState<Command | null>(null);
  const [, setWakeArmed] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(true);
  const [recordingMode, setRecordingMode] = useState<RecordingMode>("manual");
  const handsFreeEnabled = !HANDS_FREE_UNDER_EVALUATION && recordingMode === "hands-free";

  useEffect(() => {
    if (HANDS_FREE_UNDER_EVALUATION && recordingMode !== "manual") {
      setRecordingMode("manual");
    }
  }, [recordingMode]);

  useEffect(() => {
    const shouldBlockIdleLogout = state !== "idle" && state !== "finalized";
    setIdleLogoutExemption("record-active-session", shouldBlockIdleLogout);
    return () => {
      setIdleLogoutExemption("record-active-session", false);
    };
  }, [setIdleLogoutExemption, state]);

  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const recognitionAliveRef = useRef(false);
  const sessionActiveRef = useRef(false);
  const chunksRef = useRef<ChunkEntry[]>([]);
  const excludedWindowsRef = useRef<TimeWindow[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(0);
  const totalPausedMsRef = useRef<number>(0);
  const pauseStartMsRef = useRef<number>(0);
  const mimeTypeRef = useRef<string>("");
  const stateRef = useRef<RecordingState>("idle");
  const lastCommandTimeRef = useRef<number>(0);
  const lastCommandRef = useRef<Command | null>(null);
  const speechContextRef = useRef<string>("");
  const recordingBoundaryMsRef = useRef<number>(0);
  const watchdogRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastRecogEventRef = useRef<number>(Date.now());
  const consecutiveFailsRef = useRef<number>(0);
  const restartingRecogRef = useRef(false);
  /** Tracks whether the last SpeechRecognition error was a real failure (not no-speech/aborted). */
  const lastRecogEndWasErrorRef = useRef(false);
  const startRecognitionRef = useRef<() => void>(() => {});
  const executeCommandRef = useRef<(cmd: Command, isManual?: boolean) => void>(() => {});
  const listenerGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeArmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [listenerAlive, setListenerAlive] = useState(false);
  const [permissionState, setPermissionState] = useState<"unknown" | "prompt" | "granted" | "denied">("unknown");

  /* ── Microphone device selection ── */
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [devicesLoading, setDevicesLoading] = useState(false);

  /** Enumerate audio-input devices. Needs mic permission first on some browsers. */
  const refreshDevices = useCallback(async (options?: { showLoading?: boolean }) => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    const showLoading = options?.showLoading ?? false;
    if (showLoading) setDevicesLoading(true);
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === "audioinput");
      setAudioDevices(mics);
      // If previously selected device disappeared, reset to default
      if (selectedDeviceId && !mics.some((d) => d.deviceId === selectedDeviceId)) {
        setSelectedDeviceId("");
      }
      // Auto-select if only one device
      if (mics.length === 1 && !selectedDeviceId) {
        setSelectedDeviceId(mics[0].deviceId);
      }
    } catch {
      /* ignore */
    } finally {
      if (showLoading) setDevicesLoading(false);
    }
  }, [selectedDeviceId]);

  // Enumerate devices on mount and when permission changes
  useEffect(() => {
    refreshDevices();
    // Listen for device (dis)connections
    const handler = () => refreshDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", handler);

    // Some browsers/OS combinations (notably AUX/headset plug events)
    // do not reliably emit `devicechange`, so also poll periodically.
    const poll = setInterval(() => {
      refreshDevices();
    }, DEVICE_REFRESH_INTERVAL_MS);

    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", handler);
      clearInterval(poll);
    };
  }, [refreshDevices, permissionState]);

  const setRecordingState = useCallback((next: RecordingState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    setVoiceSupported(hasSpeechRecognition());
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (!hasPageAccess(profile.role, profile.permissions, "record")) {
      router.replace("/dashboard");
    }
  }, [loading, profile, router, user]);

  const addLog = useCallback((msg: string) => {
    setVoiceLog((prev) => [...prev.slice(-29), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setElapsedSeconds(
        Math.max(0, (Date.now() - startTimeRef.current - totalPausedMsRef.current) / 1000)
      );
    }, 200);
  }, []);

  const stopWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearInterval(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  const clearListenerGrace = useCallback(() => {
    if (listenerGraceTimerRef.current) {
      clearTimeout(listenerGraceTimerRef.current);
      listenerGraceTimerRef.current = null;
    }
  }, []);

  const clearWakeWindow = useCallback(() => {
    setWakeArmed(false);
    if (wakeArmTimerRef.current) {
      clearTimeout(wakeArmTimerRef.current);
      wakeArmTimerRef.current = null;
    }
  }, []);

  const stopRecognition = useCallback(() => {
    sessionActiveRef.current = false;
    stopWatchdog();
    clearListenerGrace();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }
    clearWakeWindow();
    recognitionAliveRef.current = false;
    restartingRecogRef.current = false;
    setListenerAlive(false);
  }, [stopWatchdog, clearListenerGrace, clearWakeWindow]);

  const teardownAll = useCallback(() => {
    sessionActiveRef.current = false;

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;

    stopRecognition();
    stopTimer();

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, [stopRecognition, stopTimer]);

  useEffect(() => {
    return () => {
      clearWakeWindow();
      teardownAll();
    };
  }, [clearWakeWindow, teardownAll]);

  const addCommandExclusionWindow = useCallback((atMs: number) => {
    excludedWindowsRef.current.push({
      startMs: Math.max(0, atMs - COMMAND_EXCLUDE_PRE_MS),
      endMs: atMs + COMMAND_EXCLUDE_POST_MS,
    });
  }, []);

  const assembleAudio = useCallback(() => {
    if (!chunksRef.current.length) {
      setError('No audio was recorded. Say "start" first.');
      setRecordingState("idle");
      return;
    }

    const filtered = chunksRef.current.filter((chunk) => {
      const chunkWindow: TimeWindow = { startMs: chunk.startMs, endMs: chunk.endMs };
      for (const excluded of excludedWindowsRef.current) {
        if (overlaps(chunkWindow, excluded)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      setError("No usable audio remained after command removal.");
      setRecordingState("idle");
      return;
    }

    const blob = new Blob(filtered.map((chunk) => chunk.blob), {
      type: mimeTypeRef.current || "audio/webm",
    });

    if (blob.size < 100) {
      setError("Recording too short or empty.");
      setRecordingState("idle");
      return;
    }

    const activeMs = filtered.reduce(
      (total, chunk) => total + Math.max(0, chunk.endMs - chunk.startMs),
      0
    );
    setElapsedSeconds(activeMs / 1000);

    const url = URL.createObjectURL(blob);
    setAudioBlob(blob);
    setAudioUrl(url);
    setShowSaveModal(true);
    addLog(`📦 Audio finalized: ${(blob.size / 1024).toFixed(1)} KB`);
  }, [addLog, setRecordingState]);

  const doFinish = useCallback(() => {
    if (stateRef.current === "idle" || stateRef.current === "finalized") return;

    stopRecognition();
    stopTimer();
    setRecordingState("finalized");

    const recorder = mediaRecorderRef.current;
    const finalizeCleanup = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      assembleAudio();
    };

    if (!recorder || recorder.state === "inactive") {
      finalizeCleanup();
      return;
    }

    recorder.onstop = finalizeCleanup;

    try {
      recorder.requestData();
    } catch {}

    try {
      recorder.stop();
    } catch {
      finalizeCleanup();
    }
  }, [assembleAudio, setRecordingState, stopRecognition, stopTimer]);

  const executeCommand = useCallback(
    (cmd: Command, isManual = false) => {
      if (stateRef.current === "idle" || stateRef.current === "finalized") return;

      const now = Date.now();
      if (
        lastCommandRef.current === cmd &&
        now - lastCommandTimeRef.current < COMMAND_DEBOUNCE_MS
      ) {
        return;
      }
      lastCommandRef.current = cmd;
      lastCommandTimeRef.current = now;

      setLastCommand(cmd);
      clearWakeWindow();
      const source = isManual ? "manual" : "voice";

      if (cmd === "start") {
        if (stateRef.current !== "listening" && stateRef.current !== "paused") return;

        const recorder = mediaRecorderRef.current;
        if (!recorder) return;

        if (recorder.state === "inactive") {
          startTimeRef.current = Date.now();
          totalPausedMsRef.current = 0;
          pauseStartMsRef.current = 0;
          recordingBoundaryMsRef.current = performance.now();
          try {
            recorder.start(TIMESLICE_MS);
          } catch (err: any) {
            setError(`Failed to start recording: ${err?.message || "Unknown error"}`);
            return;
          }
        } else if (recorder.state === "paused") {
          if (pauseStartMsRef.current > 0) {
            totalPausedMsRef.current += Date.now() - pauseStartMsRef.current;
            pauseStartMsRef.current = 0;
          }
          recordingBoundaryMsRef.current = performance.now();
          try {
            recorder.resume();
          } catch {
            return;
          }
        }

        setRecordingState("recording");
        startTimer();
        addLog(`🔴 start (${source})`);
        return;
      }

      if (cmd === "stop") {
        if (stateRef.current !== "recording") return;
        const recorder = mediaRecorderRef.current;
        if (!recorder || recorder.state !== "recording") return;

        // Only add exclusion window for spoken commands, not manual button presses
        if (!isManual) {
          addCommandExclusionWindow(performance.now());
        }
        try {
          recorder.requestData();
        } catch {}

        try {
          recorder.pause();
        } catch {}

        pauseStartMsRef.current = Date.now();
        stopTimer();
        setRecordingState("paused");
        addLog(`🟡 stop (${source})`);
        return;
      }

    },
    [addCommandExclusionWindow, addLog, clearWakeWindow, setRecordingState, startTimer, stopTimer]
  );

  // Keep executeCommand ref in sync for async handlers
  useEffect(() => {
    executeCommandRef.current = executeCommand;
  }, [executeCommand]);

  const startRecognition = useCallback(() => {
    if (!hasSpeechRecognition()) {
      setVoiceSupported(false);
      return;
    }

    if (restartingRecogRef.current) return;

    // Tear down any existing instance completely
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }

    recognitionAliveRef.current = false;
    // Don't set listenerAlive(false) here — the grace timer handles that

    const Ctor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    const recog: SpeechRecognitionInstance = new Ctor();
    // Mobile: continuous=false gives cleaner per-utterance sessions that the
    // OS doesn't randomly kill.  We restart immediately in onend.
    recog.continuous = !IS_MOBILE;
    recog.interimResults = true;
    recog.lang = "en-US";
    recog.maxAlternatives = 1;

    recog.onresult = (event: SpeechRecognitionEvent) => {
      if (stateRef.current === "finalized") return;
      lastRecogEventRef.current = Date.now();
      // Getting a result means recognition is healthy — reset backoff.
      consecutiveFailsRef.current = 0;
      lastRecogEndWasErrorRef.current = false;

      const fragments: string[] = [];

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript || "";
        const normalized = normalizeSpeech(transcript);
        if (!normalized) continue;
        fragments.push(normalized);

        const withContext = normalizeSpeech(`${speechContextRef.current} ${normalized}`);
        speechContextRef.current = withContext
          .split(" ")
          .filter(Boolean)
          .slice(-COMMAND_CONTEXT_WORDS)
          .join(" ");

        const command = detectCommand(withContext) ?? detectCommand(normalized);
        if (command) {
          speechContextRef.current = "";
          executeCommandRef.current(command);
          return;
        }
      }

      if (fragments.length > 1) {
        const combined = normalizeSpeech(fragments.join(" "));
        const command = detectCommand(combined) ?? detectCommand(normalizeSpeech(`${speechContextRef.current} ${combined}`));
        if (command) {
          speechContextRef.current = "";
          executeCommandRef.current(command);
          return;
        }
      }
    };

    recog.onerror = (event: SpeechRecognitionErrorEvent) => {
      const err = event.error;
      // no-speech / aborted are completely normal — don't flag as errors.
      if (err === "no-speech" || err === "aborted") return;

      // Every other error is real — mark so onend can apply backoff.
      lastRecogEndWasErrorRef.current = true;

      if (err === "audio-capture") {
        addLog("⚠️ Mic lost — will retry automatically…");
        return;
      }
      if (err === "network") {
        addLog("⚠️ Network blip in speech recognition — retrying…");
        return;
      }
      if (err === "not-allowed") {
        addLog("⚠️ Microphone permission revoked.");
        setPermissionState("denied");
        return;
      }
      addLog(`⚠️ Recognition error: ${err}`);
    };

    recog.onend = () => {
      recognitionAliveRef.current = false;

      // Grace-period timer — only show the red dot if we can't restart
      // within LISTENER_GRACE_MS (4 s on mobile hides all normal gaps).
      clearListenerGrace();
      listenerGraceTimerRef.current = setTimeout(() => {
        if (!recognitionAliveRef.current) {
          setListenerAlive(false);
        }
      }, LISTENER_GRACE_MS);

      if (!sessionActiveRef.current || stateRef.current === "finalized") return;

      const wasError = lastRecogEndWasErrorRef.current;
      lastRecogEndWasErrorRef.current = false;

      let delay: number;

      if (IS_MOBILE) {
        // Mobile with continuous=false: clean onend is perfectly normal
        // (fires after every utterance or silence timeout). Restart instantly.
        // Only apply backoff when a real error preceded the end.
        if (wasError) {
          consecutiveFailsRef.current += 1;
          delay = Math.min(
            100 * Math.pow(2, Math.min(consecutiveFailsRef.current - 1, 3)),
            RECOG_MOBILE_ERROR_MAX_BACKOFF_MS
          );
        } else {
          consecutiveFailsRef.current = 0;
          delay = RECOG_MOBILE_CLEAN_RESTART_MS;
        }
      } else {
        // Desktop clean ends are normal too. Only error-preceded endings should back off.
        if (wasError) {
          consecutiveFailsRef.current += 1;
          delay = Math.min(
            RECOG_DESKTOP_INITIAL_BACKOFF_MS * Math.pow(2, Math.min(consecutiveFailsRef.current - 1, 4)),
            RECOG_DESKTOP_ERROR_MAX_BACKOFF_MS
          );
        } else {
          consecutiveFailsRef.current = 0;
          delay = RECOG_DESKTOP_CLEAN_RESTART_MS;
        }
      }

      restartingRecogRef.current = true;
      setTimeout(() => {
        restartingRecogRef.current = false;
        if (sessionActiveRef.current && stateRef.current !== "finalized") {
          startRecognitionRef.current();
        }
      }, delay);
    };

    try {
      recog.start();
      recognitionAliveRef.current = true;
      setListenerAlive(true);
      clearListenerGrace();
      lastRecogEventRef.current = Date.now();
      lastRecogEndWasErrorRef.current = false;
      speechContextRef.current = "";
      // NOTE: consecutiveFailsRef is only reset in onresult (when we
      // actually get speech). This prevents rapid start→end cycling
      // on mobile from resetting the counter before backoff kicks in.
    } catch {
      addLog("⚠️ Could not start speech recognition.");
      recognitionAliveRef.current = false;
      setListenerAlive(false);
    }

    recognitionRef.current = recog;
  }, [addLog, clearListenerGrace, clearWakeWindow]);

  // Keep startRecognition ref in sync for watchdog / visibility handlers
  useEffect(() => {
    startRecognitionRef.current = startRecognition;
  }, [startRecognition]);

  const startWatchdog = useCallback(() => {
    stopWatchdog();
    watchdogRef.current = setInterval(() => {
      if (!sessionActiveRef.current || stateRef.current === "finalized") return;
      const elapsed = Date.now() - lastRecogEventRef.current;
      // If recognition is dead or silent too long, force-restart.
      // Mobile uses shorter thresholds since the OS kills it more often.
      if ((!recognitionAliveRef.current || elapsed > WATCHDOG_SILENCE_MS) && !restartingRecogRef.current) {
        consecutiveFailsRef.current = 0;
        startRecognitionRef.current();
      }
    }, WATCHDOG_INTERVAL_MS);
  }, [stopWatchdog]);

  // Restart recognition when browser tab becomes visible again
  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        sessionActiveRef.current &&
        stateRef.current !== "finalized"
      ) {
        setTimeout(() => {
          if (
            sessionActiveRef.current &&
            !recognitionAliveRef.current &&
            !restartingRecogRef.current
          ) {
            consecutiveFailsRef.current = 0;
            startRecognitionRef.current();
          }
        }, 500);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  // Monitor microphone permission changes in real-time
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.permissions) return;
    let cleanup: (() => void) | undefined;
    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((result) => {
        setPermissionState(result.state as "prompt" | "granted" | "denied");
        const handler = () => setPermissionState(result.state as "prompt" | "granted" | "denied");
        result.addEventListener("change", handler);
        cleanup = () => result.removeEventListener("change", handler);
      })
      .catch(() => {});
    return () => cleanup?.();
  }, []);

  const showMicError = useCallback((err: any) => {
    const n = err?.name || "";
    if (n === "NotAllowedError" || n === "PermissionDeniedError") {
      setPermissionState("denied");
      setError(
        "Microphone permission denied.\n\n" +
        "To fix this:\n" +
        "• Chrome / Edge — click the lock or tune icon → Site settings → Microphone → Allow\n" +
        "• Safari — Settings → Safari → Camera & Microphone Access\n" +
        "• Firefox — click the lock icon → Permissions → Use the Microphone → Allow\n" +
        "• Mobile — device Settings → App Permissions → Browser → Microphone"
      );
    } else if (n === "NotFoundError" || n === "DevicesNotFoundError") {
      setError("No microphone detected. Please connect a microphone and try again.");
    } else if (n === "NotReadableError" || n === "TrackStartError") {
      setError(
        "Could not access your microphone — it may be in use by another app (Zoom, Teams, Discord, etc.). " +
        "Close those apps and try again."
      );
    } else if (n === "SecurityError") {
      setError("Microphone requires HTTPS. Please access this site over a secure connection.");
    } else if (n === "AbortError") {
      setError("Microphone request was interrupted. Please try again.");
    } else {
      setError(`Microphone error: ${err?.message || n || "Unknown"}. Check your browser settings.`);
    }
  }, []);

  const beginSession = useCallback(async () => {
    setError("");
    setSaveSuccess("");
    setSaveError("");
    setAudioUrl(null);
    setAudioBlob(null);
    setElapsedSeconds(0);
    setVoiceLog([]);

    chunksRef.current = [];
    excludedWindowsRef.current = [];
    totalPausedMsRef.current = 0;
    pauseStartMsRef.current = 0;
    lastCommandTimeRef.current = 0;
    lastCommandRef.current = null;
    speechContextRef.current = "";
    recordingBoundaryMsRef.current = 0;
    consecutiveFailsRef.current = 0;
    setWakeArmed(false);

    if (
      streamRef.current &&
      streamRef.current.active &&
      streamRef.current.getAudioTracks().some((t) => t.readyState === "live")
    ) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    // Pre-check microphone permission if browser supports it
    try {
      if (navigator.permissions?.query) {
        const result = await navigator.permissions.query({ name: "microphone" as PermissionName });
        setPermissionState(result.state as "prompt" | "granted" | "denied");
        if (result.state === "denied") {
          setError(
            "Microphone access is blocked.\n\n" +
            "To fix this:\n" +
            "• Chrome / Edge — click the lock or tune icon in the address bar → Site settings → Microphone → Allow\n" +
            "• Safari — Settings → this website → Microphone → Allow\n" +
            "• Firefox — click the lock icon → Permissions → Microphone → Allow\n" +
            "• Mobile — open device Settings → App Permissions → Browser → Microphone → Allow"
          );
          return;
        }
      }
    } catch { /* permissions.query not supported — fall through */ }

    // Acquire microphone with optimal settings
    let stream: MediaStream;
    try {
      const audioConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : {}),
        };
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    } catch (primaryErr: any) {
      // If constraints fail, try bare-minimum audio as fallback
      if (primaryErr?.name === "OverconstrainedError") {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true,
          });
        } catch (fallbackErr: any) {
          showMicError(fallbackErr);
          return;
        }
      } else {
        showMicError(primaryErr);
        return;
      }
    }

    setPermissionState("granted");
    streamRef.current = stream;

    // Re-enumerate after obtaining permission (labels become available)
    refreshDevices();

    // Monitor audio track health — on mobile, other apps can steal the mic.
    stream.getAudioTracks().forEach((track) => {
      track.addEventListener("ended", () => {
        if (sessionActiveRef.current && stateRef.current !== "finalized") {
          addLog("⚠️ Mic track ended — another app may have taken the mic. Try finishing and starting a new session.");
        }
      });
    });

    mimeTypeRef.current = pickMimeType();

    if (!mimeTypeRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      setError("Your browser does not support audio recording. Please use Chrome, Edge, or Firefox.");
      return;
    }

    const recorder = new MediaRecorder(stream, { mimeType: mimeTypeRef.current });
    recorder.onstart = () => {
      recordingBoundaryMsRef.current = performance.now();
    };
    recorder.onresume = () => {
      recordingBoundaryMsRef.current = performance.now();
    };
    recorder.ondataavailable = (e) => {
      if (!e.data || e.data.size <= 0) return;
      const now = performance.now();
      const startMs = recordingBoundaryMsRef.current || Math.max(0, now - TIMESLICE_MS);
      chunksRef.current.push({ blob: e.data, startMs, endMs: now });
      recordingBoundaryMsRef.current = now;
    };

    mediaRecorderRef.current = recorder;
    sessionActiveRef.current = true;
    setRecordingState("listening");

    if (handsFreeEnabled && voiceSupported) {
      startRecognition();
      startWatchdog();
      addLog('🟢 Listening — say "hey penguin start" to begin.');
    } else {
      addLog("🟢 Ready — press Start Recording or use keyboard (Space / Enter).");
    }
  }, [
    addLog,
    handsFreeEnabled,
    selectedDeviceId,
    refreshDevices,
    setRecordingState,
    showMicError,
    startRecognition,
    startWatchdog,
    voiceSupported,
  ]);

  useEffect(() => {
    const shouldHandleKeyboard =
      recordingMode === "manual" &&
      stateRef.current !== "idle" &&
      stateRef.current !== "finalized";

    if (!shouldHandleKeyboard) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      const isTypingTarget =
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable;

      if (isTypingTarget) return;

      if (event.code === "Space") {
        event.preventDefault();
        if (stateRef.current === "listening" || stateRef.current === "paused") {
          executeCommandRef.current("start", true);
        } else if (stateRef.current === "recording") {
          executeCommandRef.current("stop", true);
        }
      }

      if (event.code === "Enter") {
        event.preventDefault();
        if (stateRef.current === "paused") {
          doFinish();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [doFinish, recordingMode, state]);

  const saveRecording = useCallback(async () => {
    if (!audioBlob || !user) return;

    setSaving(true);
    setSaveError("");
    setSaveSuccess("");

    try {
      const token = await user.getIdToken();
      const formData = new FormData();

      const ext = mimeTypeRef.current.includes("webm")
        ? "webm"
        : mimeTypeRef.current.includes("ogg")
          ? "ogg"
          : mimeTypeRef.current.includes("mp4")
            ? "mp4"
            : mimeTypeRef.current.includes("wav")
              ? "wav"
              : "webm";

      const safeName = fileName.trim() || `Recording ${new Date().toLocaleString()}`;
      formData.append("audio", audioBlob, `${safeName}.${ext}`);
      formData.append("name", safeName);
      formData.append("duration", String(Math.round(elapsedSeconds)));

      const res = await fetch("/api/recordings", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to save recording");
      }

      setSaveSuccess(`Recording "${safeName}" saved successfully!`);
      setShowSaveModal(false);
      addLog(`💾 Saved: ${safeName}`);

      setTimeout(() => {
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        teardownAll();
        setRecordingState("idle");
        setElapsedSeconds(0);
        setAudioUrl(null);
        setAudioBlob(null);
        setFileName("");
        setError("");
        setSaveSuccess("");
        setSaveError("");
        setVoiceLog([]);
        setLastCommand(null);
        setShowSaveModal(false);
      }, 2000);
    } catch (err: any) {
      setSaveError(err.message || "Failed to save recording");
    } finally {
      setSaving(false);
    }
  }, [audioBlob, audioUrl, elapsedSeconds, fileName, setRecordingState, teardownAll, user, addLog]);

  const fullReset = useCallback(() => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    teardownAll();
    setRecordingState("idle");
    setElapsedSeconds(0);
    setAudioUrl(null);
    setAudioBlob(null);
    setFileName("");
    setError("");
    setSaveSuccess("");
    setSaveError("");
    setVoiceLog([]);
    setLastCommand(null);
    setShowSaveModal(false);
    chunksRef.current = [];
    excludedWindowsRef.current = [];
    lastCommandRef.current = null;
    lastCommandTimeRef.current = 0;
    speechContextRef.current = "";
    setWakeArmed(false);
  }, [audioUrl, setRecordingState, teardownAll]);

  const discardRecording = useCallback(() => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setAudioBlob(null);
    setShowSaveModal(false);
    setRecordingState("idle");
    teardownAll();
    addLog("🗑️ Recording discarded.");
  }, [audioUrl, setRecordingState, teardownAll, addLog]);

  const handleManualFinish = () => {
    if (stateRef.current === "idle" || stateRef.current === "finalized") return;
    if (stateRef.current !== "paused") {
      setError('Pause the recording first, then click "Finish Session".');
      return;
    }
    doFinish();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-400" />
      </div>
    );
  }

  if (!user || !profile) return null;

  const stateColors: Record<RecordingState, string> = {
    idle: "bg-slate-800",
    listening: "bg-emerald-900/30 border border-emerald-500/40",
    recording: "bg-red-900/30 border border-red-500/40",
    paused: "bg-amber-900/30 border border-amber-500/30",
    finalized: "bg-emerald-900/30 border border-emerald-500/40",
  };

  const stateLabels: Record<RecordingState, string> = {
    idle: "Idle",
    listening:
      handsFreeEnabled
        ? "🟢 Listening (say \"hey penguin start\")"
        : "🟢 Session Ready (press Space to start)",
    recording: "🔴 Recording",
    paused:
      handsFreeEnabled
        ? "🟡 Paused (say \"hey penguin start\")"
        : "🟡 Paused (press Space to resume)",
    finalized: "🟢 Finished",
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 marketing-dashboard-theme pt-24">
      <Navbar />

      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8">
        <h1 className="text-3xl font-bold mb-2 inline-flex items-center gap-2"><Mic className="h-8 w-8 text-emerald-500" />Voice Recorder</h1>
        <p className="text-slate-400 mb-6">
          {HANDS_FREE_UNDER_EVALUATION ? (
            <>
              Hands-free recording is currently <strong>under evaluation</strong> and temporarily unavailable.
              Please use <strong>Manual</strong> mode for now. It will be available soon.
            </>
          ) : recordingMode === "hands-free" && voiceSupported ? (
            <>
              Use only two voice commands for the fastest response: <strong>&quot;hey penguin start&quot;</strong> to start or resume,
              and <strong>&quot;hey penguin stop&quot;</strong> to pause.
            </>
          ) : recordingMode === "manual" ? (
            <>
              Manual mode enabled. Use <strong>Space</strong> to start/pause and <strong>Enter</strong> to finish.
              You can also use the on-screen buttons.
            </>
          ) : (
            <>
              Voice commands are not available in this browser. Use the buttons below to control recording,
              or switch to <strong>Chrome</strong> or <strong>Edge</strong> for voice commands.
            </>
          )}
        </p>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-4">
          {/* Mode toggle */}
          <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-1">
            <button
              onClick={() => {
                if (!HANDS_FREE_UNDER_EVALUATION) {
                  setRecordingMode("hands-free");
                }
              }}
              disabled={HANDS_FREE_UNDER_EVALUATION || (state !== "idle" && state !== "finalized")}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                recordingMode === "hands-free"
                  ? "bg-emerald-600 text-white"
                  : "text-slate-300 hover:bg-slate-800"
              } disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              Hands-free (Under Evaluation)
            </button>
            <button
              onClick={() => setRecordingMode("manual")}
              disabled={state !== "idle" && state !== "finalized"}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                recordingMode === "manual"
                  ? "bg-emerald-600 text-white"
                  : "text-slate-300 hover:bg-slate-800"
              } disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              Manual
            </button>
          </div>

          {/* Microphone selector */}
          <div className="flex items-center gap-2 min-w-0">
            <label htmlFor="mic-select" className="text-sm text-slate-400 whitespace-nowrap flex items-center gap-1.5">
              <svg className="h-4 w-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m-4 0h8M12 3a3 3 0 00-3 3v4a3 3 0 006 0V6a3 3 0 00-3-3z" />
              </svg>
              Mic:
            </label>
            {devicesLoading ? (
              <span className="text-xs text-slate-500 animate-pulse">Detecting…</span>
            ) : audioDevices.length === 0 ? (
              <span className="text-xs text-slate-500">Default microphone</span>
            ) : (
              <div className="flex items-center gap-2">
                <select
                  id="mic-select"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  disabled={state !== "idle" && state !== "finalized"}
                  className="bg-slate-800 border border-slate-700 text-slate-200 text-sm rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed max-w-[260px] truncate"
                >
                  <option value="">System default</option>
                  {audioDevices.map((device, idx) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label || `Microphone ${idx + 1}`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void refreshDevices({ showLoading: true })}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                  title="Refresh microphone list"
                >
                  Refresh
                </button>
              </div>
            )}
          </div>
        </div>

        {HANDS_FREE_UNDER_EVALUATION && (
          <div className="mb-4 p-3 rounded-lg bg-amber-900/30 border border-amber-500/30 text-amber-200 text-sm">
            Hands-free recording is under development and will be available soon.
          </div>
        )}

        {state !== "idle" && state !== "finalized" && (
          <p className="mb-4 text-xs text-slate-500">
            Recording mode and microphone can only be changed when session is idle.
          </p>
        )}

        {handsFreeEnabled && !voiceSupported && (
          <div className="mb-4 p-3 rounded-lg bg-amber-900/30 border border-amber-500/30 text-amber-200 text-sm">
            💡 <strong>Tip:</strong> Voice commands require Web Speech API in <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>.
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-900/40 border border-red-500/40 text-red-300 whitespace-pre-line">
            {error}
          </div>
        )}

        {saveSuccess && (
          <div className="mb-4 p-3 rounded-lg bg-emerald-900/40 border border-emerald-500/40 text-emerald-300">
            {saveSuccess}
          </div>
        )}

        <div className={`rounded-2xl p-4 sm:p-8 mb-6 transition-all duration-500 ${stateColors[state]}`}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
            <div>
              <p className="text-sm uppercase tracking-wider text-slate-400 mb-1">Status</p>
              <div className="flex items-center gap-2">
                <p className="text-2xl font-semibold">{stateLabels[state]}</p>
                {handsFreeEnabled && voiceSupported && state !== "idle" && state !== "finalized" && (
                  <span
                    className={`inline-flex h-2.5 w-2.5 rounded-full ${
                      listenerAlive ? "bg-green-400" : "bg-red-500 animate-pulse"
                    }`}
                    title={listenerAlive ? "Voice listener active" : "Voice listener reconnecting…"}
                  />
                )}
              </div>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-sm uppercase tracking-wider text-slate-400 mb-1">Duration</p>
              <p className="text-3xl sm:text-4xl font-mono font-bold tabular-nums">{formatDuration(elapsedSeconds)}</p>
            </div>
          </div>

          {state === "recording" && (
            <div className="flex items-center gap-3 mb-4">
              <span className="relative flex h-4 w-4">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-4 w-4 bg-red-500" />
              </span>
              <span className="text-red-300 text-sm font-medium">Recording in progress</span>
            </div>
          )}

          {lastCommand && handsFreeEnabled && voiceSupported && (
            <div className="mt-2 text-sm text-slate-400">
              Last command: <span className="font-mono text-white">&quot;{lastCommand}&quot;</span>
            </div>
          )}
          {handsFreeEnabled && voiceSupported && state !== "idle" && state !== "finalized" && (
            <div className="mt-2 text-sm text-slate-400">
              Listening for exact phrases: <span className="text-emerald-300 font-medium">&quot;hey penguin start&quot;</span> and <span className="text-amber-300 font-medium">&quot;hey penguin stop&quot;</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-3 mb-8">
          {state === "idle" && (
            <button
              onClick={beginSession}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-500 rounded-xl font-semibold text-lg transition-colors"
            >
              <Mic className="h-5 w-5" />
              <span>Begin Listening Session</span>
            </button>
          )}

          {/* Manual start / pause buttons — always available during active session */}
          {(state === "listening" || state === "paused") && (
            <button
              onClick={() => executeCommand("start", true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-red-600 hover:bg-red-500 rounded-xl font-semibold transition-colors"
            >
              <Play className="h-5 w-5" />
              <span>Start Recording</span>
            </button>
          )}

          {state === "recording" && (
            <button
              onClick={() => executeCommand("stop", true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-amber-600 hover:bg-amber-500 rounded-xl font-semibold transition-colors"
            >
              <Pause className="h-5 w-5" />
              <span>Pause</span>
            </button>
          )}

          {(state === "listening" || state === "recording" || state === "paused") && (
            <button
              onClick={handleManualFinish}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-500 rounded-xl font-semibold transition-colors"
            >
              <CheckCircle2 className="h-5 w-5" />
              <span>Finish Session</span>
            </button>
          )}

          {state !== "idle" && state !== "finalized" && (
            <button
              onClick={fullReset}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-slate-700 hover:bg-slate-600 rounded-xl font-semibold transition-colors"
            >
              <SquareX className="h-5 w-5" />
              <span>Cancel</span>
            </button>
          )}
        </div>

        {recordingMode === "manual" && (
          <div className="mb-8 p-4 rounded-xl bg-slate-900 border border-slate-800">
            <h3 className="text-sm font-semibold text-slate-300 mb-2">Manual Shortcuts</h3>
            <p className="text-sm text-slate-400">
              <span className="text-white font-medium">Space</span> — Start / Pause recording • <span className="text-white font-medium">Enter</span> — Finish session
            </p>
          </div>
        )}

        {handsFreeEnabled && voiceSupported && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-8">
            <div className="bg-slate-800/60 rounded-xl p-4 text-center">
              <p className="mb-1 inline-flex items-center justify-center h-9 w-9 rounded-full bg-emerald-500/20 text-emerald-400"><Mic className="h-5 w-5" /></p>
              <p className="font-semibold text-emerald-400">&quot;hey penguin start&quot;</p>
              <p className="text-xs text-slate-400 mt-1">Start / resume recording</p>
              <p className="text-xs text-slate-500 mt-0.5">Exact phrase for fastest response</p>
            </div>
            <div className="bg-slate-800/60 rounded-xl p-4 text-center">
              <p className="mb-1 inline-flex items-center justify-center h-9 w-9 rounded-full bg-amber-500/20 text-amber-400"><Hand className="h-5 w-5" /></p>
              <p className="font-semibold text-amber-400">&quot;hey penguin stop&quot;</p>
              <p className="text-xs text-slate-400 mt-1">Pause recording</p>
              <p className="text-xs text-slate-500 mt-0.5">Exact phrase for fastest response</p>
            </div>
          </div>
        )}

        {state === "finalized" && audioUrl && (
          <div className="bg-slate-800 rounded-2xl p-6 mb-6">
            <h2 className="text-xl font-semibold mb-4 inline-flex items-center gap-2"><Save className="h-5 w-5 text-emerald-500" />Review Your Recording</h2>

            <audio controls src={audioUrl} className="w-full mb-4 rounded-lg" />

            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400 mb-4">
              <span>Duration: {formatDuration(elapsedSeconds)}</span>
              <span>•</span>
              <span>Size: {audioBlob ? (audioBlob.size / 1024).toFixed(1) + " KB" : "—"}</span>
              <span>•</span>
              <span>Recorded by: {profile.name || profile.email}</span>
            </div>

            {showSaveModal && (
              <div className="rounded-2xl p-5 sm:p-6 border border-slate-700 bg-slate-900/80 shadow-[0_16px_42px_rgba(2,6,23,0.32)]">
                <h3 className="text-lg sm:text-xl font-semibold mb-1 inline-flex items-center gap-2">
                  <Save className="h-5 w-5 text-emerald-400" />
                  Save Recording
                </h3>
                <p className="text-sm text-slate-400 mb-4">
                  Confirm recording details before saving.
                </p>

                <label className="block text-sm text-slate-400 mb-1">Recording Name</label>
                <input
                  type="text"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder={`Recording ${new Date().toLocaleString()}`}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-white placeholder-slate-500 mb-5 focus:outline-none focus:border-emerald-500 transition-colors"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                  <div className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2.5 text-sm text-slate-300">
                    <p className="text-xs uppercase tracking-wide text-slate-500 inline-flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5" />
                      Recorder
                    </p>
                    <p className="mt-1 font-medium text-slate-100">
                      {profile.name || "—"}
                    </p>
                    <p className="text-xs text-slate-400">{profile.email}</p>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2.5 text-sm text-slate-300">
                    <p className="text-xs uppercase tracking-wide text-slate-500 inline-flex items-center gap-1.5">
                      <Flag className="h-3.5 w-3.5" />
                      Role
                    </p>
                    <p className="mt-1 font-medium text-slate-100">{profile.role}</p>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2.5 text-sm text-slate-300">
                    <p className="text-xs uppercase tracking-wide text-slate-500 inline-flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5" />
                      Company
                    </p>
                    <p className="mt-1 font-medium text-slate-100">{profile.tenantName || profile.tenantId || "—"}</p>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2.5 text-sm text-slate-300">
                    <p className="text-xs uppercase tracking-wide text-slate-500 inline-flex items-center gap-1.5">
                      <Clock3 className="h-3.5 w-3.5" />
                      Duration
                    </p>
                    <p className="mt-1 font-medium text-slate-100">{formatDuration(elapsedSeconds)}</p>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2.5 text-sm text-slate-300">
                    <p className="text-xs uppercase tracking-wide text-slate-500 inline-flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5" />
                      File Size
                    </p>
                    <p className="mt-1 font-medium text-slate-100">{audioBlob ? (audioBlob.size / 1024).toFixed(1) + " KB" : "—"}</p>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2.5 text-sm text-slate-300">
                    <p className="text-xs uppercase tracking-wide text-slate-500 inline-flex items-center gap-1.5">
                      <CalendarDays className="h-3.5 w-3.5" />
                      Date
                    </p>
                    <p className="mt-1 font-medium text-slate-100">{new Date().toLocaleString()}</p>
                  </div>
                </div>

                {saveError && (
                  <div className="mb-3 p-2 rounded bg-red-900/40 border border-red-500/40 text-red-300 text-sm">
                    {saveError}
                  </div>
                )}

                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={saveRecording}
                    disabled={saving}
                    className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl font-semibold transition-colors"
                  >
                    {saving ? "Saving…" : <><Save className="h-4 w-4" /><span>Save Recording</span></>}
                  </button>
                  <button
                    onClick={discardRecording}
                    disabled={saving}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-red-700 hover:bg-red-600 disabled:opacity-50 rounded-xl font-semibold transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Discard</span>
                  </button>
                  <button
                    onClick={fullReset}
                    disabled={saving}
                    className="px-4 py-2.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 rounded-xl font-semibold transition-colors"
                  >
                    New Recording
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {voiceLog.length > 0 && (
          <div className="bg-slate-900 rounded-2xl p-5 border border-slate-800">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Voice Command Log
            </h3>
            <div className="space-y-1 max-h-52 overflow-y-auto font-mono text-xs text-slate-400">
              {voiceLog.map((entry, i) => (
                <p key={i}>{entry}</p>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
