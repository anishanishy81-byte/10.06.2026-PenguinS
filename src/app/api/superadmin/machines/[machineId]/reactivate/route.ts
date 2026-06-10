import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";

export async function POST(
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

    const data = machineDoc.data() || {};

    await machineRef.set(
      {
        activationStatus: "ACTIVE",
        deactivatedAt: null,
        deactivatedBy: null,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    await writeAuditLog({
      action: "machine.reactivate",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: data.tenantId || null,
      target: {
        type: "machine",
        id: machineId,
        label: data.machineName || machineId,
      },
      metadata: {
        previousStatus: data.activationStatus || "PENDING",
        newStatus: "ACTIVE",
      },
    });

    return NextResponse.json({ message: "Machine reactivated" });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Reactivate machine error:", error);
    return NextResponse.json(
      { error: "Failed to reactivate machine" },
      { status: 500 }
    );
  }
}
