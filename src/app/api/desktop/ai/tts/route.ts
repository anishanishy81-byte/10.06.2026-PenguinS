import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { adminDb } from "@/lib/firebase-admin";
import { verifyDesktopSession } from "@/lib/desktop-security";
import { normalizeMachineDesktopAccess } from "@/lib/desktop-access";

const readTrimmed = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const text = readTrimmed(body.text);
    const machineCode = readTrimmed(body.machineCode);
    const fingerprintHash = readTrimmed(body.fingerprintHash);
    const desktopSessionToken = readTrimmed(body.desktopSessionToken);
    const desktopVersion = readTrimmed(body.desktopVersion) || null;

    if (!text) {
      return NextResponse.json({ error: "Text is required." }, { status: 400 });
    }

    if (text.length > 1200) {
      return NextResponse.json(
        { error: "Text is too long for speech synthesis. Keep it under 1200 characters." },
        { status: 400 }
      );
    }

    if (!machineCode || !fingerprintHash || !desktopSessionToken) {
      return NextResponse.json(
        {
          error:
            "machineCode, fingerprintHash, and desktopSessionToken are required.",
        },
        { status: 400 }
      );
    }

    const desktopSession = await verifyDesktopSession({
      token: desktopSessionToken,
      machineCode,
      fingerprintHash,
      desktopVersion,
      touchSession: false,
    });

    if (!desktopSession.ok) {
      return NextResponse.json({ error: desktopSession.error }, { status: 401 });
    }

    const machineDoc = await adminDb
      .collection("grossingMachines")
      .doc(desktopSession.machineId)
      .get();

    if (!machineDoc.exists) {
      return NextResponse.json({ error: "Machine not found." }, { status: 404 });
    }

    const machineData = (machineDoc.data() || {}) as Record<string, unknown>;
    const machineDesktopAccess = normalizeMachineDesktopAccess(machineData.desktopAccess);
    if (!machineDesktopAccess.aiAssistant) {
      return NextResponse.json(
        {
          error:
            "AI Assistant access is disabled for this machine. Ask your superadmin to enable it in machine desktop access.",
        },
        { status: 403 }
      );
    }

    const openAiEnabled = Boolean(machineData.openAiEnabled);
    const openAiApiKey = readTrimmed(machineData.openAiApiKey);
    const configuredVoice = readTrimmed(machineData.openAiTtsVoice);
    const ttsVoice = configuredVoice || "verse";

    if (!openAiEnabled || !openAiApiKey) {
      return NextResponse.json(
        {
          error:
            "OpenAI access is disabled for this machine. Ask your superadmin to enable OpenAI and configure a machine API key.",
        },
        { status: 403 }
      );
    }

    const openai = new OpenAI({ apiKey: openAiApiKey });
    const ttsResponse = await openai.audio.speech.create({
      model: "gpt-4o-mini-tts",
      voice: ttsVoice,
      response_format: "mp3",
      input: text,
      instructions:
        "Speak naturally with a warm, professional human tone. Keep pacing clear and conversational.",
    });

    const audioBuffer = Buffer.from(await ttsResponse.arrayBuffer());
    if (!audioBuffer.length) {
      return NextResponse.json(
        { error: "Speech synthesis returned empty audio." },
        { status: 502 }
      );
    }

    await adminDb.collection("desktopAuthSessions").doc(desktopSession.sessionId).set(
      {
        ...desktopSession.touchPayload,
        aiLastTtsAt: new Date().toISOString(),
      },
      { merge: true }
    );

    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (error: unknown) {
    console.error("Desktop AI TTS error:", error);
    return NextResponse.json(
      { error: "Failed to synthesize speech." },
      { status: 500 }
    );
  }
}
