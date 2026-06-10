import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { writeAuditLog } from "@/lib/audit";
import {
  compareFingerprint,
  normalizeFingerprintComponents,
} from "@/lib/desktop-fingerprint";
import { verifyDesktopSession } from "@/lib/desktop-security";
import { normalizeMachineDesktopAccess } from "@/lib/desktop-access";

const hashSha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

const readTrimmed = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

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
    const incomingComponents = normalizeFingerprintComponents(body.fingerprintComponents);
    const desktopSessionToken = readTrimmed(body.desktopSessionToken);
    const desktopVersion = readTrimmed(body.desktopVersion) || null;

    if (!machineCode || !licenseKey || !fingerprintHash) {
      return NextResponse.json(
        { error: "machineCode, licenseKey, and fingerprintHash are required" },
        { status: 400 }
      );
    }

    const machineSnapshot = await adminDb
      .collection("grossingMachines")
      .where("machineCode", "==", machineCode)
      .limit(1)
      .get();

    if (machineSnapshot.empty) {
      return NextResponse.json({ error: "Invalid machine code or license" }, { status: 404 });
    }

    const machineDoc = machineSnapshot.docs[0];
    const machineRef = machineDoc.ref;
    const data = (machineDoc.data() || {}) as Record<string, unknown>;

    const storedLicenseHash = typeof data.licenseKeyHash === "string" ? data.licenseKeyHash : "";
    if (!storedLicenseHash || storedLicenseHash !== hashSha256(licenseKey)) {
      return NextResponse.json({ error: "Invalid machine code or license" }, { status: 401 });
    }

    const activationStatus = String(data.activationStatus || "PENDING");
    if (activationStatus === "DEACTIVATED") {
      return NextResponse.json(
        { error: "Machine is deactivated. Contact your administrator." },
        { status: 403 }
      );
    }

    const existingFingerprintHash =
      typeof data.fingerprintHash === "string" ? data.fingerprintHash : "";
    const storedComponents = normalizeFingerprintComponents(data.fingerprintComponents);

    if (!existingFingerprintHash) {
      return NextResponse.json(
        { error: "Machine is not activated yet. Complete activation first." },
        { status: 409 }
      );
    }

    const fingerprintMatch = compareFingerprint(
      existingFingerprintHash,
      fingerprintHash,
      storedComponents,
      incomingComponents
    );

    if (!fingerprintMatch.accepted) {
      await writeAuditLog({
        action: "machine.desktop.validationDenied",
        actor: {
          id: machineDoc.id,
          email: null,
          name: "Desktop Validation",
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

      return NextResponse.json(
        { error: "License is already bound to another device" },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();
    const updates = {
      activationStatus: "ACTIVE",
      lastSeenAt: now,
      updatedAt: now,
    };

    if (desktopSessionToken) {
      const sessionResult = await verifyDesktopSession({
        token: desktopSessionToken,
        machineId: machineDoc.id,
        machineCode,
        fingerprintHash,
        desktopVersion,
      });

      if (!sessionResult.ok) {
        return NextResponse.json({ error: sessionResult.error }, { status: 401 });
      }
    }

    await machineRef.set(updates, { merge: true });

    return NextResponse.json({
      message: "Machine validation successful",
      ...machineResponsePayload(machineDoc.id, { ...data, ...updates }),
    });
  } catch (error) {
    console.error("Desktop activation validate error:", error);
    return NextResponse.json({ error: "Failed to validate machine" }, { status: 500 });
  }
}
