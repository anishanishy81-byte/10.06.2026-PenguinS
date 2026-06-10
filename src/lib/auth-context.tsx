"use client";

import { createContext, useContext, useEffect, useState, useRef, useCallback, ReactNode } from "react";
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
import { UserPermissions, normalizePermissions } from "@/lib/permissions";

/**
 * Convenience wrapper around `fetch` that auto-injects the
 * `Authorization` header.
 * Use this in client components instead of raw `fetch` for authenticated calls.
 */
export async function authFetch(
  url: string,
  init: RequestInit = {},
  firebaseUser?: User | null
): Promise<Response> {
  const currentUser = firebaseUser ?? auth.currentUser;
  const token = currentUser ? await currentUser.getIdToken() : null;

  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);

  return fetch(url, { ...init, headers, credentials: "include" });
}

interface UserProfile {
  uid: string;
  email: string | null;
  name: string | null;
  role: "SUPERADMIN" | "ADMIN" | "USER";
  tenantId: string | null;
  tenantName: string | null;
  tenantLogo: string | null;
  permissions: UserPermissions;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  /** Non-null when the user was kicked out by another device. */
  sessionKicked: string | null;
  setIdleLogoutExemption: (key: string, enabled: boolean) => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  sessionKicked: null,
  setIdleLogoutExemption: () => {},
  signIn: async () => {},
  signOut: async () => {},
});

