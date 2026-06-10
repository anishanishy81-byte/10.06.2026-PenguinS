import WebSocket from "ws";

type RealtimeProvider = "openai" | "elevenlabs";

type RealtimeBridgeState = {
  partialText: string;
  committedText: string;
  lastError: string | null;
  sessionStarted: boolean;
  connected: boolean;
  hasSentAudio: boolean;
};

type RealtimeBridge = {
  sessionId: string;
  tenantId: string;
  userId: string;
  languageCode: string;
  provider: RealtimeProvider;
  ws: WebSocket;
  state: RealtimeBridgeState;
};

const SAMPLE_RATE = 16000;

const OPENAI_REALTIME_MODEL =
  (process.env.OPENAI_REALTIME_TRANSCRIBE_MODEL || "gpt-4o-realtime-preview").trim();

const ELEVENLABS_MODEL_ID = "scribe_v2_realtime";
const ELEVENLABS_AUDIO_FORMAT = "pcm_16000";
const ELEVENLABS_COMMIT_STRATEGY = "vad";

const getPreferredProvider = (): RealtimeProvider => {
  const raw = (process.env.REALTIME_STT_PROVIDER || "openai").trim().toLowerCase();
  return raw === "elevenlabs" ? "elevenlabs" : "openai";
};

const DEFAULT_LANGUAGE_CODE =
  (process.env.OPENAI_REALTIME_LANGUAGE || process.env.ELEVENLABS_TRANSCRIPTION_LANGUAGE || "en").trim() || "en";

const buildElevenLabsWsUrl = (languageCode: string) => {
  const baseUrl = (process.env.ELEVENLABS_REALTIME_BASE_URL || "wss://api.elevenlabs.io").trim();
  const url = new URL("/v1/speech-to-text/realtime", baseUrl);
  url.searchParams.set("model_id", ELEVENLABS_MODEL_ID);
  url.searchParams.set("audio_format", ELEVENLABS_AUDIO_FORMAT);
  url.searchParams.set("commit_strategy", ELEVENLABS_COMMIT_STRATEGY);
  url.searchParams.set("language_code", languageCode || DEFAULT_LANGUAGE_CODE);
  url.searchParams.set("include_timestamps", "true");
  return url.toString();
};

const buildOpenAiWsUrl = () => {
  const baseUrl = (process.env.OPENAI_REALTIME_BASE_URL || "wss://api.openai.com").trim();
  const url = new URL("/v1/realtime", baseUrl);
  url.searchParams.set("model", OPENAI_REALTIME_MODEL);
  return url.toString();
};

const appendCommittedText = (existing: string, incomingRaw: string) => {
  const incoming = incomingRaw.trim();
  if (!incoming) return existing;
  if (!existing.trim()) return incoming;

  const lines = existing.split("\n").map((line) => line.trim()).filter(Boolean);
  const lastLine = lines.length > 0 ? lines[lines.length - 1].toLowerCase() : "";
  const incomingLower = incoming.toLowerCase();

  if (lastLine && (lastLine === incomingLower || lastLine.endsWith(incomingLower))) {
    return existing;
  }

  if (existing.toLowerCase().endsWith(incomingLower)) {
    return existing;
  }

  return `${existing}${existing ? "\n" : ""}${incoming}`;
};

