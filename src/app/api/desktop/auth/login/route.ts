import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { writeAuditLog } from "@/lib/audit";
import {
  compareFingerprint,
  normalizeFingerprintComponents,
} from "@/lib/desktop-fingerprint";
import {
  checkDesktopLockout,
  clearDesktopAuthFailures,
  getRequestIp,
  issueDesktopSession,
  revokeDesktopSessionsForUser,
  registerDesktopAuthFailure,
  verifyDesktopChallengeSignature,
} from "@/lib/desktop-security";
import { resolveDesktopFeatureAccess } from "@/lib/desktop-access";

const hashSha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

const readTrimmed = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

const readTrimmedFrom = (
  payload: Record<string, unknown>,
  ...keys: string[]
) => {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) {
        return trimmed;
      }
    }
  }

  return "";
};

type MachineLookupResult =
  | { ok: true; machineDoc: FirebaseFirestore.QueryDocumentSnapshot; data: Record<string, unknown> }
  | { ok: false; status: number; error: string };

async function findAndValidateMachine(
  machineCode: string,
  licenseKey: string,
  fingerprintHash: string,
  fingerprintComponentsInput: unknown,
  desktopVersion: string | null
): Promise<MachineLookupResult> {
  const machineSnapshot = await adminDb
    .collection("grossingMachines")
    .where("machineCode", "==", machineCode)
    .limit(1)
    .get();

  if (machineSnapshot.empty) {
    return { ok: false, status: 404, error: "Invalid machine code or license" };
  }

  const machineDoc = machineSnapshot.docs[0];
  const data = (machineDoc.data() || {}) as Record<string, unknown>;

  const storedLicenseHash = typeof data.licenseKeyHash === "string" ? data.licenseKeyHash : "";
  if (!storedLicenseHash || storedLicenseHash !== hashSha256(licenseKey)) {
    return { ok: false, status: 401, error: "Invalid machine code or license" };
  }

  const activationStatus = String(data.activationStatus || "PENDING");
  if (activationStatus === "DEACTIVATED") {
    return {
      ok: false,
      status: 403,
      error: "Machine is deactivated. Contact your administrator.",
    };
  }

  const existingFingerprintHash =
    typeof data.fingerprintHash === "string" ? data.fingerprintHash : "";
  const storedComponents = normalizeFingerprintComponents(data.fingerprintComponents);
  const incomingComponents = normalizeFingerprintComponents(fingerprintComponentsInput);

  if (!existingFingerprintHash) {
    return {
      ok: false,
      status: 409,
      error: "Machine is not activated yet. Complete activation first.",
    };
  }

  const fingerprintMatch = compareFingerprint(
    existingFingerprintHash,
    fingerprintHash,
    storedComponents,
    incomingComponents
  );

  if (!fingerprintMatch.accepted) {
    await writeAuditLog({
      action: "machine.desktop.loginDenied",
      actor: {
        id: machineDoc.id,
        email: null,
        name: "Desktop Login",
        role: "USER",
      },
      tenantId: typeof data.tenantId === "string" ? data.tenantId : null,
      target: {
        type: "machine",
        id: machineDoc.id,
        label: (data.machineName as string) || machineCode,
      },
      metadata: {
        reason: "fingerprint_mismatch",
        matchedComponents: fingerprintMatch.matchedComponents,
        comparedComponents: fingerprintMatch.comparedComponents,
        desktopVersion,
      },
    });

    return {
      ok: false,
      status: 409,
      error: "License is already bound to another device",
    };
  }

  return { ok: true, machineDoc, data };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const payload =
      body && typeof body === "object"
        ? (body as Record<string, unknown>)
        : {};

    const machineCode = readTrimmedFrom(payload, "machineCode", "MachineCode");
    const licenseKey = readTrimmedFrom(payload, "licenseKey", "LicenseKey");
    const fingerprintHash = readTrimmedFrom(
      payload,
      "fingerprintHash",
      "FingerprintHash"
    );
    const fingerprintComponents =
      payload.fingerprintComponents ?? payload.FingerprintComponents;
    const idToken = readTrimmedFrom(payload, "idToken", "IdToken");
    const challengeId = readTrimmedFrom(payload, "challengeId", "ChallengeId");
    const challengeSignature = readTrimmedFrom(
      payload,
      "challengeSignature",
      "ChallengeSignature"
    );
    const desktopVersion =
      readTrimmedFrom(payload, "desktopVersion", "DesktopVersion") || null;
    const ipAddress = getRequestIp(request);

    if (!machineCode || !licenseKey || !fingerprintHash || !idToken || !challengeId || !challengeSignature) {
      return NextResponse.json(
        {
          error:
            "machineCode, licenseKey, fingerprintHash, idToken, challengeId, and challengeSignature are required",
        },
        { status: 400 }
      );
    }

    const lockout = await checkDesktopLockout({
      scope: "login",
      machineCode,
      ipAddress,
    });
    if (lockout.locked) {
      return NextResponse.json(
        {
          error: `Too many failed attempts. Retry after ${lockout.retryAfterSeconds} seconds.`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(lockout.retryAfterSeconds),
          },
        }
      );
    }

    const machineValidation = await findAndValidateMachine(
      machineCode,
      licenseKey,
      fingerprintHash,
      fingerprintComponents,
      desktopVersion
    );

    if (!machineValidation.ok) {
      await registerDesktopAuthFailure({
        scope: "login",
        machineCode,
        ipAddress,
        reason: machineValidation.error,
      });
      return NextResponse.json({ error: machineValidation.error }, { status: machineValidation.status });
    }

    const { machineDoc, data: machineData } = machineValidation;
    const devicePublicKeyPem = readTrimmed(machineData.devicePublicKeyPem);
    if (!devicePublicKeyPem) {
      await registerDesktopAuthFailure({
        scope: "login",
        machineCode,
        ipAddress,
        reason: "missing_device_public_key",
      });
      return NextResponse.json(
        {
          error: "Device attestation key is missing. Re-run activation on this machine.",
        },
        { status: 409 }
      );
    }

    const challengeCheck = await verifyDesktopChallengeSignature({
      challengeId,
      machineCode,
      fingerprintHash,
      signatureBase64: challengeSignature,
      devicePublicKeyPem,
    });

    if (!challengeCheck.ok) {
      await registerDesktopAuthFailure({
        scope: "login",
        machineCode,
        ipAddress,
        reason: challengeCheck.error,
      });
      return NextResponse.json({ error: challengeCheck.error }, { status: 401 });
    }

    const decodedToken = await adminAuth.verifyIdToken(idToken);
    const uid = decodedToken.uid;

    const userDoc = await adminDb.collection("users").doc(uid).get();
    if (!userDoc.exists) {
      await registerDesktopAuthFailure({
        scope: "login",
        machineCode,
        ipAddress,
        reason: "user_profile_not_found",
      });
      return NextResponse.json({ error: "User profile not found" }, { status: 404 });
    }

    const userData = (userDoc.data() || {}) as Record<string, unknown>;
    const userMachineId = typeof userData.machineId === "string" ? userData.machineId : null;
    const userTenantId = typeof userData.tenantId === "string" ? userData.tenantId : null;
    const machineTenantId = typeof machineData.tenantId === "string" ? machineData.tenantId : null;
    const isActive = userData.active !== false;
    const role =
      typeof userData.role === "string" && ["SUPERADMIN", "ADMIN", "USER"].includes(userData.role)
        ? (userData.role as "SUPERADMIN" | "ADMIN" | "USER")
        : "USER";

    if (!isActive) {
      await registerDesktopAuthFailure({
        scope: "login",
        machineCode,
        ipAddress,
        reason: "user_disabled",
      });
      return NextResponse.json({ error: "User is disabled" }, { status: 403 });
    }

    if (userMachineId !== machineDoc.id) {
      await registerDesktopAuthFailure({
        scope: "login",
        machineCode,
        ipAddress,
        reason: "user_machine_mismatch",
      });
      return NextResponse.json(
        { error: "User is not assigned to this machine" },
        { status: 403 }
      );
    }

    if (machineTenantId && userTenantId && machineTenantId !== userTenantId) {
      await registerDesktopAuthFailure({
        scope: "login",
        machineCode,
        ipAddress,
        reason: "tenant_mismatch",
      });
      return NextResponse.json(
        { error: "User tenant does not match machine tenant" },
        { status: 403 }
      );
    }

    const tenantDoc = machineTenantId
      ? await adminDb.collection("tenants").doc(machineTenantId).get()
      : null;
    const tenantData = tenantDoc?.exists ? (tenantDoc.data() as Record<string, unknown>) : null;

    const desktopAccess = resolveDesktopFeatureAccess({
      role,
      userPermissions: userData.permissions,
      tenantAccessPolicy: tenantData?.accessPolicy,
      machineDesktopAccess: machineData.desktopAccess,
    });

    const now = new Date().toISOString();
    await machineDoc.ref.set(
      {
        activationStatus: "ACTIVE",
        lastSeenAt: now,
        updatedAt: now,
      },
      { merge: true }
    );

    await revokeDesktopSessionsForUser({
      uid,
      reason: "new_desktop_login",
    });

    const desktopSession = await issueDesktopSession({
      machineId: machineDoc.id,
      machineCode,
      uid,
      fingerprintHash,
      ipAddress,
      desktopVersion,
    });

    await adminDb.collection("users").doc(uid).set(
      {
        activeSessionToken: null,
        sessionRevokedAt: null,
        lastDesktopLoginAt: now,
      },
      { merge: true }
    );

    await clearDesktopAuthFailures({
      scope: "login",
      machineCode,
      ipAddress,
    });

    await writeAuditLog({
      action: "machine.desktop.login",
      actor: {
        id: uid,
        email: typeof userData.email === "string" ? userData.email : decodedToken.email || null,
        name: typeof userData.name === "string" ? userData.name : null,
        role: "USER",
      },
      tenantId: machineTenantId,
      target: {
        type: "machine",
        id: machineDoc.id,
        label: (machineData.machineName as string) || machineCode,
      },
      metadata: {
        desktopVersion,
      },
    });

    return NextResponse.json({
      message: "Desktop login authorized",
      desktopSession,
      profile: {
        uid,
        email: typeof userData.email === "string" ? userData.email : decodedToken.email || null,
        name: typeof userData.name === "string" ? userData.name : null,
        role,
        tenantId: userTenantId,
        machineId: userMachineId,
        desktopAccess,
      },
    });
  } catch (error) {
    console.error("Desktop auth login error:", error);
    return NextResponse.json({ error: "Failed to authorize desktop login" }, { status: 500 });
  }
}
