import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import { FULL_ACCESS_PERMISSIONS } from "@/lib/permissions";
import { isRootControllerEmail, ROOT_SUPERADMIN_EMAIL } from "@/lib/superadmin-security";
import { UsernameConflictError, reserveUsername } from "@/lib/username";

type SuperadminItem = {
  id: string;
  email: string | null;
  name: string | null;
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  isRootController: boolean;
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const snapshot = await adminDb.collection("users").where("role", "==", "SUPERADMIN").get();

    const superadmins: SuperadminItem[] = snapshot.docs
      .map((doc) => {
        const data = doc.data() || {};
        const email = typeof data.email === "string" ? data.email : null;
        return {
          id: doc.id,
          email,
          name: typeof data.name === "string" ? data.name : null,
          active: data.active !== false,
          createdAt: typeof data.createdAt === "string" ? data.createdAt : null,
          updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
          isRootController: isRootControllerEmail(email),
        };
      })
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

    return NextResponse.json({
      superadmins,
      canCreate: isRootControllerEmail(profile.email),
      rootControllerEmail: ROOT_SUPERADMIN_EMAIL,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Fetch superadmins error:", error);
    return NextResponse.json({ error: "Failed to fetch superadmins" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile || profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isRootControllerEmail(profile.email)) {
      return NextResponse.json(
        { error: "Only the root controller superadmin can create new superadmins" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const password = typeof body.password === "string" ? body.password.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";

    if (!email || !password || !name) {
      return NextResponse.json(
        { error: "Name, email and password are required" },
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
      disabled: false,
    });

    let usernameKey: string;
    try {
      usernameKey = await reserveUsername(name, firebaseUser.uid);
    } catch (error) {
      await adminAuth.deleteUser(firebaseUser.uid).catch(() => {});
      throw error;
    }

    await adminAuth.setCustomUserClaims(firebaseUser.uid, {
      role: "SUPERADMIN",
      tenantId: null,
    });

    const now = new Date().toISOString();

    await adminDb.collection("users").doc(firebaseUser.uid).set({
      email,
      name,
      usernameKey,
      role: "SUPERADMIN",
      tenantId: null,
      active: true,
      permissions: FULL_ACCESS_PERMISSIONS,
      createdAt: now,
      updatedAt: now,
    });

    await writeAuditLog({
      action: "superadmin.create",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: null,
      target: {
        type: "superadmin",
        id: firebaseUser.uid,
        label: email,
      },
      metadata: {
        name,
        createdByRootController: true,
      },
    });

    return NextResponse.json({
      message: "Superadmin created successfully",
      superadmin: {
        id: firebaseUser.uid,
        email,
        name,
        active: true,
        createdAt: now,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    if (error instanceof UsernameConflictError) {
      return NextResponse.json({ error: "Username conflict" }, { status: 409 });
    }

    console.error("Create superadmin error:", error);
    return NextResponse.json({ error: "Failed to create superadmin" }, { status: 500 });
  }
}