const readEventText = (payload: Record<string, unknown>) => {
  const direct = typeof payload.text === "string" ? payload.text : "";
  if (direct.trim()) return direct.trim();

  const transcript = typeof payload.transcript === "string" ? payload.transcript : "";
  if (transcript.trim()) return transcript.trim();

  const nestedTranscript =
    typeof payload.transcript === "object" && payload.transcript
      ? (payload.transcript as Record<string, unknown>)
      : null;
  if (nestedTranscript) {
    const nestedText =
      typeof nestedTranscript.text === "string"
        ? nestedTranscript.text
        : typeof nestedTranscript.transcript === "string"
        ? nestedTranscript.transcript
        : "";
    if (nestedText.trim()) return nestedText.trim();
  }

  const dataObj =
    typeof payload.data === "object" && payload.data
      ? (payload.data as Record<string, unknown>)
      : null;
  if (dataObj) {
    const dataText =
      typeof dataObj.text === "string"
        ? dataObj.text
        : typeof dataObj.transcript === "string"
        ? dataObj.transcript
        : "";
    if (dataText.trim()) return dataText.trim();
  }

  const words = Array.isArray(payload.words) ? payload.words : [];
  if (words.length) {
    const reconstructed = words
      .map((word) => {
        if (typeof word !== "object" || !word) return "";
        const item = word as Record<string, unknown>;
        const text =
          typeof item.text === "string"
            ? item.text
            : typeof item.word === "string"
            ? item.word
            : "";
        return text;
      })
      .join("")
      .trim();
    if (reconstructed) return reconstructed;
  }

  const alternatives = Array.isArray(payload.alternatives) ? payload.alternatives : [];
  if (alternatives.length > 0) {
    const first = alternatives[0];
    if (typeof first === "object" && first) {
      const altText = (first as Record<string, unknown>).text;
      if (typeof altText === "string" && altText.trim()) return altText.trim();
    }
  }

  // Last-resort extraction from nested payload structures used by some SDK versions.
  const queue: unknown[] = [payload];
  const visited = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current)) continue;
    visited.add(current);

    if (typeof current === "string" && current.trim()) {
      return current.trim();
    }

    if (Array.isArray(current)) {
      for (const item of current) queue.push(item);
      continue;
    }

    if (typeof current === "object") {
      const record = current as Record<string, unknown>;
      for (const [key, value] of Object.entries(record)) {
        if (
          (key === "text" || key === "transcript" || key === "word" || key === "content") &&
          typeof value === "string" &&
          value.trim()
        ) {
          return value.trim();
        }
        if (typeof value === "object" || Array.isArray(value)) {
          queue.push(value);
        }
      }
    }
  }

  return "";
};

class RealtimeScribeBridgeManager {
  private bridges = new Map<string, RealtimeBridge>();

  getState(sessionId: string) {
    return this.bridges.get(sessionId)?.state || null;
  }

  async start(options: {
    sessionId: string;
    tenantId: string;
    userId: string;
    languageCode?: string;
    previousText?: string;
  }) {
    const { sessionId, tenantId, userId, languageCode, previousText = "" } = options;

    const existing = this.bridges.get(sessionId);
    if (existing && existing.state.connected) {
      return existing.state;
    }

    const preservedCommittedText =
      existing?.state?.committedText?.trim() || previousText.trim();

    const resolvedLanguage = languageCode || DEFAULT_LANGUAGE_CODE;
    const preferred = getPreferredProvider();

    const openAiKey = process.env.OPENAI_API_KEY;
    const elevenLabsKey = process.env.ELEVENLABS_API_KEY;

    let provider: RealtimeProvider = preferred;
    if (provider === "openai" && !openAiKey && elevenLabsKey) {
      provider = "elevenlabs";
    } else if (provider === "elevenlabs" && !elevenLabsKey && openAiKey) {
      provider = "openai";
    }

    if (!openAiKey && !elevenLabsKey) {
      throw new Error("Neither OPENAI_API_KEY nor ELEVENLABS_API_KEY is configured");
    }

    let ws: WebSocket;
    if (provider === "openai") {
      if (!openAiKey) {
        throw new Error("OPENAI_API_KEY is not configured");
      }
      ws = new WebSocket(buildOpenAiWsUrl(), {
        headers: {
          Authorization: `Bearer ${openAiKey}`,
          "OpenAI-Beta": "realtime=v1",
        },
      });
    } else {
      if (!elevenLabsKey) {
        throw new Error("ELEVENLABS_API_KEY is not configured");
      }
      ws = new WebSocket(buildElevenLabsWsUrl(resolvedLanguage), {
        headers: { "xi-api-key": elevenLabsKey },
      });
    }

    const state: RealtimeBridgeState = {
      partialText: "",
      committedText: preservedCommittedText,
      lastError: null,
      sessionStarted: false,
      connected: false,
      hasSentAudio: false,
    };

    const bridge: RealtimeBridge = {
      sessionId,
      tenantId,
      userId,
      languageCode: resolvedLanguage,
      provider,
      ws,
      state,
    };

    this.bridges.set(sessionId, bridge);

    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        state.connected = true;
        state.sessionStarted = true;

        if (provider === "openai") {
          try {
            ws.send(
              JSON.stringify({
                type: "session.update",
                session: {
                  input_audio_format: "pcm16",
                  input_audio_transcription: {
                    model: (process.env.OPENAI_TRANSCRIPTION_MODEL || "gpt-4o-mini-transcribe").trim(),
                    language: resolvedLanguage,
                  },
                  turn_detection: {
                    type: "server_vad",
                  },
                },
              })
            );

            ws.send(
              JSON.stringify({
                type: "response.create",
              })
            );
          } catch {
            // Ignore session update failures and let stream continue.
          }
        }

        cleanup();
        resolve();
      };

