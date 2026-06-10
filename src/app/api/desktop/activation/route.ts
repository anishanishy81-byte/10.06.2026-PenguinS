import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { writeAuditLog } from "@/lib/audit";
import {
  compareFingerprint,
  hasAnyFingerprintComponents,
  normalizeFingerprintComponents,
} from "@/lib/desktop-fingerprint";
import {
  checkDesktopLockout,
  clearDesktopAuthFailures,
  getRequestIp,
  registerDesktopAuthFailure,
} from "@/lib/desktop-security";
import { normalizeMachineDesktopAccess } from "@/lib/desktop-access";

const hashSha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

const readTrimmed = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

const readFingerprintSummary = (value: unknown) => {
  const summary = readTrimmed(value);
  return summary ? summary.slice(0, 256) : null;
};

const machineResponsePayload = (machineId: string, data: Record<string, unknown>) => ({
  machine: {
    id: machineId,
    machineCode: data.machineCode || null,
    machineName: data.machineName || null,
    tenantId: data.tenantId || null,
    tenantName: data.tenantName || null,
    activationStatus: data.activationStatus || "PENDING",
    lastSeenAt: data.lastSeenAt || null,
  },
  permissions: {
    allowedEndpoints: Array.isArray(data.allowedEndpoints) ? data.allowedEndpoints : [],
    desktopAccess: normalizeMachineDesktopAccess(data.desktopAccess),
    monthlyTokenLimit:
      typeof data.monthlyTokenLimit === "number" ? data.monthlyTokenLimit : null,
  },
  openAi: {
    enabled: Boolean(data.openAiEnabled),
  },
  porcupine: {
    enabled: Boolean(data.porcupineAccessKey),
    wakeKeywordPath:
      typeof data.porcupineWakeKeywordPath === "string"
        ? data.porcupineWakeKeywordPath
        : null,
    commandKeywordPaths: {
      startRecording:
        typeof data.porcupineCommandKeywordStartRecordingPath === "string"
          ? data.porcupineCommandKeywordStartRecordingPath
          : null,
      stopRecording:
        typeof data.porcupineCommandKeywordStopRecordingPath === "string"
          ? data.porcupineCommandKeywordStopRecordingPath
          : null,
      saveDraft:
        typeof data.porcupineCommandKeywordSaveDraftPath === "string"
          ? data.porcupineCommandKeywordSaveDraftPath
          : null,
      finish:
        typeof data.porcupineCommandKeywordFinishPath === "string"
          ? data.porcupineCommandKeywordFinishPath
          : null,
    },
  },
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const machineCode = readTrimmed(body.machineCode);
    const licenseKey = readTrimmed(body.licenseKey);
    const fingerprintHash = readTrimmed(body.fingerprintHash);
    const fingerprintSummary = readFingerprintSummary(body.fingerprintSummary);
    const incomingComponents = normalizeFingerprintComponents(body.fingerprintComponents);
    const deviceName = readTrimmed(body.deviceName) || null;
    const desktopVersion = readTrimmed(body.desktopVersion) || null;
    const devicePublicKeyPem = readTrimmed(body.devicePublicKeyPem) || null;
    const ipAddress = getRequestIp(request);

    if (!machineCode || !licenseKey || !fingerprintHash) {
      return NextResponse.json(
        { error: "machineCode, licenseKey, and fingerprintHash are required" },
        { status: 400 }
      );
    }

    const lockout = await checkDesktopLockout({
      scope: "activation",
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

    const machineSnapshot = await adminDb
      .collection("grossingMachines")
      .where("machineCode", "==", machineCode)
      .limit(1)
      .get();

    if (machineSnapshot.empty) {
      await registerDesktopAuthFailure({
        scope: "activation",
        machineCode,
        ipAddress,
        reason: "machine_not_found",
      });
      return NextResponse.json({ error: "Invalid machine code or license" }, { status: 404 });
    }

    const machineDoc = machineSnapshot.docs[0];
    const machineRef = machineDoc.ref;
    const data = (machineDoc.data() || {}) as Record<string, unknown>;

    const storedLicenseHash = typeof data.licenseKeyHash === "string" ? data.licenseKeyHash : "";
    if (!storedLicenseHash || storedLicenseHash !== hashSha256(licenseKey)) {
      await registerDesktopAuthFailure({
        scope: "activation",
        machineCode,
        ipAddress,
        reason: "invalid_license",
      });
      return NextResponse.json({ error: "Invalid machine code or license" }, { status: 401 });
    }

    const activationStatus = String(data.activationStatus || "PENDING");
    if (activationStatus === "DEACTIVATED") {
      await registerDesktopAuthFailure({
        scope: "activation",
        machineCode,
        ipAddress,
        reason: "machine_deactivated",
      });
      return NextResponse.json(
        { error: "Machine is deactivated. Contact your administrator." },
        { status: 403 }
      );
    }

    const existingFingerprintHash =
      typeof data.fingerprintHash === "string" ? data.fingerprintHash : "";
    const storedComponents = normalizeFingerprintComponents(data.fingerprintComponents);
    const fingerprintMatch = compareFingerprint(
      existingFingerprintHash,
      fingerprintHash,
      storedComponents,
      incomingComponents
    );

    if (existingFingerprintHash && !fingerprintMatch.accepted) {
      await registerDesktopAuthFailure({
        scope: "activation",
        machineCode,
        ipAddress,
        reason: "fingerprint_mismatch",
      });
      await writeAuditLog({
        action: "machine.desktop.activationDenied",
        actor: {
          id: machineDoc.id,
          email: null,
          name: "Desktop Activation",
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
          existingFingerprintSummary:
            typeof data.fingerprintSummary === "string" ? data.fingerprintSummary : null,
          incomingFingerprintSummary: fingerprintSummary,
          desktopVersion,
        },
      });

      return NextResponse.json(
        { error: "License is already bound to another device" },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();
    const updates: Record<string, unknown> = {
      activationStatus: "ACTIVE",
      lastSeenAt: now,
      updatedAt: now,
      activatedDevice: deviceName || data.activatedDevice || null,
    };

    if (!existingFingerprintHash) {
      updates.fingerprintHash = fingerprintHash;
      updates.fingerprintComponents = incomingComponents;
      updates.fingerprintSummary =
        fingerprintSummary ||
        (fingerprintHash.length > 12 ? `${fingerprintHash.slice(0, 12)}...` : fingerprintHash);
      updates.activatedAt = now;
      updates.activatedBy = {
        type: "LICENSE",
        source: "desktop",
      };
      if (devicePublicKeyPem) {
        updates.devicePublicKeyPem = devicePublicKeyPem;
      }
    } else if (hasAnyFingerprintComponents(incomingComponents) && !hasAnyFingerprintComponents(storedComponents)) {
      // Backfill stronger fingerprint components for older machine records.
      updates.fingerprintComponents = incomingComponents;
      if (devicePublicKeyPem && typeof data.devicePublicKeyPem !== "string") {
        updates.devicePublicKeyPem = devicePublicKeyPem;
      }
    }

    const existingDevicePublicKeyPem =
      typeof data.devicePublicKeyPem === "string" ? data.devicePublicKeyPem.trim() : "";
    if (devicePublicKeyPem && devicePublicKeyPem !== existingDevicePublicKeyPem) {
      // Permit safe key rotation for the same validated machine fingerprint.
      updates.devicePublicKeyPem = devicePublicKeyPem;
    }

    await machineRef.set(updates, { merge: true });
    await clearDesktopAuthFailures({
      scope: "activation",
      machineCode,
      ipAddress,
    });

    const nextData = {
      ...data,
      ...updates,
    };

    await writeAuditLog({
      action: "machine.desktop.activate",
      actor: {
        id: machineDoc.id,
        email: null,
        name: "Desktop Activation",
        role: "USER",
      },
      tenantId: typeof nextData.tenantId === "string" ? nextData.tenantId : null,
      target: {
        type: "machine",
        id: machineDoc.id,
        label: (nextData.machineName as string) || machineCode,
      },
      metadata: {
        boundFingerprint: !existingFingerprintHash,
        fingerprintSummary: nextData.fingerprintSummary || null,
        desktopVersion,
      },
    });

    return NextResponse.json({
      message: existingFingerprintHash ? "Activation validated" : "Machine activated",
      ...machineResponsePayload(machineDoc.id, nextData),
    });
  } catch (error) {
    console.error("Desktop activation error:", error);
    return NextResponse.json({ error: "Failed to activate machine" }, { status: 500 });
  }
}
