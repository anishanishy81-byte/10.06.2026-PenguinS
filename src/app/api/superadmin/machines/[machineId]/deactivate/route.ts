import { NextRequest, NextResponse } from "next/server";
import { FieldPath } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";

const DESKTOP_SESSION_COLLECTION = "desktopAuthSessions";

const revokeMachineDesktopSessions = async (machineId: string) => {
  let revokedCount = 0;
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null;

  while (true) {
    let query: FirebaseFirestore.Query = adminDb
      .collection(DESKTOP_SESSION_COLLECTION)
      .where("machineId", "==", machineId)
      .orderBy(FieldPath.documentId())
      .limit(200);

    if (cursor) {
      query = query.startAfter(cursor);
    }

    const snapshot = await query.get();
    if (snapshot.empty) {
      break;
    }

    const nowIso = new Date().toISOString();
    const batch = adminDb.batch();
    let writes = 0;

    for (const doc of snapshot.docs) {
      const data = doc.data() || {};
      const alreadyRevoked = typeof data.revokedAt === "string" && data.revokedAt.trim();
      if (alreadyRevoked) {
        continue;
      }

      batch.set(
        doc.ref,
        {
          revokedAt: nowIso,
          revokeReason: "machine_deactivated",
          updatedAt: nowIso,
        },
        { merge: true }
      );
      revokedCount += 1;
      writes += 1;
    }

    if (writes > 0) {
      await batch.commit();
    }
    cursor = snapshot.docs[snapshot.docs.length - 1] || null;

    if (snapshot.size < 200) {
      break;
    }
  }

  return revokedCount;
};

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
    if (data.activationStatus === "DEACTIVATED") {
      return NextResponse.json({ message: "Machine already deactivated" });
    }

    await machineRef.set(
      {
        activationStatus: "DEACTIVATED",
        deactivatedAt: new Date().toISOString(),
        deactivatedBy: {
          id: profile.uid,
          email: profile.email,
          name: profile.name,
        },
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    const revokedSessions = await revokeMachineDesktopSessions(machineId);

    await writeAuditLog({
      action: "machine.deactivate",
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
        newStatus: "DEACTIVATED",
        revokedDesktopSessions: revokedSessions,
      },
    });

    return NextResponse.json({
      message: "Machine deactivated",
      revokedDesktopSessions: revokedSessions,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Deactivate machine error:", error);
    return NextResponse.json(
      { error: "Failed to deactivate machine" },
      { status: 500 }
    );
  }
}
