import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";

const DEFAULT_FILE_NAME_PREFIX = "Realtime Transcript";
const REALTIME_BILLING_MULTIPLIER = 1.5;
const REALTIME_SESSION_COLLECTION = "realtime_transcription_sessions";
const DEFAULT_LANGUAGE_CODE =
  (process.env.ELEVENLABS_TRANSCRIPTION_LANGUAGE || "en").trim() || "en";
const isSafeLanguageCode = (value: string) => /^[a-z]{2,3}(-[A-Z]{2})?$/.test(value);

const buildDefaultFileName = () => {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const time = now.toISOString().slice(11, 19).replace(/:/g, "-");
  return `${DEFAULT_FILE_NAME_PREFIX} ${date} ${time}`;
};

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!hasPageAccess(profile.role, profile.permissions, "sessions")) {
      return NextResponse.json(
        { error: "You do not have access to realtime transcription." },
        { status: 403 }
      );
    }

    if (!profile.tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const continueFromTranscriptionId =
      typeof body.continueFromTranscriptionId === "string"
        ? body.continueFromTranscriptionId.trim()
        : "";
    const requestedLanguageCodeRaw =
      typeof body.languageCode === "string" ? body.languageCode.trim() : "";
    const requestedLanguageCode = isSafeLanguageCode(requestedLanguageCodeRaw)
      ? requestedLanguageCodeRaw
      : DEFAULT_LANGUAGE_CODE;
    const providedName =
      typeof body.fileName === "string" ? body.fileName.trim().slice(0, 180) : "";
    const fileName = providedName || buildDefaultFileName();
    const sendForFormatting = body.sendForFormatting !== false;

    const tenantRef = adminDb.collection("tenants").doc(profile.tenantId);
    const sessionRef = adminDb.collection(REALTIME_SESSION_COLLECTION).doc();
    const sourceRef = continueFromTranscriptionId
      ? adminDb.collection("transcriptions").doc(continueFromTranscriptionId)
      : null;
    const nowIso = new Date().toISOString();

    let createdFileName = fileName;
    let createdSendForFormatting = sendForFormatting;

    await adminDb.runTransaction(async (tx) => {
      const [tenantDoc, sourceDoc] = await Promise.all([
        tx.get(tenantRef),
        sourceRef ? tx.get(sourceRef) : Promise.resolve(null),
      ]);

      if (!tenantDoc.exists) {
        throw new Error("Tenant not found");
      }

      let seedFileName = fileName;
      let seedText = "";
      let seedDuration = 0;
      let seedLanguage = requestedLanguageCode;
      let seedSendForFormatting = sendForFormatting;
      let sourceTranscriptionId: string | null = null;

      if (continueFromTranscriptionId) {
        if (!sourceDoc || !sourceDoc.exists) {
          throw new Error("Source transcription not found");
        }

        const source = sourceDoc.data() || {};
        if (source.tenantId !== profile.tenantId && profile.role !== "SUPERADMIN") {
          throw new Error("Forbidden");
        }

        seedFileName =
          providedName ||
          (typeof source.fileName === "string" && source.fileName.trim()
            ? source.fileName.trim().slice(0, 180)
            : fileName);
        seedText =
          typeof source.text === "string" ? source.text.slice(0, 120000) : "";
        seedDuration =
          typeof source.duration === "number" && source.duration > 0
            ? source.duration
            : 0;
        seedLanguage =
          typeof source.language === "string" && source.language.trim()
            ? source.language.trim()
            : seedLanguage;
        seedSendForFormatting = source.sendForFormatting !== false;
        sourceTranscriptionId = sourceDoc.id;
      }

      tx.set(sessionRef, {
        fileName: seedFileName,
        text: seedText,
        duration: seedDuration,
        languageCode: seedLanguage,
        userId: profile.uid,
        userName: profile.name || null,
        userEmail: profile.email || null,
        tenantId: profile.tenantId,
        sendForFormatting: seedSendForFormatting,
        sourceTranscriptionId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      createdFileName = seedFileName;
      createdSendForFormatting = seedSendForFormatting;
    });

    return NextResponse.json({
      id: sessionRef.id,
      fileName: createdFileName,
      sendForFormatting: createdSendForFormatting,
      languageCode: requestedLanguageCode,
      realtimeBillingMultiplier: REALTIME_BILLING_MULTIPLIER,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error);
    if (sc) return sc;
    return NextResponse.json({ error: "Failed to create realtime session" }, { status: 500 });
  }
}
