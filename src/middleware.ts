import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const UPSTASH_REDIS_REST_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_REDIS_REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

const parsePositiveInt = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

const RATE_LIMIT_WINDOW_MS = parsePositiveInt(
  process.env.RATE_LIMIT_WINDOW_MS,
  60_000
);
const RATE_LIMIT_AUTH_MAX = parsePositiveInt(process.env.RATE_LIMIT_AUTH_MAX, 20);
const RATE_LIMIT_BRANDING_MAX = parsePositiveInt(
  process.env.RATE_LIMIT_BRANDING_MAX,
  40
);
const RATE_LIMIT_HEAVY_MAX = parsePositiveInt(process.env.RATE_LIMIT_HEAVY_MAX, 30);
const RATE_LIMIT_API_MAX = parsePositiveInt(process.env.RATE_LIMIT_API_MAX, 150);
const RATE_LIMIT_REALTIME_MAX = parsePositiveInt(
  process.env.RATE_LIMIT_REALTIME_MAX,
  420
);
const RATE_LIMIT_MARKETING_MAX = parsePositiveInt(
  process.env.RATE_LIMIT_MARKETING_MAX,
  8
);

/* ==========================================================================
   In-memory sliding-window rate limiter
   ========================================================================== */

const stores = new Map<string, Map<string, number[]>>();
let lastPrune = Date.now();

function rateLimit(
  request: NextRequest,
  tier: string,
  windowMs: number,
  max: number
): NextResponse | null {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  const key = `${tier}:${ip}`;

  if (!stores.has(tier)) stores.set(tier, new Map());
  const store = stores.get(tier)!;

  const now = Date.now();
  const cutoff = now - windowMs;
  let timestamps = store.get(key) || [];
  timestamps = timestamps.filter((t) => t > cutoff);

  if (timestamps.length >= max) {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.ceil(windowMs / 1000)),
          "X-RateLimit-Limit": String(max),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  timestamps.push(now);
  store.set(key, timestamps);

  // Periodic prune (every 5 min)
  if (now - lastPrune > 300_000) {
    lastPrune = now;
    for (const [, s] of stores) {
      for (const [k, ts] of s) {
        const valid = ts.filter((t) => t > now - 300_000);
        if (valid.length === 0) s.delete(k);
        else s.set(k, valid);
      }
    }
  }

  return null;
}

async function rateLimitDistributed(
  request: NextRequest,
  tier: string,
  windowMs: number,
  max: number
): Promise<NextResponse | null> {
  if (!UPSTASH_REDIS_REST_URL || !UPSTASH_REDIS_REST_TOKEN) {
    return rateLimit(request, tier, windowMs, max);
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  const bucket = Math.floor(Date.now() / windowMs);
  const key = `rl:${tier}:${ip}:${bucket}`;
  const ttlSeconds = Math.ceil(windowMs / 1000) + 2;

  try {
    const incrRes = await fetch(
      `${UPSTASH_REDIS_REST_URL}/incr/${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}`,
        },
        cache: "no-store",
      }
    );

    if (!incrRes.ok) {
      return rateLimit(request, tier, windowMs, max);
    }

    const incrBody = await incrRes.json();
    const count = Number(incrBody?.result || 0);

    if (count === 1) {
      await fetch(
        `${UPSTASH_REDIS_REST_URL}/expire/${encodeURIComponent(key)}/${ttlSeconds}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}`,
          },
          cache: "no-store",
        }
      ).catch(() => {});
    }

    if (count > max) {
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil(windowMs / 1000)),
            "X-RateLimit-Limit": String(max),
            "X-RateLimit-Remaining": "0",
          },
        }
      );
    }

    return null;
  } catch {
    return rateLimit(request, tier, windowMs, max);
  }
}

/* ==========================================================================
   Rate-limit tier resolution
  Workflow defaults: auth 20/min · branding 40/min · heavy 30/min · marketing 8/min · general 150/min
  Override with env vars: RATE_LIMIT_WINDOW_MS, RATE_LIMIT_*_MAX
   ========================================================================== */

