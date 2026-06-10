import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { createVerify } from "crypto";
import {
  FULL_ACCESS_PERMISSIONS,
  intersectPermissions,
  normalizePermissions,
  normalizeTenantAccessPolicy,
} from "@/lib/permissions";
import { evaluateAndSyncTenantBilling } from "@/lib/company-billing";
import { hasActiveDesktopSessionForUser } from "@/lib/desktop-security";

interface VerifyAuthOptions {
  includeTenantName?: boolean;
  /** Skip session-token enforcement (used by session & profile endpoints during login). */
  skipSessionCheck?: boolean;
  /** Skip company plan validity enforcement for bootstrap/system endpoints. */
  skipBillingCheck?: boolean;
}

const SESSION_COOKIE_NAME = "ps_session_token";
const DEFAULT_DESKTOP_ID_TOKEN_GRACE_MS = 6 * 60 * 60 * 1000;
const DESKTOP_ID_TOKEN_GRACE_MS = Number.isFinite(Number(process.env.DESKTOP_ID_TOKEN_GRACE_MS))
  ? Math.max(60_000, Math.floor(Number(process.env.DESKTOP_ID_TOKEN_GRACE_MS)))
  : DEFAULT_DESKTOP_ID_TOKEN_GRACE_MS;
const FIREBASE_SECURETOKEN_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
export const WEB_LOGIN_BLOCKED_MESSAGE = "Web login is disabled for this account";
export const WEB_LOGIN_BLOCKED_BY_DESKTOP_MESSAGE =
  "This account is currently active on desktop. Please sign out from desktop to continue on web.";

const getClientSessionTokens = (request: NextRequest) => {
  const cookieTokens = request.cookies
    .getAll(SESSION_COOKIE_NAME)
    .map((cookie) => cookie.value.trim())
    .filter((value) => value.length > 0);
  const rawCookieHeader = request.headers.get("cookie") || "";
  const rawCookieTokens = rawCookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`))
    .map((part) => part.slice(`${SESSION_COOKIE_NAME}=`.length).trim())
    .filter((value) => value.length > 0);
  const headerToken = request.headers.get("X-Session-Token")?.trim() || "";
  const mergedCookieTokens = [...cookieTokens, ...rawCookieTokens];
  const allTokens = headerToken
    ? [...mergedCookieTokens, headerToken]
    : mergedCookieTokens;
  return Array.from(new Set(allTokens));
};

const hasWebSessionContext = (request: NextRequest) =>
  getClientSessionTokens(request).length > 0;

const isDesktopGraceEligibleRequest = (request: NextRequest) => {
  if (hasWebSessionContext(request)) {
    return false;
  }

  const path = request.nextUrl.pathname;
  return path.startsWith("/api/sessions") || path.startsWith("/api/recordings");
};

type FirebaseDecodedTokenLike = {
  uid: string;
  email?: string;
  role?: unknown;
  tenantId?: unknown;
  auth_time?: number;
};

let signingCertCache:
  | {
      certs: Record<string, string>;
      expiresAtMs: number;
    }
  | null = null;

const parseMaxAgeSeconds = (cacheControl: string | null) => {
  if (!cacheControl) {
    return 300;
  }

  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) {
    return 300;
  }

  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 300;
  }

  return Math.floor(parsed);
};

const decodeBase64UrlJson = (value: string): Record<string, unknown> | null => {
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const json = Buffer.from(padded, "base64").toString("utf8");
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const verifyJwtSignature = (
  signedPayload: string,
  signaturePart: string,
  certificatePem: string
) => {
  try {
    const normalized = signaturePart.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const signature = Buffer.from(padded, "base64");

    const verifier = createVerify("RSA-SHA256");
    verifier.update(signedPayload);
    verifier.end();
    return verifier.verify(certificatePem, signature);
  } catch {
    return false;
  }
};

const getFirebaseSigningCerts = async () => {
  const now = Date.now();
  if (signingCertCache && signingCertCache.expiresAtMs > now) {
    return signingCertCache.certs;
  }

  const response = await fetch(FIREBASE_SECURETOKEN_CERTS_URL, {
    method: "GET",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase signing certs (${response.status})`);
  }

  const certs = (await response.json()) as Record<string, string>;
  const maxAgeSeconds = parseMaxAgeSeconds(response.headers.get("cache-control"));
  signingCertCache = {
    certs,
    expiresAtMs: now + maxAgeSeconds * 1000,
  };

  return certs;
};

const isExpiredTokenError = (error: unknown) => {
  const details = error as { code?: string; message?: string };
  const code = (details.code || "").toLowerCase();
  const message = (details.message || "").toLowerCase();

  return (
    code.includes("id-token-expired") ||
    message.includes("token has expired") ||
    message.includes("id token has expired") ||
    message.includes("jwt expired")
  );
};

