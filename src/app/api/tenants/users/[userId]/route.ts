import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import {
  hasFeatureAccess,
  hasPageAccess,
  intersectPermissions,
  normalizePermissions,
  normalizeTenantAccessPolicy,
} from "@/lib/permissions";
import {
  UsernameConflictError,
  releaseUsername,
  updateReservedUsername,
} from "@/lib/username";
import { revokeAllUserSessions } from "@/lib/session-security";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const profile = await verifyAuth(request);

    if (!profile || (profile.role !== "ADMIN" && profile.role !== "SUPERADMIN")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (
      profile.role !== "SUPERADMIN" &&
      !hasPageAccess(profile.role, profile.permissions, "users")
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { userId } = await params;
    if (!userId) {
      return NextResponse.json({ error: "Missing user id" }, { status: 400 });
    }

    const targetRef = adminDb.collection("users").doc(userId);
    const targetDoc = await targetRef.get();

    if (!targetDoc.exists) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const targetData = targetDoc.data() || {};
    const targetRole = targetData.role === "ADMIN" ? "ADMIN" : targetData.role === "USER" ? "USER" : null;

    if (!targetRole) {
      return NextResponse.json(
        { error: "Only USER or ADMIN accounts can be managed from this page" },
        { status: 400 }
      );
    }

    if (profile.role !== "SUPERADMIN" && targetRole !== "USER") {
      return NextResponse.json(
        { error: "Only USER accounts can be managed from this page" },
        { status: 400 }
      );
    }

    const sameTenant =
      profile.role === "SUPERADMIN" ||
      (profile.tenantId && profile.tenantId === targetData.tenantId);

    if (!sameTenant) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const nextName = typeof body.name === "string" ? body.name.trim() : null;
    const nextEmail = typeof body.email === "string" ? body.email.trim() : null;
    const active = typeof body.active === "boolean" ? body.active : null;
    const permissions = body.permissions;
    const nextPassword =
      typeof body.newPassword === "string" ? body.newPassword.trim() : null;

    if (profile.role !== "SUPERADMIN") {
      if (
        (nextName !== null || nextEmail !== null || permissions !== undefined) &&
        !hasFeatureAccess(profile.role, profile.permissions, "usersEditAccess")
      ) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      if (
        active !== null &&
        !hasFeatureAccess(profile.role, profile.permissions, "usersDisable")
      ) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    if (nextPassword !== null) {
      if (profile.role !== "SUPERADMIN") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (nextPassword.length < 8) {
        return NextResponse.json(
          { error: "Password must be at least 8 characters" },
          { status: 400 }
        );
      }
    }

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (nextName !== null) {
      if (!nextName) {
        return NextResponse.json({ error: "Name cannot be empty" }, { status: 400 });
      }
      updates.name = nextName;
      updates.usernameKey = await updateReservedUsername(
        typeof targetData.name === "string" ? targetData.name : null,
        nextName,
        userId
      );
    }

    if (nextEmail !== null) {
      if (!nextEmail) {
        return NextResponse.json({ error: "Email cannot be empty" }, { status: 400 });
      }
      updates.email = nextEmail;
    }

    if (active !== null) {
      updates.active = active;
    }

    if (permissions !== undefined) {
      if (targetRole !== "USER") {
        return NextResponse.json(
          { error: "Permissions can only be edited for USER accounts" },
          { status: 400 }
        );
      }
      let tenantDoc: FirebaseFirestore.DocumentSnapshot | null = null;
      if (typeof targetData.tenantId === "string" && targetData.tenantId) {
        tenantDoc = await adminDb
          .collection("tenants")
          .doc(targetData.tenantId)
          .get();
      }
      const tenantAccessPolicy = normalizeTenantAccessPolicy(
        tenantDoc?.exists ? tenantDoc.data()?.accessPolicy : null
      );
      updates.permissions = intersectPermissions(
        normalizePermissions(permissions, targetRole),
        tenantAccessPolicy
      );
    }

    await targetRef.set(updates, { merge: true });

    const authUpdates: { email?: string; displayName?: string; disabled?: boolean } = {};
    if (nextEmail !== null) authUpdates.email = nextEmail;
    if (nextName !== null) authUpdates.displayName = nextName;
    if (active !== null) authUpdates.disabled = !active;

    if (Object.keys(authUpdates).length > 0) {
      await adminAuth.updateUser(userId, authUpdates);
    }

    if (nextPassword !== null) {
      await adminAuth.updateUser(userId, { password: nextPassword });
    }

    if (nextPassword !== null || active === false) {
      await revokeAllUserSessions(userId);
    }

    await writeAuditLog({
      action: "user.update",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: targetData.tenantId || null,
      target: {
        type: "user",
        id: userId,
        label: nextEmail || targetData.email || userId,
      },
      metadata: {
        updatedFields: [
          ...Object.keys(updates).filter((key) => key !== "updatedAt"),
          ...(nextPassword !== null ? ["password"] : []),
        ],
        previous: {
          name: targetData.name || null,
          email: targetData.email || null,
          active: targetData.active !== false,
          permissions: targetData.permissions || null,
        },
      },
    });

    const updatedDoc = await targetRef.get();
    const updatedData = updatedDoc.data() || {};

    return NextResponse.json({
      message: "User updated",
      user: {
        id: updatedDoc.id,
        email: updatedData.email || null,
        name: updatedData.name || null,
        role: updatedData.role || "USER",
        active: updatedData.active !== false,
        permissions: updatedData.permissions || null,
        updatedAt: updatedData.updatedAt || null,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    if (error instanceof UsernameConflictError) {
      return NextResponse.json({ error: "Username conflict" }, { status: 409 });
    }

    console.error("Update user error:", error);
    return NextResponse.json(
      { error: "Failed to update user" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const profile = await verifyAuth(request);

    if (!profile || (profile.role !== "ADMIN" && profile.role !== "SUPERADMIN")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (
      profile.role !== "SUPERADMIN" &&
      !hasPageAccess(profile.role, profile.permissions, "users")
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (
      profile.role !== "SUPERADMIN" &&
      !hasFeatureAccess(profile.role, profile.permissions, "usersDelete")
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { userId } = await params;
    if (!userId) {
      return NextResponse.json({ error: "Missing user id" }, { status: 400 });
    }

    const targetRef = adminDb.collection("users").doc(userId);
    const targetDoc = await targetRef.get();

    if (!targetDoc.exists) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const targetData = targetDoc.data() || {};
    const targetRole = targetData.role === "ADMIN" ? "ADMIN" : targetData.role === "USER" ? "USER" : null;

    if (!targetRole) {
      return NextResponse.json(
        { error: "Only USER or ADMIN accounts can be deleted from this page" },
        { status: 400 }
      );
    }

    if (profile.role !== "SUPERADMIN" && targetRole !== "USER") {
      return NextResponse.json(
        { error: "Only USER accounts can be deleted from this page" },
        { status: 400 }
      );
    }

    const sameTenant =
      profile.role === "SUPERADMIN" ||
      (profile.tenantId && profile.tenantId === targetData.tenantId);

    if (!sameTenant) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await releaseUsername(
      typeof targetData.name === "string" ? targetData.name : null,
      userId
    );

    await targetRef.delete();
    await adminAuth.deleteUser(userId);

    if (typeof targetData.tenantId === "string" && targetData.tenantId) {
      const tenantRef = adminDb.collection("tenants").doc(targetData.tenantId);
      await adminDb.runTransaction(async (tx) => {
        const tenantSnapshot = await tx.get(tenantRef);
        if (!tenantSnapshot.exists) return;
        const tenantUsage = (tenantSnapshot.data() || {}).usage || {};
        const currentUsers =
          typeof tenantUsage.userCount === "number" ? tenantUsage.userCount : 0;
        const currentAdmins =
          typeof tenantUsage.adminCount === "number" ? tenantUsage.adminCount : 0;

        tx.set(
          tenantRef,
          {
            usage: {
              ...tenantUsage,
              userCount:
                targetRole === "USER" ? Math.max(0, currentUsers - 1) : currentUsers,
              adminCount:
                targetRole === "ADMIN" ? Math.max(0, currentAdmins - 1) : currentAdmins,
            },
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      });
    }

    await writeAuditLog({
      action: "user.delete",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: targetData.tenantId || null,
      target: {
        type: "user",
        id: userId,
        label: targetData.email || userId,
      },
      metadata: {
        deletedUser: {
          email: targetData.email || null,
          name: targetData.name || null,
          role: targetData.role || "USER",
        },
      },
    });

    return NextResponse.json({ message: "User deleted" });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Delete user error:", error);
    return NextResponse.json(
      { error: "Failed to delete user" },
      { status: 500 }
    );
  }
}
