import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import {
  GROSSING_ENDPOINT_OPTIONS,
  normalizeAllowedEndpoints,
} from "@/lib/grossing-machine";
import { normalizeMachineDesktopAccess } from "@/lib/desktop-access";

const normalizeLimit = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
};

const canAccessMachine = (
  role: "SUPERADMIN" | "ADMIN" | "USER",
  profileTenantId: string | null,
  machineTenantId: string | null
) => {
  if (role === "SUPERADMIN") return true;
  if (role !== "ADMIN") return false;
  return !!profileTenantId && !!machineTenantId && profileTenantId === machineTenantId;
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ machineId: string }> }
) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile || (profile.role !== "SUPERADMIN" && profile.role !== "ADMIN")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { machineId } = await params;
    if (!machineId) {
      return NextResponse.json({ error: "Missing machine id" }, { status: 400 });
    }

    const machineRef = adminDb.collection("grossingMachines").doc(machineId);
    const machineDoc = await machineRef.get();
    if (!machineDoc.exists) {
      return NextResponse.json({ error: "Machine not found" }, { status: 404 });
    }

    const data = machineDoc.data() || {};
    const machineTenantId = typeof data.tenantId === "string" ? data.tenantId : null;

    if (!canAccessMachine(profile.role, profile.tenantId, machineTenantId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const usersSnapshot = await adminDb
      .collection("users")
      .where("machineId", "==", machineId)
      .where("accountType", "==", "GROSSING")
      .get();

    const users = usersSnapshot.docs.map((doc) => {
      const userData = doc.data() || {};
      return {
        id: doc.id,
        name: userData.name || null,
        email: userData.email || null,
        active: userData.active !== false,
        createdAt: userData.createdAt || null,
        updatedAt: userData.updatedAt || null,
      };
    });

    return NextResponse.json({
      machine: {
        id: machineDoc.id,
        ...data,
        desktopAccess: normalizeMachineDesktopAccess(data.desktopAccess),
        openAiApiKey: undefined,
        porcupineAccessKey: undefined,
        users,
      },
      endpointOptions: GROSSING_ENDPOINT_OPTIONS,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Fetch machine detail error:", error);
    return NextResponse.json(
      { error: "Failed to fetch machine" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ machineId: string }> }
) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { machineId } = await params;
    if (!machineId) {
      return NextResponse.json({ error: "Missing machine id" }, { status: 400 });
    }

    const machineRef = adminDb.collection("grossingMachines").doc(machineId);
    const machineDoc = await machineRef.get();
    if (!machineDoc.exists) {
      return NextResponse.json({ error: "Machine not found" }, { status: 404 });
    }

    const body = await request.json();
    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (typeof body.machineName === "string") {
      const machineName = body.machineName.trim();
      if (!machineName) {
        return NextResponse.json(
          { error: "Machine name cannot be empty" },
          { status: 400 }
        );
      }
      updates.machineName = machineName;
    }

    if (body.allowedEndpoints !== undefined) {
      updates.allowedEndpoints = normalizeAllowedEndpoints(body.allowedEndpoints);
    }

    if (body.desktopAccess !== undefined) {
      updates.desktopAccess = normalizeMachineDesktopAccess(body.desktopAccess);
    }

    if (body.monthlyTokenLimit !== undefined) {
      updates.monthlyTokenLimit = normalizeLimit(body.monthlyTokenLimit);
    }

    if (body.openAiEnabled !== undefined) {
      updates.openAiEnabled = Boolean(body.openAiEnabled);
    }

    if (body.openAiApiKey !== undefined) {
      const openAiApiKey =
        typeof body.openAiApiKey === "string" ? body.openAiApiKey.trim() : "";
      updates.openAiApiKey = openAiApiKey || null;
      updates.openAiApiKeyMasked = openAiApiKey
        ? `${openAiApiKey.slice(0, 6)}...${openAiApiKey.slice(-4)}`
        : null;
    }

    if (body.porcupineAccessKey !== undefined) {
      const porcupineAccessKey =
        typeof body.porcupineAccessKey === "string"
          ? body.porcupineAccessKey.trim()
          : "";
      updates.porcupineAccessKey = porcupineAccessKey || null;
      updates.porcupineAccessKeyMasked = porcupineAccessKey
        ? `${porcupineAccessKey.slice(0, 6)}...${porcupineAccessKey.slice(-4)}`
        : null;
    }

    if (body.porcupineWakeKeywordPath !== undefined) {
      const value =
        typeof body.porcupineWakeKeywordPath === "string"
          ? body.porcupineWakeKeywordPath.trim()
          : "";
      updates.porcupineWakeKeywordPath = value || null;
    }

    if (body.porcupineCommandKeywordStartRecordingPath !== undefined) {
      const value =
        typeof body.porcupineCommandKeywordStartRecordingPath === "string"
          ? body.porcupineCommandKeywordStartRecordingPath.trim()
          : "";
      updates.porcupineCommandKeywordStartRecordingPath = value || null;
    }

    if (body.porcupineCommandKeywordStopRecordingPath !== undefined) {
      const value =
        typeof body.porcupineCommandKeywordStopRecordingPath === "string"
          ? body.porcupineCommandKeywordStopRecordingPath.trim()
          : "";
      updates.porcupineCommandKeywordStopRecordingPath = value || null;
    }

    if (body.porcupineCommandKeywordSaveDraftPath !== undefined) {
      const value =
        typeof body.porcupineCommandKeywordSaveDraftPath === "string"
          ? body.porcupineCommandKeywordSaveDraftPath.trim()
          : "";
      updates.porcupineCommandKeywordSaveDraftPath = value || null;
    }

    if (body.porcupineCommandKeywordFinishPath !== undefined) {
      const value =
        typeof body.porcupineCommandKeywordFinishPath === "string"
          ? body.porcupineCommandKeywordFinishPath.trim()
          : "";
      updates.porcupineCommandKeywordFinishPath = value || null;
    }

    if (body.openAiAssistantName !== undefined) {
      const assistantName =
        typeof body.openAiAssistantName === "string"
          ? body.openAiAssistantName.trim()
          : "";
      if (!assistantName) {
        return NextResponse.json(
          { error: "Assistant name cannot be empty" },
          { status: 400 }
        );
      }
      if (assistantName.length > 80) {
        return NextResponse.json(
          { error: "Assistant name must be 80 characters or less" },
          { status: 400 }
        );
      }
      updates.openAiAssistantName = assistantName;
    }

    if (body.openAiSystemContext !== undefined) {
      const systemContext =
        typeof body.openAiSystemContext === "string"
          ? body.openAiSystemContext.trim()
          : "";
      if (systemContext.length > 6000) {
        return NextResponse.json(
          { error: "Instruction/context must be 6000 characters or less" },
          { status: 400 }
        );
      }
      updates.openAiSystemContext = systemContext || null;
    }

    await machineRef.set(updates, { merge: true });

    await writeAuditLog({
      action: "machine.update",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: (machineDoc.data() || {}).tenantId || null,
      target: {
        type: "machine",
        id: machineId,
        label: (updates.machineName as string) || (machineDoc.data() || {}).machineName || machineId,
      },
      metadata: {
        updatedFields: Object.keys(updates).filter((field) => field !== "updatedAt"),
      },
    });

    return NextResponse.json({ message: "Machine updated" });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Update machine error:", error);
    return NextResponse.json({ error: "Failed to update machine" }, { status: 500 });
  }
}