function getTier(
  pathname: string,
  method: string
): { tier: string; windowMs: number; max: number } | null {
  if (pathname.startsWith("/api/auth/branding"))
    return {
      tier: "branding",
      windowMs: RATE_LIMIT_WINDOW_MS,
      max: RATE_LIMIT_BRANDING_MAX,
    };
  if (pathname.startsWith("/api/auth/"))
    return {
      tier: "auth",
      windowMs: RATE_LIMIT_WINDOW_MS,
      max: RATE_LIMIT_AUTH_MAX,
    };

  if (pathname.startsWith("/api/realtime-transcriptions"))
    return {
      tier: "realtime",
      windowMs: RATE_LIMIT_WINDOW_MS,
      max: RATE_LIMIT_REALTIME_MAX,
    };

  if (
    pathname === "/api/marketing/pricing-leads" ||
    pathname === "/api/marketing/contact-leads" ||
    pathname === "/api/marketing/newsletter-leads"
  )
    return {
      tier: "marketing",
      windowMs: RATE_LIMIT_WINDOW_MS,
      max: RATE_LIMIT_MARKETING_MAX,
    };

  // Heavy / expensive endpoints (mutations only)
  if (
    (pathname === "/api/transcribe" && method === "POST") ||
    (pathname === "/api/formating" &&
      (method === "POST" || method === "PATCH")) ||
    (pathname === "/api/recordings" && method === "POST") ||
    pathname.startsWith("/api/superadmin/custom-mail") ||
    pathname.startsWith("/api/superadmin/company-delete")
  )
    return {
      tier: "heavy",
      windowMs: RATE_LIMIT_WINDOW_MS,
      max: RATE_LIMIT_HEAVY_MAX,
    };

  if (pathname.startsWith("/api/"))
    return {
      tier: "api",
      windowMs: RATE_LIMIT_WINDOW_MS,
      max: RATE_LIMIT_API_MAX,
    };

  return null;
}

/* ==========================================================================
   Middleware — rate limiting · CSRF · security headers
   ========================================================================== */

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method;
  const isDesktopRoute = pathname.startsWith("/api/desktop/");

  /* ---- Rate limiting (API routes only) ---- */
  const tier = getTier(pathname, method);
  if (tier) {
    const blocked = await rateLimitDistributed(
      request,
      tier.tier,
      tier.windowMs,
      tier.max
    );
    if (blocked) return blocked;
  }

  /* ---- CSRF origin validation (state-changing API requests) ---- */
  if (
    pathname.startsWith("/api/") &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(method) &&
    !isDesktopRoute
  ) {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    const hasAuthorization = !!request.headers.get("authorization");
    const fetchSite = request.headers.get("sec-fetch-site");

    if (!origin && !hasAuthorization) {
      return NextResponse.json(
        { error: "Missing origin for state-changing request" },
        { status: 403 }
      );
    }

    if (
      fetchSite &&
      fetchSite !== "same-origin" &&
      fetchSite !== "same-site" &&
      fetchSite !== "none"
    ) {
      return NextResponse.json(
        { error: "Cross-site request blocked" },
        { status: 403 }
      );
    }

    if (origin) {
      try {
        const originHost = new URL(origin).host;
        if (host && originHost !== host) {
          return NextResponse.json(
            { error: "Cross-origin request blocked" },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: "Invalid origin" },
          { status: 403 }
        );
      }
    }
  }

  /* ---- Response with security headers ---- */
  const response = NextResponse.next();

  response.headers.set("Permissions-Policy", "microphone=(self), camera=()");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains; preload"
  );
  response.headers.set("X-XSS-Protection", "1; mode=block");
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: data: mediastream: https://firebasestorage.googleapis.com https://storage.googleapis.com",
      "font-src 'self' data:",
      "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com wss://*.firebaseapp.com",
      "frame-src 'self' https://*.firebaseapp.com https://*.google.com https://*.googleapis.com",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
    ].join("; ")
  );

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
