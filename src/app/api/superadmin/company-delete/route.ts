import { NextRequest, NextResponse } from "next/server";
import { createHash, randomInt } from "crypto";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { isRootControllerEmail, ROOT_SUPERADMIN_EMAIL } from "@/lib/superadmin-security";
import { sendCompanyDeletionOtpEmail } from "@/lib/company-onboarding-mail";
import { writeAuditLog } from "@/lib/audit";
import { releaseUsername } from "@/lib/username";

const OTP_COLLECTION = "superadmin_company_delete_otps";
const OTP_TTL_MINUTES = 10;

const hashOtp = (otp: string) =>
  createHash("sha256").update(otp).digest("hex");

const deleteDocumentsInBatches = async (
  query: FirebaseFirestore.Query,
  maxBatchSize = 200
) => {
  while (true) {
    const snapshot = await query.limit(maxBatchSize).get();
    if (snapshot.empty) break;

    const batch = adminDb.batch();
    snapshot.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();

    if (snapshot.size < maxBatchSize) break;
  }
};

const requireRootController = async (request: NextRequest) => {
  const profile = await verifyAuth(request);
  if (!profile || profile.role !== "SUPERADMIN") {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  if (!isRootControllerEmail(profile.email)) {
    return {
      error: NextResponse.json(
        { error: "Only root controller can delete a company" },
        { status: 403 }
      ),
    };
  }

  return { profile };
};

export async function POST(request: NextRequest) {
  try {
    const auth = await requireRootController(request);
    if (auth.error) return auth.error;
    const profile = auth.profile!;

    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";
    const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim() : "";

    if (!tenantId) {
      return NextResponse.json({ error: "tenantId is required" }, { status: 400 });
    }

    const tenantRef = adminDb.collection("tenants").doc(tenantId);
    const tenantDoc = await tenantRef.get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const companyName =
      typeof tenantData.name === "string" && tenantData.name.trim()
        ? tenantData.name
        : tenantId;

    const otpDocId = `${profile.uid}_${tenantId}`;
    const otpRef = adminDb.collection(OTP_COLLECTION).doc(otpDocId);

    if (action === "request-otp") {
      const otp = String(randomInt(100000, 1000000));
      const now = Date.now();
      const expiresAt = now + OTP_TTL_MINUTES * 60 * 1000;

      await otpRef.set({
        tenantId,
        companyName,
        requestedBy: profile.uid,
        requestedByEmail: profile.email || null,
        otpHash: hashOtp(otp),
        attempts: 0,
        expiresAt,
        createdAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
      });

      await sendCompanyDeletionOtpEmail({
        companyName,
        companyId: tenantId,
        actorName: profile.name || profile.email || "Root Controller",
        actorEmail: profile.email || "unknown@unknown",
        otp,
        expiresInMinutes: OTP_TTL_MINUTES,
        toEmail: ROOT_SUPERADMIN_EMAIL,
      }).catch((emailError) => {
        console.warn("Company deletion OTP email failed:", emailError);
      });

      await writeAuditLog({
        action: "company.delete.otp.requested",
        actor: {
          id: profile.uid,
          email: profile.email,
          name: profile.name,
          role: profile.role,
        },
        tenantId,
        target: {
          type: "company",
          id: tenantId,
          label: companyName,
        },
        metadata: {
          channel: "email",
          otpEmail: ROOT_SUPERADMIN_EMAIL,
          expiresInMinutes: OTP_TTL_MINUTES,
        },
      });

      return NextResponse.json({
        message: `OTP sent to ${ROOT_SUPERADMIN_EMAIL}`,
      });
    }

    if (action !== "confirm-delete") {
      return NextResponse.json(
        { error: "Invalid action. Use 'request-otp' or 'confirm-delete'" },
        { status: 400 }
      );
    }

    const otp = typeof body.otp === "string" ? body.otp.trim() : "";
    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json({ error: "A valid 6-digit OTP is required" }, { status: 400 });
    }

    const otpDoc = await otpRef.get();
    if (!otpDoc.exists) {
      return NextResponse.json(
        { error: "OTP not found. Request a new OTP." },
        { status: 400 }
      );
    }

    const otpData = otpDoc.data() || {};
    const expiresAt = typeof otpData.expiresAt === "number" ? otpData.expiresAt : 0;
    const currentAttempts = typeof otpData.attempts === "number" ? otpData.attempts : 0;

    if (Date.now() > expiresAt) {
      await otpRef.delete().catch(() => {});
      return NextResponse.json(
        { error: "OTP expired. Request a new OTP." },
        { status: 400 }
      );
    }

    const incomingHash = hashOtp(otp);
    if (incomingHash !== otpData.otpHash) {
      await otpRef.set(
        {
          attempts: currentAttempts + 1,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      return NextResponse.json({ error: "Invalid OTP" }, { status: 400 });
    }

    const usersSnapshot = await adminDb
      .collection("users")
      .where("tenantId", "==", tenantId)
      .get();

    for (const userDoc of usersSnapshot.docs) {
      const userData = userDoc.data() || {};
      await releaseUsername(
        typeof userData.name === "string" ? userData.name : null,
        userDoc.id
      ).catch(() => {});
      await adminAuth.deleteUser(userDoc.id).catch(() => {});
    }

    const batch = adminDb.batch();
    usersSnapshot.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();

    await Promise.all([
      deleteDocumentsInBatches(
        adminDb.collection("transcriptions").where("tenantId", "==", tenantId)
      ),
      deleteDocumentsInBatches(
        adminDb.collection("recordings").where("tenantId", "==", tenantId)
      ),
      deleteDocumentsInBatches(
        adminDb.collection("support_messages").where("tenantId", "==", tenantId)
      ),
      deleteDocumentsInBatches(
        adminDb.collection("notifications").where("tenantId", "==", tenantId)
      ),
      deleteDocumentsInBatches(
        adminDb.collection("auditLogs").where("tenantId", "==", tenantId)
      ),
    ]);

    await tenantRef.delete();
    await otpRef.delete().catch(() => {});

    await writeAuditLog({
      action: "company.delete",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId,
      target: {
        type: "company",
        id: tenantId,
        label: companyName,
      },
      metadata: {
        deletedCollections: [
          "tenants",
          "users",
          "transcriptions",
          "recordings",
          "support_messages",
          "notifications",
          "auditLogs",
        ],
        otpVerified: true,
      },
    });

    return NextResponse.json({
      message: "Company and all related data deleted successfully",
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Company delete flow error:", error);
    return NextResponse.json({ error: "Failed to delete company" }, { status: 500 });
  }
}
