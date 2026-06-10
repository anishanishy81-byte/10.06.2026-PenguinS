import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verify-auth";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { UsernameConflictError, updateReservedUsername } from "@/lib/username";
import { writeAuditLog } from "@/lib/audit";

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request, {
      includeTenantName: true,
      skipSessionCheck: true,
      skipBillingCheck: true,
    });

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json({ profile });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch profile" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const nextName = typeof body.name === "string" ? body.name.trim() : null;
    const nextEmail = typeof body.email === "string" ? body.email.trim() : null;

    if (nextName === null && nextEmail === null) {
      return NextResponse.json(
        { error: "No fields provided for update" },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (nextName !== null) {
      if (!nextName) {
        return NextResponse.json({ error: "Name cannot be empty" }, { status: 400 });
      }
      updates.name = nextName;

      const currentUserDoc = await adminDb.collection("users").doc(profile.uid).get();
      const currentUserData = currentUserDoc.data() || {};
      updates.usernameKey = await updateReservedUsername(
        typeof currentUserData.name === "string" ? currentUserData.name : null,
        nextName,
        profile.uid
      );
    }

    if (nextEmail !== null) {
      if (!nextEmail) {
        return NextResponse.json({ error: "Email cannot be empty" }, { status: 400 });
      }
      updates.email = nextEmail;
    }

    await adminDb.collection("users").doc(profile.uid).set(updates, { merge: true });

    const authUpdates: { email?: string; displayName?: string } = {};
    if (nextEmail !== null) authUpdates.email = nextEmail;
    if (nextName !== null) authUpdates.displayName = nextName;

    if (Object.keys(authUpdates).length > 0) {
      await adminAuth.updateUser(profile.uid, authUpdates);
    }

    const refreshedProfile = await verifyAuth(request, { includeTenantName: true });

    await writeAuditLog({
      action: "profile.update",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: profile.tenantId,
      target: {
        type: profile.role === "SUPERADMIN" ? "superadmin" : "user",
        id: profile.uid,
        label: nextEmail || profile.email || profile.uid,
      },
      metadata: {
        updatedFields: [
          ...(nextName !== null ? ["name"] : []),
          ...(nextEmail !== null ? ["email"] : []),
        ],
      },
    });

    return NextResponse.json({
      message: "Profile updated",
      profile: refreshedProfile,
    });
  } catch (error: unknown) {
    if (error instanceof UsernameConflictError) {
      return NextResponse.json({ error: "Username conflict" }, { status: 409 });
    }

    console.error("Profile update error:", error);
    return NextResponse.json(
      { error: "Failed to update profile" },
      { status: 500 }
    );
  }
}
