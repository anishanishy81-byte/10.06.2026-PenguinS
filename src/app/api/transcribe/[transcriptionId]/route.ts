import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { writeAuditLog } from "@/lib/audit";
import { hasFeatureAccess } from "@/lib/permissions";

const MAX_TRANSCRIPTION_FILE_NAME_LENGTH = 180;
const MAX_TRANSCRIPTION_TEXT_LENGTH = 120000;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ transcriptionId: string }> }
) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (
      !hasFeatureAccess(
        profile.role,
        profile.permissions,
        "dashboardEditTranscriptionHistory"
      )
    ) {
      return NextResponse.json(
        { error: "You do not have permission to edit transcriptions." },
        { status: 403 }
      );
    }

    const { transcriptionId } = await params;

    if (!transcriptionId) {
      return NextResponse.json(
        { error: "Missing transcription id" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const rawFileName = typeof body.fileName === "string" ? body.fileName : null;
    const rawText = typeof body.text === "string" ? body.text : null;

    if (rawFileName === null && rawText === null) {
      return NextResponse.json(
        { error: "No fields provided for update" },
        { status: 400 }
      );
    }

    const transcriptionRef = adminDb
      .collection("transcriptions")
      .doc(transcriptionId);
    const transcriptionDoc = await transcriptionRef.get();

    if (!transcriptionDoc.exists) {
      return NextResponse.json(
        { error: "Transcription not found" },
        { status: 404 }
      );
    }

    const transcriptionData = transcriptionDoc.data() || {};

    const isSuperadmin = profile.role === "SUPERADMIN";
    const sameTenant =
      !!profile.tenantId && profile.tenantId === transcriptionData.tenantId;

    // Any user with edit permission can edit within the same tenant.
    // Superadmins can edit across tenants.
    if (!isSuperadmin && !sameTenant) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString(),
      updatedBy: profile.uid,
    };

    if (rawFileName !== null) {
      const trimmed = rawFileName.trim();
      if (!trimmed) {
        return NextResponse.json(
          { error: "Audio name cannot be empty" },
          { status: 400 }
        );
      }
      if (trimmed.length > MAX_TRANSCRIPTION_FILE_NAME_LENGTH) {
        return NextResponse.json(
          {
            error: `Audio name exceeds ${MAX_TRANSCRIPTION_FILE_NAME_LENGTH} characters`,
          },
          { status: 400 }
        );
      }
      updates.fileName = trimmed;
    }

    if (rawText !== null) {
      const trimmed = rawText.trim();
      if (!trimmed) {
        return NextResponse.json(
          { error: "Transcribed text cannot be empty" },
          { status: 400 }
        );
      }
      if (trimmed.length > MAX_TRANSCRIPTION_TEXT_LENGTH) {
        return NextResponse.json(
          {
            error: `Transcribed text exceeds ${MAX_TRANSCRIPTION_TEXT_LENGTH} characters`,
          },
          { status: 400 }
        );
      }
      updates.text = trimmed;
    }

    await transcriptionRef.set(updates, { merge: true });

    await writeAuditLog({
      action: "transcription.update",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId: transcriptionData.tenantId || null,
      target: {
        type: "transcription",
        id: transcriptionId,
        label: updates.fileName || transcriptionData.fileName,
      },
      metadata: {
        updatedFields: Object.keys(updates).filter(
          (key) => key !== "updatedAt" && key !== "updatedBy"
        ),
        previous: {
          fileName: transcriptionData.fileName,
          text: transcriptionData.text,
        },
      },
    });

    return NextResponse.json({
      message: "Transcription updated",
      transcription: {
        id: transcriptionId,
        fileName: updates.fileName ?? transcriptionData.fileName,
        text: updates.text ?? transcriptionData.text,
      },
    });
  } catch (error: any) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Transcription update error:", error);
    return NextResponse.json(
      { error: "Failed to update transcription" },
      { status: 500 }
    );
  }
}
