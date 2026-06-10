/**
 * In-memory sliding-window rate limiter.
 *
 * Each limiter instance tracks requests by a key (typically IP address).
 * Old entries are pruned automatically to prevent unbounded memory growth.
 *
 * Usage:
 *   const limiter = createRateLimiter({ windowMs: 60_000, max: 30 });
 *   // In a route handler:
 *   const rl = limiter.check(request);
 *   if (!rl.allowed) return rl.response;
 */

import { NextRequest, NextResponse } from "next/server";

interface RateLimiterOptions {
  /** Time window in milliseconds (default: 60 000 = 1 minute) */
  windowMs?: number;
  /** Maximum requests per window (default: 30) */
  max?: number;
  /** Human-readable name for error messages */
  name?: string;
}

interface RateLimitResult {
  allowed: boolean;
  /** Pre-built 429 response — only present when `allowed` is false */
  response: NextResponse | null;
}

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX = 30;
const PRUNE_INTERVAL_MS = 5 * 60_000; // prune stale entries every 5 min

export function createRateLimiter(opts: RateLimiterOptions = {}) {
  const windowMs = opts.windowMs ?? DEFAULT_WINDOW_MS;
  const max = opts.max ?? DEFAULT_MAX;
  const name = opts.name ?? "api";

  /** key → array of request timestamps */
  const store = new Map<string, number[]>();
  let lastPrune = Date.now();

  function pruneStore() {
    const now = Date.now();
    if (now - lastPrune < PRUNE_INTERVAL_MS) return;
    lastPrune = now;
    const cutoff = now - windowMs;
    for (const [key, timestamps] of store) {
      const valid = timestamps.filter((t) => t > cutoff);
      if (valid.length === 0) {
        store.delete(key);
      } else {
        store.set(key, valid);
      }
    }
  }

  function getKey(request: NextRequest): string {
    // Prefer standard proxy headers, fall back to a constant
    return (
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown"
    );
  }

  function check(request: NextRequest): RateLimitResult {
    pruneStore();

    const key = `${name}:${getKey(request)}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    let timestamps = store.get(key) || [];
    timestamps = timestamps.filter((t) => t > cutoff);

    if (timestamps.length >= max) {
      const retryAfterSec = Math.ceil(windowMs / 1000);
      const response = NextResponse.json(
        { error: `Too many requests. Please try again later.` },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSec),
            "X-RateLimit-Limit": String(max),
            "X-RateLimit-Remaining": "0",
          },
        }
      );
      return { allowed: false, response };
    }

    timestamps.push(now);
    store.set(key, timestamps);

    return { allowed: true, response: null };
  }

  return { check };
}

/* ------------------------------------------------------------------ */
/*  Pre-configured limiters for different endpoint categories          */
/* ------------------------------------------------------------------ */

/** Auth endpoints — 5 requests per minute */
export const authLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 5,
  name: "auth",
});

/** Branding (unauthenticated) — 10 requests per minute */
export const brandingLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  name: "branding",
});

/** General authenticated API — 30 requests per minute */
export const apiLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  name: "api",
});

/** Heavy / expensive endpoints (transcribe, formatting) — 10 per minute */
export const heavyLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  name: "heavy",
});
