import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import { revokeAllUserSessions } from "@/lib/session-security";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ machineId: string; userId: string }> }
) {
  try {
    const profile = await verifyAuth(request, { skipBillingCheck: true });
    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { machineId, userId } = await params;
    if (!machineId || !userId) {
      return NextResponse.json({ error: "Missing identifiers" }, { status: 400 });
    }

    const body = await request.json();
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword.trim() : "";

    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: "Password must be at least 8 characters" },
        { status: 400 }
      );
    }

    const userRef = adminDb.collection("users").doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const userData = userDoc.data() || {};
    if (userData.machineId !== machineId) {
      return NextResponse.json(
        { error: "User does not belong to this machine" },
        { status: 400 }
      );
    }

    await adminAuth.updateUser(userId, { password: newPassword });
    await revokeAllUserSessions(userId);

    await userRef.set(
      {
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    await writeAuditLog({
      action: "machine.user.password.reset",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: typeof userData.tenantId === "string" ? userData.tenantId : null,
      target: {
        type: "machine-user",
        id: userId,
        label: userData.email || userId,
      },
      metadata: {
        machineId,
      },
    });

    return NextResponse.json({ message: "Password updated" });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Reset machine user password error:", error);
    return NextResponse.json(
      { error: "Failed to reset password" },
      { status: 500 }
    );
  }
}
