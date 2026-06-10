import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { randomUUID } from "crypto";
import {
  isDesktopExclusiveAccount,
  isTokenRevokedBySessionPolicy,
  isWebLoginBlocked,
  WEB_LOGIN_BLOCKED_BY_DESKTOP_MESSAGE,
  WEB_LOGIN_BLOCKED_MESSAGE,
} from "@/lib/verify-auth";
import { hasActiveDesktopSessionForUser } from "@/lib/desktop-security";

const SESSION_COOKIE_NAME = "ps_session_token";
const SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 14; // 14 days
const SESSION_RECOVERY_WINDOW_MS = 2 * 60 * 1000;
const AUTH_TIME_SKEW_MS = 60 * 1000;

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

const getSessionCookieDomain = (request: NextRequest) => {
  if (process.env.NODE_ENV !== "production") {
    return undefined;
  }

  const host = request.nextUrl.hostname.toLowerCase();
  if (host === "penguinscribe.com" || host.endsWith(".penguinscribe.com")) {
    return "penguinscribe.com";
  }

  return undefined;
};

/**
 * POST — Register a new session after login.
 * Generates a unique session token, stores it in the user doc,
 * and returns it to the client. Any previous session is invalidated.
 *
 * GET — Validate the current session is still active.
 * Returns { valid: true/false, reason? }.
 */

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      console.debug("Session registration POST missing Authorization header", {
        host: request.headers.get("host"),
      });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    console.debug("Session registration POST called", {
      url: request.url,
      host: request.headers.get("host"),
      cookieHeaderPresent: Boolean(request.headers.get("cookie")),
      sessionCookiesCount: request.cookies.getAll(SESSION_COOKIE_NAME).length,
      xSessionHeaderPresent: Boolean(request.headers.get("X-Session-Token")),
    });

    const token = authHeader.split("Bearer ")[1];
    let decoded: any;
    try {
      decoded = await adminAuth.verifyIdToken(token);
    } catch (err) {
      console.error("Session registration: adminAuth.verifyIdToken failed", {
        error: err instanceof Error ? err.message : String(err),
        hasServiceAccountKey: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_KEY),
        hasProjectId: Boolean(process.env.FIREBASE_PROJECT_ID),
        hasClientEmail: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
        hasPrivateKey: Boolean(process.env.FIREBASE_PRIVATE_KEY),
        secretsBackend: process.env.SECRETS_BACKEND,
        allowPlaintextEnv: process.env.ALLOW_PLAINTEXT_ENV_SECRETS,
        nodeEnv: process.env.NODE_ENV,
      });
      return NextResponse.json({ error: "Server configuration error during token verification" }, { status: 500 });
    }

    const uid = decoded.uid;

    const userDoc = await adminDb.collection("users").doc(uid).get();
    const userData = userDoc.data() || {};
    const clientSessionTokens = getClientSessionTokens(request);
    const storedSessionToken =
      typeof userData.activeSessionToken === "string"
        ? userData.activeSessionToken
        : null;
    const lastLoginAtMs =
      typeof userData.lastLoginAt === "string"
        ? Date.parse(userData.lastLoginAt)
        : NaN;
    const authTimeMs =
      typeof decoded.auth_time === "number" ? decoded.auth_time * 1000 : NaN;
    const isNewLoginEvent =
      !!storedSessionToken &&
      Number.isFinite(lastLoginAtMs) &&
      Number.isFinite(authTimeMs) &&
      authTimeMs > lastLoginAtMs + AUTH_TIME_SKEW_MS;

    if (isWebLoginBlocked(userData)) {
      return NextResponse.json(
        { error: WEB_LOGIN_BLOCKED_MESSAGE },
        { status: 403 }
      );
    }

    if (isTokenRevokedBySessionPolicy(userData, decoded.auth_time)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (
      isDesktopExclusiveAccount(userData) &&
      (await hasActiveDesktopSessionForUser({ uid }))
    ) {
      return NextResponse.json(
        {
          error: "desktop-session-active",
          message: WEB_LOGIN_BLOCKED_BY_DESKTOP_MESSAGE,
        },
        { status: 409 }
      );
    }

    // Keep an existing web session stable unless this is clearly a new login event.
    if (
      storedSessionToken &&
      (clientSessionTokens.includes(storedSessionToken) || !isNewLoginEvent)
    ) {
      const response = NextResponse.json({ ok: true, reused: true });
      const cookieDomain = getSessionCookieDomain(request);
      response.cookies.set({
        name: SESSION_COOKIE_NAME,
        value: storedSessionToken,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
        ...(cookieDomain ? { domain: cookieDomain } : {}),
      });
      return response;
    }

    // Generate a unique session token
    const sessionToken = randomUUID();
    const now = new Date().toISOString();

    console.debug("Session registration: storing new session token (preview)", {
      uid,
      sessionTokenPreview: `${sessionToken.slice(0, 8)}...`,
      userAgent: request.headers.get("User-Agent") || "unknown",
    });

    // Store in Firestore – overwrites any previous session
    await adminDb
      .collection("users")
      .doc(uid)
      .set(
        {
          activeSessionToken: sessionToken,
          lastLoginAt: now,
          lastLoginDevice: request.headers.get("User-Agent") || "unknown",
        },
        { merge: true }
      );

    const response = NextResponse.json({ ok: true });
    const cookieDomain = getSessionCookieDomain(request);
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
      ...(cookieDomain ? { domain: cookieDomain } : {}),
    });

    return response;
  } catch (error) {
    console.error("Session registration error:", {
      error: error instanceof Error ? error.message : String(error),
      host: request.headers.get("host"),
      cookieHeaderPresent: Boolean(request.headers.get("cookie")),
    });
    return NextResponse.json(
      { error: "Failed to register session" },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ valid: false, reason: "unauthorized" });
    }

    const token = authHeader.split("Bearer ")[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;

    const machineUserDoc = await adminDb.collection("users").doc(uid).get();
    const machineUserData = machineUserDoc.data() || {};
    if (isWebLoginBlocked(machineUserData)) {
      return NextResponse.json({ valid: false, reason: "grossing-desktop-only" });
    }

    if (isTokenRevokedBySessionPolicy(machineUserData, decoded.auth_time)) {
      return NextResponse.json({ valid: false, reason: "token-revoked" });
    }

    if (
      isDesktopExclusiveAccount(machineUserData) &&
      (await hasActiveDesktopSessionForUser({ uid }))
    ) {
      return NextResponse.json({
        valid: false,
        reason: "desktop-session-active",
      });
    }

    const clientSessionTokens = getClientSessionTokens(request);

    const userDoc = await adminDb.collection("users").doc(uid).get();
    if (!userDoc.exists) {
      return NextResponse.json({
        valid: false,
        reason: "user-not-found",
      });
    }

    const userData = userDoc.data()!;
    const storedToken =
      typeof userData.activeSessionToken === "string"
        ? userData.activeSessionToken
        : null;
    const nowMs = Date.now();
    const lastLoginAtMs =
      typeof userData.lastLoginAt === "string"
        ? Date.parse(userData.lastLoginAt)
        : NaN;
    const authTimeMs =
      typeof decoded.auth_time === "number" ? decoded.auth_time * 1000 : NaN;
    const canRecoverSessionCookie =
      !!storedToken &&
      Number.isFinite(lastLoginAtMs) &&
      Number.isFinite(authTimeMs) &&
      nowMs - lastLoginAtMs <= SESSION_RECOVERY_WINDOW_MS &&
      authTimeMs + AUTH_TIME_SKEW_MS >= lastLoginAtMs;

    if (!storedToken) {
      return NextResponse.json({
        valid: false,
        reason: "session-replaced",
      });
    }

    if (clientSessionTokens.includes(storedToken)) {
      return NextResponse.json({ valid: true });
    }

    if (canRecoverSessionCookie) {
      const response = NextResponse.json({ valid: true, recovered: true });
      const cookieDomain = getSessionCookieDomain(request);
      response.cookies.set({
        name: SESSION_COOKIE_NAME,
        value: storedToken,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
        ...(cookieDomain ? { domain: cookieDomain } : {}),
      });
      return response;
    }

    if (clientSessionTokens.length === 0) {
      return NextResponse.json({
        valid: false,
        reason: "no-session-token",
      });
    }

    return NextResponse.json({
      valid: false,
      reason: "session-replaced",
    });
  } catch (error) {
    console.error("Session validation error:", {
      error: error instanceof Error ? error.message : String(error),
      host: request.headers.get("host"),
      cookieHeaderPresent: Boolean(request.headers.get("cookie")),
    });
    return NextResponse.json({
      valid: false,
      reason: "error",
    });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      const response = NextResponse.json({ ok: true });
      const cookieDomain = getSessionCookieDomain(request);
      response.cookies.set({
        name: SESSION_COOKIE_NAME,
        value: "",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
        ...(cookieDomain ? { domain: cookieDomain } : {}),
      });
      return response;
    }

    const token = authHeader.split("Bearer ")[1];
    const decoded = await adminAuth.verifyIdToken(token);

    // Only clear the DB session token when this request owns the active session.
    // This prevents an old device from logging out the newly active device.
    const userRef = adminDb.collection("users").doc(decoded.uid);
    const userDoc = await userRef.get();
    const userData = userDoc.data() || {};
    const storedToken =
      typeof userData.activeSessionToken === "string"
        ? userData.activeSessionToken
        : null;
    const clientSessionTokens = getClientSessionTokens(request);

    if (
      storedToken &&
      clientSessionTokens.includes(storedToken)
    ) {
      await userRef.set(
        {
          activeSessionToken: null,
        },
        { merge: true }
      );
    }

    const response = NextResponse.json({ ok: true });
    const cookieDomain = getSessionCookieDomain(request);
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: "",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
      ...(cookieDomain ? { domain: cookieDomain } : {}),
    });
    return response;
  } catch (error) {
    console.error("Session clear error:", error);
    const response = NextResponse.json({ ok: true });
    const cookieDomain = getSessionCookieDomain(request);
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: "",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
      ...(cookieDomain ? { domain: cookieDomain } : {}),
    });
    return response;
  }
}