const tryVerifyExpiredTokenForDesktop = async (
  request: NextRequest,
  token: string,
  originalError: unknown
): Promise<FirebaseDecodedTokenLike | null> => {
  if (!isExpiredTokenError(originalError) || !isDesktopGraceEligibleRequest(request)) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeBase64UrlJson(headerPart);
  const payload = decodeBase64UrlJson(payloadPart);
  if (!header || !payload) {
    return null;
  }

  const alg = typeof header.alg === "string" ? header.alg : "";
  const kid = typeof header.kid === "string" ? header.kid : "";
  if (alg !== "RS256" || !kid) {
    return null;
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    adminAuth.app.options.projectId;
  if (!projectId) {
    return null;
  }

  const certs = await getFirebaseSigningCerts();
  const cert = certs[kid];
  if (!cert) {
    return null;
  }

  const signedPayload = `${headerPart}.${payloadPart}`;
  if (!verifyJwtSignature(signedPayload, signaturePart, cert)) {
    return null;
  }

  const issuer = typeof payload.iss === "string" ? payload.iss : "";
  const audience = typeof payload.aud === "string" ? payload.aud : "";
  const subject = typeof payload.sub === "string" ? payload.sub : "";
  const exp = Number(payload.exp || 0);

  if (
    !subject ||
    subject.length > 128 ||
    audience !== projectId ||
    issuer !== `https://securetoken.google.com/${projectId}` ||
    !Number.isFinite(exp) ||
    exp <= 0
  ) {
    return null;
  }

  const nowMs = Date.now();
  const expiryMs = exp * 1000;
  if (nowMs <= expiryMs) {
    return null;
  }

  if (nowMs - expiryMs > DESKTOP_ID_TOKEN_GRACE_MS) {
    return null;
  }

  const hasDesktopSession = await hasActiveDesktopSessionForUser({ uid: subject });
  if (!hasDesktopSession) {
    return null;
  }

  return {
    uid: subject,
    email: typeof payload.email === "string" ? payload.email : undefined,
    role: payload.role,
    tenantId: payload.tenantId,
    auth_time: Number.isFinite(Number(payload.auth_time)) ? Number(payload.auth_time) : undefined,
  };
};

export const isWebLoginBlocked = (userData: Record<string, unknown>) =>
  userData.webLoginAllowed === false;

export const isDesktopExclusiveAccount = (userData: Record<string, unknown>) => {
  const accountType =
    typeof userData.accountType === "string" ? userData.accountType.toUpperCase() : "";
  return accountType === "GROSSING" || isWebLoginBlocked(userData);
};

export const isTokenRevokedBySessionPolicy = (
  userData: Record<string, unknown>,
  authTimeSeconds: number | undefined
) => {
  if (typeof authTimeSeconds !== "number" || authTimeSeconds <= 0) {
    return false;
  }

  const revokedAtRaw = userData.sessionRevokedAt;
  const revokedAtMs =
    typeof revokedAtRaw === "number"
      ? revokedAtRaw
      : typeof revokedAtRaw === "string"
      ? Date.parse(revokedAtRaw)
      : NaN;

  if (!Number.isFinite(revokedAtMs) || revokedAtMs <= 0) {
    return false;
  }

  return authTimeSeconds * 1000 < revokedAtMs;
};

/** Returned when the session token doesn't match (logged in on another device). */
export class SessionConflictError extends Error {
  constructor() {
    super("Session replaced — account is active on another device.");
    this.name = "SessionConflictError";
  }
}

/**
 * Utility: if `error` is a SessionConflictError return a 409 JSON response,
 * otherwise return null (let the caller handle the error normally).
 * Use inside catch blocks of API routes:
 *   catch (error) {
 *     const conflict = sessionConflictResponse(error);
 *     if (conflict) return conflict;
 *     ...original error handling...
 *   }
 */
export function sessionConflictResponse(
  error: unknown
): NextResponse | null {
  if (error instanceof SessionConflictError) {
    return NextResponse.json(
      { error: "session-conflict", message: error.message },
      { status: 409 }
    );
  }
  return null;
}

/**
 * Verifies Firebase ID token from the Authorization header
 * and returns the user profile from Firestore.
 */
export async function verifyAuth(
  request: NextRequest,
  options: VerifyAuthOptions = {}
) {
  const authHeader = request.headers.get("Authorization");

  if (!authHeader?.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.split("Bearer ")[1];

  try {
    let decodedToken: FirebaseDecodedTokenLike;
    try {
      decodedToken = (await adminAuth.verifyIdToken(token)) as FirebaseDecodedTokenLike;
    } catch (error) {
      const desktopFallback = await tryVerifyExpiredTokenForDesktop(request, token, error);
      if (!desktopFallback) {
        throw error;
      }

      decodedToken = desktopFallback;
    }

    const claimRole = decodedToken.role;
    const claimTenantId = decodedToken.tenantId;
    const normalizedRole: "SUPERADMIN" | "ADMIN" | "USER" =
      claimRole === "SUPERADMIN" || claimRole === "ADMIN" || claimRole === "USER"
        ? claimRole
        : "USER";

    const fallbackProfile = {
      uid: decodedToken.uid,
      email: decodedToken.email || null,
      name: null,
      role: normalizedRole,
      tenantId: typeof claimTenantId === "string" ? claimTenantId : null,
      tenantName: null,
      tenantLogo: null,
      accountType: "WEB",
      webLoginAllowed: true,
      machineId: null,
      permissions:
        normalizedRole === "SUPERADMIN"
          ? FULL_ACCESS_PERMISSIONS
          : intersectPermissions(
              normalizePermissions(null, normalizedRole),
              normalizeTenantAccessPolicy(null)
            ),
    };

    let userDoc: FirebaseFirestore.DocumentSnapshot | null = null;
    try {
      userDoc = await adminDb
        .collection("users")
        .doc(decodedToken.uid)
        .get();
    } catch (error) {
      console.warn("User profile lookup failed, using token claims fallback:", error);
      return fallbackProfile;
    }

    if (!userDoc.exists) {
      return fallbackProfile;
    }

    const userData = userDoc.data()!;

    const clientSessionTokens = getClientSessionTokens(request);
    const storedSessionToken =
      typeof userData.activeSessionToken === "string" ? userData.activeSessionToken : null;
    const hasMatchingStoredWebSession =
      storedSessionToken !== null && clientSessionTokens.includes(storedSessionToken);

    if (hasWebSessionContext(request) && isWebLoginBlocked(userData)) {
      return null;
    }

    if (hasWebSessionContext(request) && isTokenRevokedBySessionPolicy(userData, decodedToken.auth_time)) {
      return null;
    }

    // Keep already-established web sessions stable even when a desktop session appears.
    if (
      hasWebSessionContext(request) &&
      isDesktopExclusiveAccount(userData) &&
      !hasMatchingStoredWebSession &&
      (await hasActiveDesktopSessionForUser({ uid: decodedToken.uid }))
    ) {
      return null;
    }

    const resolvedRole: "SUPERADMIN" | "ADMIN" | "USER" =
      userData.role === "SUPERADMIN" || userData.role === "ADMIN" || userData.role === "USER"
        ? userData.role
        : normalizedRole;

    // ── Session enforcement for all roles ──
    // Endpoints that must bypass this during bootstrap can opt out via skipSessionCheck.
    if (!options.skipSessionCheck) {
      if (
        storedSessionToken &&
        clientSessionTokens.length > 0 &&
        !clientSessionTokens.includes(storedSessionToken)
      ) {
        throw new SessionConflictError();
      }
    }

    const resolvedTenantId =
      typeof userData.tenantId === "string"
        ? userData.tenantId
        : typeof claimTenantId === "string"
        ? claimTenantId
        : null;
    let tenantName: string | null =
      typeof userData.tenantName === "string" ? userData.tenantName : null;
    let tenantLogo: string | null =
      typeof userData.tenantLogo === "string" ? userData.tenantLogo : null;
    let tenantAccessPolicy = normalizeTenantAccessPolicy(null);

    if (resolvedTenantId && (options.includeTenantName || resolvedRole !== "SUPERADMIN")) {
      const tenantDoc = await adminDb
        .collection("tenants")
        .doc(resolvedTenantId)
        .get();
      if (tenantDoc.exists) {
        const tenantData = tenantDoc.data()!;

        if (!options.skipBillingCheck && resolvedRole !== "SUPERADMIN") {
          const billingEvaluation = await evaluateAndSyncTenantBilling({
            tenantId: resolvedTenantId,
            tenantData: tenantData as Record<string, unknown>,
          });

          if (billingEvaluation.expired) {
            console.warn("Access blocked: tenant plan expired", {
              tenantId: resolvedTenantId,
              planEndDate: billingEvaluation.planEndDateIso,
            });
            return null;
          }
        }

        tenantName = typeof tenantData.name === "string" ? tenantData.name : tenantName;
        tenantLogo = typeof tenantData.logo === "string" ? tenantData.logo : tenantLogo;
        tenantAccessPolicy = normalizeTenantAccessPolicy(tenantData.accessPolicy);
      }
    }

    const normalizedUserPermissions = normalizePermissions(userData.permissions, resolvedRole);
    const effectivePermissions =
      resolvedRole === "SUPERADMIN"
        ? FULL_ACCESS_PERMISSIONS
        : intersectPermissions(normalizedUserPermissions, tenantAccessPolicy);

    return {
      uid: decodedToken.uid,
      email:
        typeof decodedToken.email === "string"
          ? decodedToken.email
          : typeof userData.email === "string"
          ? userData.email
          : null,
      name: userData.name || null,
      role: resolvedRole,
      tenantId: resolvedTenantId,
      tenantName,
      tenantLogo,
      accountType: userData.accountType === "GROSSING" ? "GROSSING" : "WEB",
      webLoginAllowed: userData.webLoginAllowed !== false,
      machineId:
        typeof userData.machineId === "string" ? userData.machineId : null,
      permissions: effectivePermissions,
    };
  } catch (error) {
    // Re-throw session conflicts so API routes can return 409 instead of 401
    if (error instanceof SessionConflictError) {
      throw error;
    }
    console.error("Auth verification error:", error);
    return null;
  }
}