      const onError = (error: Error) => {
        state.lastError = error.message || "Realtime WebSocket error";
        cleanup();
        reject(error);
      };

      const cleanup = () => {
        ws.off("open", onOpen);
        ws.off("error", onError);
      };

      ws.on("open", onOpen);
      ws.on("error", onError);
    });

    ws.on("message", (raw: WebSocket.RawData) => {
      try {
        const payload = JSON.parse(raw.toString()) as Record<string, unknown>;

        if (provider === "openai") {
          const type = typeof payload.type === "string" ? payload.type : "";

          if (
            type === "conversation.item.input_audio_transcription.delta" ||
            type === "response.audio_transcript.delta"
          ) {
            const delta = typeof payload.delta === "string" ? payload.delta : readEventText(payload);
            if (delta) {
              state.partialText = `${state.partialText}${delta}`.slice(0, 8000);
            }
            return;
          }

          if (
            type === "conversation.item.input_audio_transcription.completed" ||
            type === "response.audio_transcript.done" ||
            type === "response.audio_transcript.final"
          ) {
            const transcript =
              typeof payload.transcript === "string"
                ? payload.transcript
                : typeof payload.text === "string"
                ? payload.text
                : readEventText(payload);

            const committed = (transcript || state.partialText).trim();
            if (committed) {
              state.committedText = appendCommittedText(state.committedText, committed);
              state.partialText = "";
            }
            return;
          }

          if (type === "error") {
            const maybeError =
              typeof payload.error === "object" && payload.error
                ? (payload.error as Record<string, unknown>)
                : null;
            const message =
              (maybeError && typeof maybeError.message === "string" ? maybeError.message : "") ||
              (typeof payload.message === "string" ? payload.message : "") ||
              "OpenAI realtime transcription error";
            state.lastError = message;
            return;
          }

          return;
        }

        const type =
          typeof payload.message_type === "string"
            ? payload.message_type
            : typeof payload.type === "string"
            ? payload.type
            : typeof payload.event === "string"
            ? payload.event
            : typeof payload.message === "string"
            ? payload.message
            : "";

        if (type === "partial_transcript") {
          state.partialText = readEventText(payload);
          return;
        }

        if (type === "committed_transcript" || type === "committed_transcript_with_timestamps") {
          const committed = readEventText(payload);
          if (committed) {
            state.committedText = appendCommittedText(state.committedText, committed);
            state.partialText = "";
          }
          return;
        }

        // Handle alternate event names from realtime providers/versions.
        if (type === "partial" || type === "interim_transcript" || type === "transcript_partial") {
          state.partialText = readEventText(payload);
          return;
        }

        if (type === "final" || type === "final_transcript" || type === "transcript_final") {
          const committed = readEventText(payload);
          if (committed) {
            state.committedText = appendCommittedText(state.committedText, committed);
            state.partialText = "";
          }
          return;
        }

        // Fallback: if provider sends text without an explicit type, still surface it.
        const inferred = readEventText(payload);
        if (inferred) {
          state.partialText = inferred;
        }

        if (
          type === "error" ||
          type === "rate_limited" ||
          type === "input_error" ||
          type === "queue_overflow" ||
          type === "resource_exhausted" ||
          type === "chunk_size_exceeded" ||
          type === "insufficient_audio_activity" ||
          type === "transcriber_error" ||
          type === "quota_exceeded" ||
          type === "auth_error"
        ) {
          const message =
            typeof payload.error === "string"
              ? payload.error
              : typeof payload.message === "string"
              ? payload.message
              : `Realtime transcription error: ${type}`;
          state.lastError = message;
        }
      } catch {
        state.lastError = "Failed to parse realtime event payload";
      }
    });

    ws.on("close", () => {
      state.connected = false;
    });

    ws.on("error", (error: Error) => {
      state.lastError = error.message || "Realtime WebSocket error";
    });

    return state;
  }

  async sendAudio(sessionId: string, audioBase64: string, options?: { commit?: boolean }) {
    const bridge = this.bridges.get(sessionId);
    if (!bridge) {
      throw new Error("Realtime bridge not found");
    }

    if (!bridge.state.connected || bridge.ws.readyState !== WebSocket.OPEN) {
      throw new Error("Realtime bridge is not connected");
    }

    bridge.state.hasSentAudio = true;

    if (bridge.provider === "openai") {
      bridge.ws.send(
        JSON.stringify({
          type: "input_audio_buffer.append",
          audio: audioBase64,
        })
      );

      if (options?.commit === true) {
        bridge.ws.send(
          JSON.stringify({
            type: "input_audio_buffer.commit",
          })
        );

        bridge.ws.send(
          JSON.stringify({
            type: "response.create",
          })
        );
      }

      return;
    }

    const message: Record<string, unknown> = {
      message_type: "input_audio_chunk",
      audio_base_64: audioBase64,
      commit: options?.commit === true,
      sample_rate: SAMPLE_RATE,
    };

    bridge.ws.send(JSON.stringify(message));
  }

  async stop(sessionId: string) {
    const bridge = this.bridges.get(sessionId);
    if (!bridge) return;

    if (bridge.ws.readyState === WebSocket.OPEN) {
      if (bridge.provider === "openai") {
        bridge.ws.send(
          JSON.stringify({
            type: "input_audio_buffer.commit",
          })
        );
      } else {
        bridge.ws.send(
          JSON.stringify({
            message_type: "input_audio_chunk",
            audio_base_64: "",
            commit: true,
            sample_rate: SAMPLE_RATE,
          })
        );
      }

      await new Promise((resolve) => setTimeout(resolve, 300));
      bridge.ws.close(1000, "Session stopped");
    }

    bridge.state.connected = false;
  }

  async remove(sessionId: string) {
    const bridge = this.bridges.get(sessionId);
    if (!bridge) return;

    try {
      if (
        bridge.ws.readyState === WebSocket.OPEN ||
        bridge.ws.readyState === WebSocket.CONNECTING
      ) {
        bridge.ws.close(1000, "Session removed");
      }
    } catch {
      // Ignore close failures.
    }

    this.bridges.delete(sessionId);
  }
}

const globalBridge = globalThis as typeof globalThis & {
  __realtimeScribeBridgeManager?: RealtimeScribeBridgeManager;
};

export const realtimeScribeBridgeManager =
  globalBridge.__realtimeScribeBridgeManager ||
  (globalBridge.__realtimeScribeBridgeManager = new RealtimeScribeBridgeManager());
