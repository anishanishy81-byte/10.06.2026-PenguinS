import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import {
  hasPageAccess,
  intersectPermissions,
  normalizePermissions,
  normalizeTenantAccessPolicy,
} from "@/lib/permissions";
import { UsernameConflictError, reserveUsername } from "@/lib/username";
import { notifyCompanyLimitIfNeeded } from "@/lib/company-limit-alerts";

export async function GET(request: NextRequest) {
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

    const url = new URL(request.url);
    const requestedTenantId = url.searchParams.get("tenantId");
    const includeUsers = url.searchParams.get("includeUsers") === "true";
    const tenantId =
      profile.role === "SUPERADMIN" ? requestedTenantId : profile.tenantId;

    if (!tenantId) {
      return NextResponse.json({ error: "Missing company id" }, { status: 400 });
    }

    const tenantDoc = await adminDb.collection("tenants").doc(tenantId).get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const limits = tenantData.limits || {};
    const usage = tenantData.usage || {};
    const [usersSnapshot, adminsSnapshot] = await Promise.all([
      adminDb
        .collection("users")
        .where("tenantId", "==", tenantId)
        .where("role", "==", "USER") 
        .get(),
      adminDb
        .collection("users")
        .where("tenantId", "==", tenantId)
        .where("role", "==", "ADMIN")
        .get(),
    ]);

    const totalDurationSeconds =
      typeof usage.transcriptionSeconds === "number"
        ? usage.transcriptionSeconds
        : Math.round(
            (typeof usage.transcriptionHours === "number"
              ? usage.transcriptionHours
              : 0) * 3600
          );
    const totalTranscriptionCount =
      typeof usage.transcriptionCount === "number" ? usage.transcriptionCount : 0;

    const totalDurationHours = totalDurationSeconds / 3600;

    const responsePayload: Record<string, unknown> = {
      tenant: {
        id: tenantId,
        name: tenantData.name || null,
        active: tenantData.active !== false,
      },
      limits: {
        maxUsers:
          typeof limits.maxUsers === "number" ? limits.maxUsers : null,
        maxAdmins:
          typeof limits.maxAdmins === "number" ? limits.maxAdmins : null,
        maxTranscriptionHours:
          typeof limits.maxTranscriptionHours === "number"
            ? limits.maxTranscriptionHours
            : null,
      },
      accessPolicy: normalizeTenantAccessPolicy(tenantData.accessPolicy),
      usage: {
        transcriptionHours: totalDurationHours,
        transcriptionSeconds: totalDurationSeconds,
        transcriptionCount: totalTranscriptionCount,
      },
      counts: {
        users: usersSnapshot.size,
        admins: adminsSnapshot.size,
      },
    };

    if (includeUsers) {
      const peopleDocs = [...usersSnapshot.docs, ...adminsSnapshot.docs];
      responsePayload.users = peopleDocs
        .map((doc) => {
          const data = doc.data();
          return {
            id: doc.id,
            email: data.email || null,
            name: data.name || null,
            role: data.role || "USER",
            tenantId: data.tenantId || null,
            active: data.active !== false,
            permissions: data.permissions || null,
            createdAt: data.createdAt || null,
            updatedAt: data.updatedAt || null,
          };
        })
        .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    }

    return NextResponse.json(responsePayload);
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Fetch users metadata error:", error);
    return NextResponse.json(
      { error: "Failed to fetch users metadata" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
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

    const body = await request.json();
    const { tenantId: bodyTenantId, userEmail, userPassword, userName, permissions } = body;

    const tenantId =
      profile.role === "SUPERADMIN" ? bodyTenantId : profile.tenantId;

    if (!tenantId || !userEmail || !userPassword) {
      return NextResponse.json(
        { error: "Company, user email and user password are required" },
        { status: 400 }
      );
    }

    if (userPassword.length < 8) {
      return NextResponse.json(
        { error: "User password must be at least 8 characters" },
        { status: 400 }
      );
    }

    const tenantRef = adminDb.collection("tenants").doc(tenantId);
    const tenantDoc = await tenantRef.get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    if (tenantData.active === false) {
      return NextResponse.json({ error: "Company is inactive" }, { status: 403 });
    }
    const tenantAccessPolicy = normalizeTenantAccessPolicy(tenantData.accessPolicy);

    const limits = tenantData.limits || {};
    const maxUsers =
      typeof limits.maxUsers === "number" ? limits.maxUsers : null;
    let projectedUserCount: number | null = null;

    if (maxUsers !== null) {
      const usersSnapshot = await adminDb
        .collection("users")
        .where("tenantId", "==", tenantId)
        .where("role", "==", "USER")
        .get();

      if (usersSnapshot.size >= maxUsers) {
        await notifyCompanyLimitIfNeeded({
          tenantId,
          tenantData: tenantData as Record<string, unknown>,
          feature: "userCount",
          currentValue: usersSnapshot.size,
          limitValue: maxUsers,
          actorName: profile.name || profile.email,
          actorEmail: profile.email,
          eventLabel: "User limit exceeded. New user creation blocked.",
        });
        return NextResponse.json(
          { error: "User limit reached for this company" },
          { status: 400 }
        );
      }

      projectedUserCount = usersSnapshot.size + 1;
    }

    const displayName = userName || "Company User";

    const firebaseUser = await adminAuth.createUser({
      email: userEmail,
      password: userPassword,
      displayName,
    });

    let usernameKey: string;
    try {
      usernameKey = await reserveUsername(displayName, firebaseUser.uid);
    } catch (error) {
      await adminAuth.deleteUser(firebaseUser.uid).catch(() => {});
      throw error;
    }

    await adminAuth.setCustomUserClaims(firebaseUser.uid, {
      role: "USER",
      tenantId,
    });

    const normalizedPermissions = intersectPermissions(
      normalizePermissions(permissions, "USER"),
      tenantAccessPolicy
    );

    await adminDb.collection("users").doc(firebaseUser.uid).set({
      email: userEmail,
      name: displayName,
      usernameKey,
      role: "USER",
      tenantId,
      active: true,
      permissions: normalizedPermissions,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await adminDb.runTransaction(async (tx) => {
      const tenantSnapshot = await tx.get(tenantRef);
      if (!tenantSnapshot.exists) return;
      const tenantUsage = (tenantSnapshot.data() || {}).usage || {};
      tx.set(
        tenantRef,
        {
          usage: {
            ...tenantUsage,
            userCount:
              (typeof tenantUsage.userCount === "number" ? tenantUsage.userCount : 0) +
              1,
          },
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    });

    await writeAuditLog({
      action: "user.create",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId,
      target: {
        type: "user",
        id: firebaseUser.uid,
        label: userEmail,
      },
      metadata: {
        role: "USER",
        displayName,
        permissions: normalizedPermissions,
      },
    });

    if (maxUsers !== null && projectedUserCount !== null) {
      await notifyCompanyLimitIfNeeded({
        tenantId,
        tenantData: tenantData as Record<string, unknown>,
        feature: "userCount",
        currentValue: projectedUserCount,
        limitValue: maxUsers,
        actorName: profile.name || profile.email,
        actorEmail: profile.email,
        eventLabel: "User account usage updated",
      });
    }

    return NextResponse.json({
      message: "User created successfully",
      user: {
        id: firebaseUser.uid,
        email: userEmail,
        name: displayName,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    if (error instanceof UsernameConflictError) {
      return NextResponse.json({ error: "Username conflict" }, { status: 409 });
    }

    console.error("User creation error:", error);
    return NextResponse.json(
      { error: "Failed to create user" },
      { status: 500 }
    );
  }
}
