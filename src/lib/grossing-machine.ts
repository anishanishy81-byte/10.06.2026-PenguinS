export const GROSSING_ENDPOINT_GROUPS: Record<string, string[]> = {
  sessions: [
    "/api/sessions",
    "/api/sessions/:sessionId",
    "/api/sessions/:sessionId/audio",
    "/api/sessions/:sessionId/complete",
  ],
  recordings: [
    "/api/recordings",
    "/api/recordings/upload-session",
  ],
  recordingSessions: [
    "/api/realtime-transcriptions",
    "/api/realtime-transcriptions/:transcriptionId",
  ],
  support: ["/api/support"],
  notifications: ["/api/notifications"],
};

export const GROSSING_ENDPOINT_OPTIONS = Object.values(
  GROSSING_ENDPOINT_GROUPS
).flat();

export type MachineActivationStatus =
  | "PENDING"
  | "ACTIVE"
  | "DEACTIVATED";

export type GrossingUserAccountType = "WEB" | "GROSSING";

export function normalizeAllowedEndpoints(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const allowed = new Set(GROSSING_ENDPOINT_OPTIONS);
  const next = new Set<string>();

  for (const value of input) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (allowed.has(trimmed)) {
      next.add(trimmed);
    }
  }

  return [...next];
}

export function currentUsageMonth() {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}`;
}

export function isoNow() {
  return new Date().toISOString();
}
