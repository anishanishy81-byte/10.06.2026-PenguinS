import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import {
  intersectPermissions,
  normalizePermissions,
  normalizeTenantAccessPolicy,
} from "@/lib/permissions";
import { reserveUsername, UsernameConflictError } from "@/lib/username";

const syncMachineUsersCount = async (machineId: string) => {
  const snapshot = await adminDb
    .collection("users")
    .where("machineId", "==", machineId)
    .get();

  await adminDb.collection("grossingMachines").doc(machineId).set(
    {
      usersCount: snapshot.size,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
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

    const machineDoc = await adminDb.collection("grossingMachines").doc(machineId).get();
    if (!machineDoc.exists) {
      return NextResponse.json({ error: "Machine not found" }, { status: 404 });
    }

    const machineData = machineDoc.data() || {};
    const machineTenantId =
      typeof machineData.tenantId === "string" ? machineData.tenantId : null;

    if (!canAccessMachine(profile.role, profile.tenantId, machineTenantId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const snapshot = await adminDb
      .collection("users")
      .where("machineId", "==", machineId)
      .orderBy("createdAt", "desc")
      .get();

    const users = snapshot.docs.map((doc) => {
      const data = doc.data() || {};
      return {
        id: doc.id,
        name: data.name || null,
        email: data.email || null,
        active: data.active !== false,
        role: data.role || "USER",
        accountType: data.accountType === "GROSSING" ? "GROSSING" : "WEB",
        createdAt: data.createdAt || null,
        updatedAt: data.updatedAt || null,
      };
    });

    return NextResponse.json({ users });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    console.error("Fetch machine users error:", error);
    return NextResponse.json({ error: "Failed to fetch users" }, { status: 500 });
  }
}

export async function POST(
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

    const machineData = machineDoc.data() || {};
    const machineTenantId =
      typeof machineData.tenantId === "string" ? machineData.tenantId : null;

    if (!canAccessMachine(profile.role, profile.tenantId, machineTenantId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const existingUserId =
      typeof body.existingUserId === "string" ? body.existingUserId.trim() : "";

    if (existingUserId) {
      const targetRef = adminDb.collection("users").doc(existingUserId);
      const targetDoc = await targetRef.get();

      if (!targetDoc.exists) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }

      const targetData = targetDoc.data() || {};
      const targetTenantId =
        typeof targetData.tenantId === "string" ? targetData.tenantId : null;

      if (!machineTenantId || !targetTenantId || targetTenantId !== machineTenantId) {
        return NextResponse.json(
          { error: "User must belong to the same company as the machine" },
          { status: 400 }
        );
      }

      const previousMachineId =
        typeof targetData.machineId === "string" ? targetData.machineId : null;

      const targetAccountType =
        typeof targetData.accountType === "string"
          ? targetData.accountType.toUpperCase()
          : "WEB";

      const userUpdates: Record<string, unknown> = {
        machineId,
        updatedAt: new Date().toISOString(),
      };

      if (targetAccountType !== "GROSSING") {
        userUpdates.accountType = "WEB";
        userUpdates.webLoginAllowed = true;
      }

      await targetRef.set(
        userUpdates,
        { merge: true }
      );

      await syncMachineUsersCount(machineId);
      if (previousMachineId && previousMachineId !== machineId) {
        await syncMachineUsersCount(previousMachineId);
      }

      await writeAuditLog({
        action: "machine.user.assign",
        actor: {
          id: profile.uid,
          email: profile.email,
          name: profile.name,
          role: profile.role,
        },
        tenantId: machineTenantId,
        target: {
          type: "machine-user",
          id: existingUserId,
          label:
            (typeof targetData.email === "string" && targetData.email) || existingUserId,
        },
        metadata: {
          machineId,
          previousMachineId,
        },
      });

      return NextResponse.json({
        message: "User assigned to machine",
        user: {
          id: existingUserId,
          name: typeof targetData.name === "string" ? targetData.name : null,
          email: typeof targetData.email === "string" ? targetData.email : null,
          active: targetData.active !== false,
          role: targetData.role || "USER",
        },
      });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const password =
      typeof body.password === "string" ? body.password.trim() : "";
    const active = typeof body.active === "boolean" ? body.active : true;

    if (!name || !email || !password) {
      return NextResponse.json(
        { error: "Name, email, and password are required" },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: "Password must be at least 8 characters" },
        { status: 400 }
      );
    }

    const firebaseUser = await adminAuth.createUser({
      email,
      password,
      displayName: name,
      disabled: !active,
    });

    let usernameKey = "";
    try {
      usernameKey = await reserveUsername(name, firebaseUser.uid);
    } catch (error) {
      await adminAuth.deleteUser(firebaseUser.uid).catch(() => {});
      throw error;
    }

    await adminAuth.setCustomUserClaims(firebaseUser.uid, {
      role: "USER",
      tenantId: machineTenantId,
    });

    const tenantDoc = machineTenantId
      ? await adminDb.collection("tenants").doc(machineTenantId).get()
      : null;

    const tenantAccessPolicy = normalizeTenantAccessPolicy(
      tenantDoc?.exists ? tenantDoc.data()?.accessPolicy : null
    );

    const permissions = intersectPermissions(
      normalizePermissions(null, "USER"),
      tenantAccessPolicy
    );

    await adminDb.collection("users").doc(firebaseUser.uid).set({
      email,
      name,
      usernameKey,
      role: "USER",
      tenantId: machineTenantId,
      active,
      permissions,
      accountType: "GROSSING",
      webLoginAllowed: false,
      machineId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await syncMachineUsersCount(machineId);

    await writeAuditLog({
      action: "machine.user.create",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: machineTenantId,
      target: {
        type: "machine-user",
        id: firebaseUser.uid,
        label: email,
      },
      metadata: {
        machineId,
        accountType: "GROSSING",
      },
    });

    return NextResponse.json({
      message: "Grossing user created",
      user: {
        id: firebaseUser.uid,
        name,
        email,
        active,
        role: "USER",
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;

    if (error instanceof UsernameConflictError) {
      return NextResponse.json({ error: "Username conflict" }, { status: 409 });
    }

    console.error("Create machine user error:", error);
    return NextResponse.json(
      { error: "Failed to create user" },
      { status: 500 }
    );
  }
}
