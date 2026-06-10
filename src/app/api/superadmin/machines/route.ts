import { createHash, randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import {
  currentUsageMonth,
  GROSSING_ENDPOINT_OPTIONS,
  isoNow,
  normalizeAllowedEndpoints,
} from "@/lib/grossing-machine";
import { normalizeMachineDesktopAccess } from "@/lib/desktop-access";

const isIndexError = (error: unknown) => {
  const details = String((error as { details?: string })?.details || "").toLowerCase();
  const message = String((error as { message?: string })?.message || "").toLowerCase();
  const code = (error as { code?: number })?.code;
  return code === 9 || details.includes("requires an index") || message.includes("requires an index");
};

const slugForName = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 18) || "COMPANY";

const makeMachineCode = () =>
  `PSM-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;

const makeLicenseKey = () => randomUUID();

const hashLicense = (licenseKey: string) =>
  createHash("sha256").update(licenseKey).digest("hex");

const normalizeLimit = (value: unknown) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return Math.floor(parsed);
};

const normalizeCompanyId = (input: string | null) => {
  if (!input) return null;
  const value = input.trim();
  return value || null;
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile || (profile.role !== "SUPERADMIN" && profile.role !== "ADMIN")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const requestedTenantId = normalizeCompanyId(url.searchParams.get("tenantId"));
    const tenantId = profile.role === "SUPERADMIN" ? requestedTenantId : profile.tenantId;

    let query: FirebaseFirestore.Query = adminDb.collection("grossingMachines");
    if (tenantId) {
      query = query.where("tenantId", "==", tenantId);
    }
    query = query.orderBy("createdAt", "desc").limit(400);

    let snapshot: FirebaseFirestore.QuerySnapshot;
    try {
      snapshot = await query.get();
    } catch (error) {
      if (!isIndexError(error)) throw error;
      let fallbackQuery: FirebaseFirestore.Query = adminDb.collection("grossingMachines");
      if (tenantId) {
        fallbackQuery = fallbackQuery.where("tenantId", "==", tenantId);
      }
      const fallback = await fallbackQuery.limit(500).get();
      const sortedDocs = [...fallback.docs].sort((a, b) => {
        const aCreatedAt = String(a.get("createdAt") || "");
        const bCreatedAt = String(b.get("createdAt") || "");
        return bCreatedAt.localeCompare(aCreatedAt);
      });
      snapshot = { ...fallback, docs: sortedDocs.slice(0, 400) } as FirebaseFirestore.QuerySnapshot;
    }

    const machines = snapshot.docs.map((doc) => {
      const data = doc.data() || {};
      const usage = (data.usage || {}) as Record<string, unknown>;
      const month = currentUsageMonth();
      const monthly =
        usage.month && typeof usage.month === "object"
          ? ((usage.month as Record<string, unknown>)[month] as Record<string, unknown>) || {}
          : {};

      return {
        id: doc.id,
        machineName: data.machineName || null,
        machineCode: data.machineCode || null,
        tenantId: data.tenantId || null,
        tenantName: data.tenantName || null,
        activationStatus: data.activationStatus || "PENDING",
        lastSeenAt: data.lastSeenAt || null,
        createdAt: data.createdAt || null,
        createdBy: data.createdBy || null,
        usersCount: typeof data.usersCount === "number" ? data.usersCount : 0,
        allowedEndpoints: Array.isArray(data.allowedEndpoints) ? data.allowedEndpoints : [],
        desktopAccess: normalizeMachineDesktopAccess(data.desktopAccess),
        monthlyUsage: {
          tokens: Number(monthly?.tokens || 0),
          openAiCalls: Number(monthly?.openAiCalls || 0),
          audioMinutes: Number(monthly?.audioMinutes || 0),
          transcriptions: Number(monthly?.transcriptions || 0),
        },
        monthlyTokenLimit:
          typeof data.monthlyTokenLimit === "number" ? data.monthlyTokenLimit : null,
      };
    });

    return NextResponse.json({
      machines,
      endpointOptions: GROSSING_ENDPOINT_OPTIONS,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Fetch machines error:", error);
    return NextResponse.json({ error: "Failed to fetch machines" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const tenantId = normalizeCompanyId(
      typeof body.tenantId === "string" ? body.tenantId : null
    );
    const requestedName =
      typeof body.machineName === "string" ? body.machineName.trim() : "";
    const allowedEndpoints = normalizeAllowedEndpoints(body.allowedEndpoints);
    const desktopAccess = normalizeMachineDesktopAccess(body.desktopAccess);
    const monthlyTokenLimit = normalizeLimit(body.monthlyTokenLimit);
    const openAiEnabled = Boolean(body.openAiEnabled);
    const openAiApiKey =
      typeof body.openAiApiKey === "string" ? body.openAiApiKey.trim() : "";
    const porcupineAccessKey =
      typeof body.porcupineAccessKey === "string"
        ? body.porcupineAccessKey.trim()
        : "";
    const porcupineWakeKeywordPath =
      typeof body.porcupineWakeKeywordPath === "string"
        ? body.porcupineWakeKeywordPath.trim()
        : "";
    const porcupineCommandKeywordStartRecordingPath =
      typeof body.porcupineCommandKeywordStartRecordingPath === "string"
        ? body.porcupineCommandKeywordStartRecordingPath.trim()
        : "";
    const porcupineCommandKeywordStopRecordingPath =
      typeof body.porcupineCommandKeywordStopRecordingPath === "string"
        ? body.porcupineCommandKeywordStopRecordingPath.trim()
        : "";
    const porcupineCommandKeywordSaveDraftPath =
      typeof body.porcupineCommandKeywordSaveDraftPath === "string"
        ? body.porcupineCommandKeywordSaveDraftPath.trim()
        : "";
    const porcupineCommandKeywordFinishPath =
      typeof body.porcupineCommandKeywordFinishPath === "string"
        ? body.porcupineCommandKeywordFinishPath.trim()
        : "";

    if (!tenantId) {
      return NextResponse.json({ error: "Company is required" }, { status: 400 });
    }

    const tenantDoc = await adminDb.collection("tenants").doc(tenantId).get();
    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const tenantName =
      typeof tenantData.name === "string" ? tenantData.name : "Company";

    const now = isoNow();
    const monthKey = currentUsageMonth().replace("-", "");

    const existingForTenant = await adminDb
      .collection("grossingMachines")
      .where("tenantId", "==", tenantId)
      .get();

    const existingForMonth = existingForTenant.docs.filter((doc) => {
      const value = String(doc.get("nameMonthKey") || "");
      return value === monthKey;
    }).length;

    const generatedName = `PS-${slugForName(tenantName)}-${monthKey}-${String(
      existingForMonth + 1
    ).padStart(3, "0")}`;

    const machineName = requestedName || generatedName;
    const machineCode = makeMachineCode();
    const licenseKey = makeLicenseKey();
    const licenseKeyHash = hashLicense(licenseKey);

    const machineRef = adminDb.collection("grossingMachines").doc();

    await machineRef.set({
      id: machineRef.id,
      tenantId,
      tenantName,
      machineName,
      machineCode,
      nameMonthKey: monthKey,
      activationStatus: "PENDING",
      licenseKeyHash,
      licenseKeyLast4: licenseKey.slice(-4),
      fingerprintHash: null,
      fingerprintSummary: null,
      activatedAt: null,
      activatedBy: null,
      activatedDevice: null,
      deactivatedAt: null,
      deactivatedBy: null,
      lastSeenAt: null,
      usersCount: 0,
      allowedEndpoints,
      desktopAccess,
      monthlyTokenLimit,
      openAiEnabled,
      openAiApiKey: openAiApiKey || null,
      openAiApiKeyMasked: openAiApiKey
        ? `${openAiApiKey.slice(0, 6)}...${openAiApiKey.slice(-4)}`
        : null,
      porcupineAccessKey: porcupineAccessKey || null,
      porcupineAccessKeyMasked: porcupineAccessKey
        ? `${porcupineAccessKey.slice(0, 6)}...${porcupineAccessKey.slice(-4)}`
        : null,
      porcupineWakeKeywordPath: porcupineWakeKeywordPath || null,
      porcupineCommandKeywordStartRecordingPath:
        porcupineCommandKeywordStartRecordingPath || null,
      porcupineCommandKeywordStopRecordingPath:
        porcupineCommandKeywordStopRecordingPath || null,
      porcupineCommandKeywordSaveDraftPath:
        porcupineCommandKeywordSaveDraftPath || null,
      porcupineCommandKeywordFinishPath:
        porcupineCommandKeywordFinishPath || null,
      openAiAssistantName: "Penguin",
      openAiSystemContext: null,
      usage: {
        month: {
          [currentUsageMonth()]: {
            tokens: 0,
            openAiCalls: 0,
            audioMinutes: 0,
            transcriptions: 0,
          },
        },
      },
      createdBy: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
      },
      createdAt: now,
      updatedAt: now,
    });

    await writeAuditLog({
      action: "machine.create",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId,
      target: {
        type: "machine",
        id: machineRef.id,
        label: machineName,
      },
      metadata: {
        machineCode,
        allowedEndpoints,
        desktopAccess,
        monthlyTokenLimit,
        openAiEnabled,
        porcupineConfigured: Boolean(porcupineAccessKey),
      },
    });

    return NextResponse.json({
      message: "Machine assistant created",
      machine: {
        id: machineRef.id,
        machineName,
        machineCode,
        tenantId,
        tenantName,
        activationStatus: "PENDING",
      },
      licenseKey,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Create machine error:", error);
    return NextResponse.json({ error: "Failed to create machine" }, { status: 500 });
  }
}
