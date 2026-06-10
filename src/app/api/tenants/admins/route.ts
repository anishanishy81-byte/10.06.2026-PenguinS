import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import { UsernameConflictError, reserveUsername } from "@/lib/username";
import { sendCompanyAdminCreatedEmail } from "@/lib/company-onboarding-mail";
import { notifyCompanyLimitIfNeeded } from "@/lib/company-limit-alerts";

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim() : "";
    const adminEmail = typeof body.adminEmail === "string" ? body.adminEmail.trim() : "";
    const adminPassword =
      typeof body.adminPassword === "string" ? body.adminPassword : "";
    const adminName = typeof body.adminName === "string" ? body.adminName.trim() : "";

    if (!tenantId || !adminEmail || !adminPassword) {
      return NextResponse.json(
        { error: "Tenant, admin email and admin password are required" },
        { status: 400 }
      );
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(adminEmail)) {
      return NextResponse.json(
        { error: "Please enter a valid admin email address" },
        { status: 400 }
      );
    }

    if (adminPassword.length < 8) {
      return NextResponse.json(
        { error: "Admin password must be at least 8 characters" },
        { status: 400 }
      );
    }

    const tenantRef = adminDb.collection("tenants").doc(tenantId);
    const tenantDoc = await tenantRef.get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const limits = tenantData.limits || {};
    const maxAdmins =
      typeof limits.maxAdmins === "number" ? limits.maxAdmins : null;
    let projectedAdminCount: number | null = null;

    if (maxAdmins !== null) {
      const adminsSnapshot = await adminDb
        .collection("users")
        .where("tenantId", "==", tenantId)
        .where("role", "==", "ADMIN")
        .get();

      if (adminsSnapshot.size >= maxAdmins) {
        await notifyCompanyLimitIfNeeded({
          tenantId,
          tenantData: tenantData as Record<string, unknown>,
          feature: "adminCount",
          currentValue: adminsSnapshot.size,
          limitValue: maxAdmins,
          actorName: profile.name || profile.email,
          actorEmail: profile.email,
          eventLabel: "Admin limit exceeded. New admin creation blocked.",
        });
        return NextResponse.json(
          { error: "Admin limit reached for this company" },
          { status: 400 }
        );
      }

      projectedAdminCount = adminsSnapshot.size + 1;
    }

    // Avoid collisions with reserved usernames when the name field is left blank.
    // Use email local-part as deterministic unique fallback.
    const emailLocalPart = adminEmail.split("@")[0]?.trim() || "Admin";
    const displayName = adminName || emailLocalPart;

    const firebaseUser = await adminAuth.createUser({
      email: adminEmail,
      password: adminPassword,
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
      role: "ADMIN",
      tenantId,
    });

    await adminDb.collection("users").doc(firebaseUser.uid).set({
      email: adminEmail,
      name: displayName,
      usernameKey,
      role: "ADMIN",
      tenantId,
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
            adminCount:
              (typeof tenantUsage.adminCount === "number" ? tenantUsage.adminCount : 0) +
              1,
          },
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    });

    await writeAuditLog({
      action: "admin.create",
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
        label: adminEmail,
      },
      metadata: {
        role: "ADMIN",
        displayName,
      },
    });

    const tenantCompanyEmail =
      typeof tenantData.companyEmail === "string"
        ? tenantData.companyEmail.trim()
        : "";

    if (tenantCompanyEmail) {
      await sendCompanyAdminCreatedEmail({
        companyEmail: tenantCompanyEmail,
        companyName:
          typeof tenantData.name === "string" && tenantData.name.trim()
            ? tenantData.name
            : tenantId,
        companyId: tenantId,
        adminName: displayName,
        adminEmail,
        actorName: profile.name || profile.email || "Superadmin",
        actorEmail: profile.email || "unknown@unknown",
      }).catch((emailError) => {
        console.warn("Company admin created email failed:", emailError);
      });
    }

    if (maxAdmins !== null && projectedAdminCount !== null) {
      await notifyCompanyLimitIfNeeded({
        tenantId,
        tenantData: tenantData as Record<string, unknown>,
        feature: "adminCount",
        currentValue: projectedAdminCount,
        limitValue: maxAdmins,
        actorName: profile.name || profile.email,
        actorEmail: profile.email,
        eventLabel: "Admin account usage updated",
      });
    }

    return NextResponse.json({
      message: "Admin created successfully",
      admin: {
        id: firebaseUser.uid,
        email: adminEmail,
        name: displayName,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    if (error instanceof UsernameConflictError) {
      return NextResponse.json({ error: "Username conflict" }, { status: 409 });
    }

    const firebaseErrorCode =
      typeof (error as { code?: unknown })?.code === "string"
        ? ((error as { code?: string }).code as string)
        : "";

    if (firebaseErrorCode === "auth/email-already-exists") {
      return NextResponse.json(
        { error: "An account with this admin email already exists" },
        { status: 409 }
      );
    }

    if (firebaseErrorCode === "auth/invalid-password") {
      return NextResponse.json(
        { error: "Admin password does not meet Firebase password policy" },
        { status: 400 }
      );
    }

    console.error("Admin creation error:", error);
    return NextResponse.json(
      { error: "Failed to create admin" },
      { status: 500 }
    );
  }
}