const SESSION_CHECK_INTERVAL_MS = 30_000; // 30 seconds
const INACTIVITY_LOGOUT_MS = 10 * 60 * 1000; // 10 minutes
const INACTIVITY_CHECK_INTERVAL_MS = 15_000;
const SESSION_REGISTER_MAX_ATTEMPTS = 3;
const SESSION_REGISTER_RETRY_DELAY_MS = 300;
const SESSION_RECOVERY_REGISTER_REASONS = new Set([
  "no-session-token",
]);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionKicked, setSessionKicked] = useState<string | null>(null);
  const sessionCheckRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inactivityCheckRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const skipNextAuthStateRegisterRef = useRef(false);
  const sessionInvalidStreakRef = useRef(0);
  const lastActivityAtRef = useRef<number>(Date.now());
  const idleLogoutInProgressRef = useRef(false);
  const idleExemptionsRef = useRef<Map<string, true>>(new Map());

  const markActivity = useCallback(() => {
    lastActivityAtRef.current = Date.now();
  }, []);

  const hasIdleExemption = useCallback(() => {
    return idleExemptionsRef.current.size > 0;
  }, []);

  const setIdleLogoutExemption = useCallback((key: string, enabled: boolean) => {
    if (!key) return;
    if (enabled) {
      idleExemptionsRef.current.set(key, true);
      return;
    }
    idleExemptionsRef.current.delete(key);
  }, []);

  /* ── Register a new session with the server ── */
  const registerSession = useCallback(async (firebaseUser: User) => {
    for (let attempt = 1; attempt <= SESSION_REGISTER_MAX_ATTEMPTS; attempt += 1) {
      try {
        const token = await firebaseUser.getIdToken(true);
        const res = await fetch("/api/auth/session", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          credentials: "include",
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          const message =
            typeof data.message === "string"
              ? data.message
              : typeof data.error === "string"
              ? data.error
              : "Failed to register session cookie";
          console.error("registerSession: server responded with error", {
            status: res.status,
            body: data,
          });
          throw new Error(message);
        }

        const checkRes = await fetch("/api/auth/session", {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          credentials: "include",
        });
        if (!checkRes.ok) {
          const data = await checkRes.json().catch(() => ({}));
          console.error("registerSession: verify check failed", {
            status: checkRes.status,
            body: data,
          });
          throw new Error("Failed to verify registered session");
        }

        const checkData = await checkRes.json();
        if (checkData?.valid) {
          return true;
        }

        throw new Error("Session token not active yet");
      } catch (err) {
        console.error("registerSession attempt failed", { attempt, error: err });
        const message = err instanceof Error ? err.message : "Failed to register session";
        const nonRetriable =
          message.toLowerCase().includes("desktop") ||
          message.toLowerCase().includes("too many requests") ||
          message.toLowerCase().includes("grossing users");

        if (nonRetriable) {
          throw err;
        }

        if (attempt >= SESSION_REGISTER_MAX_ATTEMPTS) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, SESSION_REGISTER_RETRY_DELAY_MS));
      }
    }

    throw new Error("Failed to register session");
  }, []);

  const ensureRegisteredSession = useCallback(async (firebaseUser: User) => {
    const token = await firebaseUser.getIdToken();
    const checkRes = await fetch("/api/auth/session", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      credentials: "include",
    });

    if (checkRes.ok) {
      const data = await checkRes.json().catch(() => ({}));
      if (data?.valid) {
        return true;
      }

      console.debug("ensureRegisteredSession: session check returned", data);

      const reason = typeof data?.reason === "string" ? data.reason : "";
      if (!SESSION_RECOVERY_REGISTER_REASONS.has(reason)) {
        const message =
          reason === "session-replaced"
            ? "Your account was signed in on another device. Please sign in again."
            : reason === "desktop-session-active"
            ? "You were logged out because this account is active on a desktop machine."
            : reason === "token-revoked"
            ? "Your session is no longer valid. Please sign in again."
            : "Unable to continue web session.";
        throw new Error(message);
      }
    }

    return registerSession(firebaseUser);
  }, [registerSession]);

  /* ── Validate the session is still active ── */
  const validateSession = useCallback(async (firebaseUser: User) => {
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/auth/session", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      console.debug("validateSession: /api/auth/session ->", { status: res.status, body: data });
      if (res.ok) {
        if (data.valid) {
          sessionInvalidStreakRef.current = 0;
          return;
        }

        if (!data.valid && (data.reason === "session-replaced" || data.reason === "desktop-session-active" || data.reason === "token-revoked")) {
          const shouldLogoutImmediately = data.reason === "session-replaced";

          if (!shouldLogoutImmediately) {
            sessionInvalidStreakRef.current += 1;
            if (sessionInvalidStreakRef.current < 2) {
              return;
            }
          }

          const reasonMessage =
            data.reason === "desktop-session-active"
              ? "You were logged out because this account is active on a desktop machine."
              : data.reason === "token-revoked"
              ? "Your session is no longer valid. Please sign in again."
              : "Your account was signed in on another device. You have been logged out.";
          setSessionKicked(reasonMessage);
          await firebaseSignOut(auth);
          setProfile(null);
          sessionInvalidStreakRef.current = 0;
          return;
        }

        sessionInvalidStreakRef.current = 0;
      }
    } catch {
      /* network error – tolerate, retry next interval */
    }
  }, []);

  /* ── Start / stop the heartbeat ── */
  const startSessionHeartbeat = useCallback(
    (firebaseUser: User) => {
      if (sessionCheckRef.current) clearInterval(sessionCheckRef.current);
      void validateSession(firebaseUser);
      sessionCheckRef.current = setInterval(() => {
        validateSession(firebaseUser);
      }, SESSION_CHECK_INTERVAL_MS);
    },
    [validateSession]
  );

  const stopSessionHeartbeat = useCallback(() => {
    if (sessionCheckRef.current) {
      clearInterval(sessionCheckRef.current);
      sessionCheckRef.current = null;
    }
  }, []);

  const stopInactivityWatch = useCallback(() => {
    if (inactivityCheckRef.current) {
      clearInterval(inactivityCheckRef.current);
      inactivityCheckRef.current = null;
    }
  }, []);

  const getFallbackProfile = async (firebaseUser: User): Promise<UserProfile> => {
    const tokenResult = await firebaseUser.getIdTokenResult(true);
    const roleClaim = tokenResult.claims.role;
    const tenantIdClaim = tokenResult.claims.tenantId;

    const role =
      roleClaim === "SUPERADMIN" || roleClaim === "ADMIN" || roleClaim === "USER"
        ? roleClaim
        : "USER";

    return {
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      name: firebaseUser.displayName,
      role,
      tenantId: typeof tenantIdClaim === "string" ? tenantIdClaim : null,
      tenantName: null,
      tenantLogo: null,
      permissions: normalizePermissions(null, role),
    };
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);

      if (firebaseUser) {
        try {
          // Avoid a duplicate register call when handleSignIn just registered.
          if (skipNextAuthStateRegisterRef.current) {
            skipNextAuthStateRegisterRef.current = false;
          } else {
            // Ensure a valid server session without rotating token on every restore.
            await ensureRegisteredSession(firebaseUser);
          }
        } catch (error) {
          const message =
            error instanceof Error && error.message
              ? error.message
              : "Unable to continue web session.";
          setSessionKicked(message);
          await firebaseSignOut(auth);
          setProfile(null);
          setLoading(false);
          return;
        }

        // Fetch user profile from our API with one recovery retry for transient auth/cookie races.
        try {
          const fetchProfileResponse = async () => {
            const token = await firebaseUser.getIdToken(true);
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 4000);
            try {
                const res = await fetch("/api/auth/profile", {
                  headers: { Authorization: `Bearer ${token}` },
                  signal: controller.signal,
                  credentials: "include",
                });
              const data = await res.json().catch(() => ({}));
              return { res, data };
            } finally {
              clearTimeout(timeout);
            }
          };

          let profileResponse = await fetchProfileResponse();
          if (!profileResponse.res.ok && (profileResponse.res.status === 401 || profileResponse.res.status === 403)) {
            await ensureRegisteredSession(firebaseUser);
            profileResponse = await fetchProfileResponse();
          }

          const payload =
            profileResponse.data && typeof profileResponse.data === "object"
              ? (profileResponse.data as { profile?: UserProfile; error?: string })
              : null;

          if (profileResponse.res.ok && payload?.profile) {
            setProfile(payload.profile);
          } else if (profileResponse.res.status === 401 || profileResponse.res.status === 403) {
            const message =
              typeof payload?.error === "string" && payload.error.trim().length > 0
                ? payload.error
                : "Unable to continue web session.";
            setSessionKicked(message);
            await firebaseSignOut(auth);
            setProfile(null);
            setLoading(false);
            return;
          } else {
            const fallbackProfile = await getFallbackProfile(firebaseUser);
            setProfile(fallbackProfile);
          }
        } catch {
          try {
            const fallbackProfile = await getFallbackProfile(firebaseUser);
            setProfile(fallbackProfile);
          } catch {
            setProfile(null);
          }
        } finally {
          startSessionHeartbeat(firebaseUser);
        }
      } else {
        setProfile(null);
        stopSessionHeartbeat();
        stopInactivityWatch();
        sessionInvalidStreakRef.current = 0;
        idleExemptionsRef.current.clear();
        idleLogoutInProgressRef.current = false;
      }

      setLoading(false);
    });

    return () => {
      unsubscribe();
      stopSessionHeartbeat();
      stopInactivityWatch();
    };
  }, [ensureRegisteredSession, startSessionHeartbeat, stopSessionHeartbeat, stopInactivityWatch]);

  useEffect(() => {
    if (!user) {
      stopInactivityWatch();
      return;
    }

    markActivity();
    const onActivity = () => markActivity();
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        markActivity();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", onActivity, { passive: true });
      window.addEventListener("keydown", onActivity);
      window.addEventListener("mousemove", onActivity, { passive: true });
      window.addEventListener("scroll", onActivity, { passive: true });
      window.addEventListener("touchstart", onActivity, { passive: true });
      document.addEventListener("visibilitychange", onVisibility);
    }

    stopInactivityWatch();
    inactivityCheckRef.current = setInterval(async () => {
      if (!auth.currentUser) return;
      if (idleLogoutInProgressRef.current) return;
      if (hasIdleExemption()) return;

      const inactiveForMs = Date.now() - lastActivityAtRef.current;
      if (inactiveForMs < INACTIVITY_LOGOUT_MS) return;

      idleLogoutInProgressRef.current = true;
      setSessionKicked("You were logged out after 10 minutes of inactivity.");

      try {
        const current = auth.currentUser;
        if (current) {
          const token = await current.getIdToken();
          await fetch("/api/auth/session", {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
            credentials: "include",
          });
        }
      } catch {
        // ignore logout cleanup errors
      }

      stopSessionHeartbeat();
      stopInactivityWatch();
      await firebaseSignOut(auth);
      setProfile(null);
      idleExemptionsRef.current.clear();
      idleLogoutInProgressRef.current = false;
    }, INACTIVITY_CHECK_INTERVAL_MS);

    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("pointerdown", onActivity);
        window.removeEventListener("keydown", onActivity);
        window.removeEventListener("mousemove", onActivity);
        window.removeEventListener("scroll", onActivity);
        window.removeEventListener("touchstart", onActivity);
        document.removeEventListener("visibilitychange", onVisibility);
      }
      stopInactivityWatch();
    };
  }, [
    hasIdleExemption,
    markActivity,
    stopInactivityWatch,
    stopSessionHeartbeat,
    user,
  ]);

  const handleSignIn = async (email: string, password: string) => {
    setSessionKicked(null);
    markActivity();
    sessionInvalidStreakRef.current = 0;
    skipNextAuthStateRegisterRef.current = true;

    let cred: Awaited<ReturnType<typeof signInWithEmailAndPassword>>;
    try {
      cred = await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      skipNextAuthStateRegisterRef.current = false;
      throw error;
    }

    // Register a new session — invalidates any previous device
    try {
      await registerSession(cred.user);
    } catch (error) {
      skipNextAuthStateRegisterRef.current = false;
      await firebaseSignOut(auth);
      if (error instanceof Error && error.message) {
        throw error;
      }
      throw new Error("Unable to complete sign-in session. Please try once more.");
    }
  };

  const handleSignOut = async () => {
    try {
      const current = auth.currentUser;
      if (current) {
        const token = await current.getIdToken();
        await fetch("/api/auth/session", {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
          credentials: "include",
        });
      }
    } catch {
      // ignore logout cleanup errors
    }
    stopSessionHeartbeat();
    stopInactivityWatch();
    await firebaseSignOut(auth);
    setProfile(null);
    sessionInvalidStreakRef.current = 0;
    idleExemptionsRef.current.clear();
    idleLogoutInProgressRef.current = false;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        sessionKicked,
        setIdleLogoutExemption,
        signIn: handleSignIn,
        signOut: handleSignOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
