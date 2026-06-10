import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";

const PUBLIC_EMAIL_BRANDING_ENABLED =
  (process.env.ENABLE_PUBLIC_EMAIL_BRANDING || "false").toLowerCase() ===
  "true";

const EMPTY_BRANDING = { name: null, logo: null } as const;

/**
 * Enforce a minimum response time to prevent timing-based email enumeration.
 * Every response takes at least MIN_RESPONSE_MS regardless of the code path.
 */
const MIN_RESPONSE_MS = 200;

async function enforceMinDelay(start: number) {
  const elapsed = Date.now() - start;
  if (elapsed < MIN_RESPONSE_MS) {
    await new Promise((r) => setTimeout(r, MIN_RESPONSE_MS - elapsed));
  }
}

/**
 * Public endpoint — returns company name & logo for a given email.
 * Used on the login page so admins/users see their own company branding.
 *
 * Security hardening:
 *  - Rate limited to 10 req/min per IP (enforced in middleware)
 *  - Consistent response timing to prevent email enumeration
 *  - Public email branding is disabled by default (opt-in via env)
 *  - CSRF origin check in middleware
 */
export async function POST(request: NextRequest) {
  const start = Date.now();
  try {
    if (!PUBLIC_EMAIL_BRANDING_ENABLED) {
      await enforceMinDelay(start);
      return NextResponse.json({ branding: EMPTY_BRANDING });
    }

    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!email) {
      await enforceMinDelay(start);
      return NextResponse.json({ branding: EMPTY_BRANDING });
    }

    // Look up user by email
    const usersSnap = await adminDb
      .collection("users")
      .where("email", "==", email)
      .limit(1)
      .get();

    if (usersSnap.empty) {
      // Consistent: still look up a dummy tenant to normalise timing
      await adminDb.collection("tenants").doc("__nonexistent__").get();
      await enforceMinDelay(start);
      return NextResponse.json({ branding: EMPTY_BRANDING });
    }

    const userData = usersSnap.docs[0].data();
    const tenantId = typeof userData.tenantId === "string" ? userData.tenantId : null;

    if (!tenantId) {
      // SUPERADMIN or user without tenant → no company branding
      await adminDb.collection("tenants").doc("__nonexistent__").get();
      await enforceMinDelay(start);
      return NextResponse.json({ branding: EMPTY_BRANDING });
    }

    // Fetch tenant branding
    const tenantDoc = await adminDb.collection("tenants").doc(tenantId).get();

    if (!tenantDoc.exists) {
      await enforceMinDelay(start);
      return NextResponse.json({ branding: EMPTY_BRANDING });
    }

    const tenantData = tenantDoc.data()!;

    await enforceMinDelay(start);
    return NextResponse.json({
      branding: {
        name: typeof tenantData.name === "string" ? tenantData.name : null,
        logo: typeof tenantData.logo === "string" ? tenantData.logo : null,
      },
    });
  } catch (error) {
    console.error("Branding lookup error:", error);
    await enforceMinDelay(start);
    return NextResponse.json({ branding: EMPTY_BRANDING });
  }
}
