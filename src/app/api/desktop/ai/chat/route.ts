import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { adminDb } from "@/lib/firebase-admin";
import { verifyDesktopSession } from "@/lib/desktop-security";
import { normalizeMachineDesktopAccess } from "@/lib/desktop-access";

const readTrimmed = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

const WEB_SEARCH_INTENT_PATTERN =
  /(search|web|internet|online|look up|lookup|find info|latest|current|news|research|deep info|detailed info)/i;

const makeRuntimeDateContext = () => {
  const now = new Date();
  const isoDate = now.toISOString().slice(0, 10);
  const utcStamp = now.toUTCString();
  return `Runtime date context: today is ${isoDate} (UTC: ${utcStamp}). If the user asks for the date/year, use this runtime date instead of assumptions.`;
};

const makeVoiceOutputInstruction = () =>
  [
    "This response will be converted to speech by a voice agent.",
    "Keep the response concise and natural for speaking.",
    "Use plain sentences with simple punctuation.",
    "Avoid markdown, headings, hashtags, bullets, and decorative symbols unless absolutely required.",
    "Do not include raw special-character sequences that would sound awkward when read aloud.",
  ].join(" ");

const readResponseOutputText = (
  response: Awaited<ReturnType<OpenAI["responses"]["create"]>>
) => {
  if (typeof response !== "object" || response === null) {
    return "";
  }

  const maybe = response as { output_text?: unknown };
  return typeof maybe.output_text === "string" ? maybe.output_text.trim() : "";
};

const readResponseOutput = (
  response: Awaited<ReturnType<OpenAI["responses"]["create"]>>
) => {
  if (typeof response !== "object" || response === null) {
    return [] as Array<{
      type?: string;
      content?: Array<{
        type?: string;
        text?: unknown;
        annotations?: Array<{ type?: string; url?: unknown; title?: unknown }>;
      }>;
    }>;
  }

  const maybe = response as {
    output?: Array<{
      type?: string;
      content?: Array<{
        type?: string;
        text?: unknown;
        annotations?: Array<{ type?: string; url?: unknown; title?: unknown }>;
      }>;
    }>;
  };

  return Array.isArray(maybe.output) ? maybe.output : [];
};

const coerceAnswerText = (response: Awaited<ReturnType<OpenAI["responses"]["create"]>>) => {
  const outputText = readResponseOutputText(response);
  if (outputText) {
    return outputText;
  }

  const chunks: string[] = [];
  for (const item of readResponseOutput(response)) {
    if (!item || item.type !== "message") {
      continue;
    }

    const content = Array.isArray(item.content) ? item.content : [];
    for (const entry of content) {
      if (entry && entry.type === "output_text") {
        const text = readTrimmed(entry.text);
        if (text) {
          chunks.push(text);
        }
      }
    }
  }

  return chunks.join("\n").trim();
};

const shouldUseWebSearch = (text: string) => WEB_SEARCH_INTENT_PATTERN.test(text);

const formatRecentTurnsContext = (
  recentTurns: Array<{ user: string; assistant: string; at: string }>
) => {
  if (!recentTurns.length) {
    return "";
  }

  const lines = recentTurns.map(
    (turn, index) =>
      `Turn ${index + 1}:\nUser: ${turn.user}\nAssistant: ${turn.assistant}`
  );

  return `${lines.join("\n\n")}\n\nUse this only as short continuity for the next reply.`;
};

const extractWebSources = (response: Awaited<ReturnType<OpenAI["responses"]["create"]>>) => {
  const seen = new Set<string>();
  const sources: Array<{ title: string; url: string }> = [];

  for (const item of readResponseOutput(response)) {
    if (!item || item.type !== "message") {
      continue;
    }

    const content = Array.isArray(item.content) ? item.content : [];
    for (const entry of content) {
      if (!entry || entry.type !== "output_text") {
        continue;
      }

      const annotations = Array.isArray(entry.annotations) ? entry.annotations : [];
      for (const annotation of annotations) {
        if (!annotation || annotation.type !== "url_citation") {
          continue;
        }

        const url = readTrimmed(annotation.url);
        if (!url || seen.has(url)) {
          continue;
        }

        seen.add(url);
        sources.push({
          title: readTrimmed(annotation.title) || "Source",
          url,
        });
      }
    }
  }

  return sources;
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const message = readTrimmed(body.message);
    const machineCode = readTrimmed(body.machineCode);
    const fingerprintHash = readTrimmed(body.fingerprintHash);
    const desktopSessionToken = readTrimmed(body.desktopSessionToken);
    const desktopVersion = readTrimmed(body.desktopVersion) || null;

    if (!message) {
      return NextResponse.json({ error: "Message is required." }, { status: 400 });
    }

    if (message.length > 6000) {
      return NextResponse.json(
        { error: "Message is too long. Keep it under 6000 characters." },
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

    const recentTurns = Array.isArray(desktopSession.recentTurns)
      ? desktopSession.recentTurns
      : [];

    const openAiEnabled = Boolean(machineData.openAiEnabled);
    const openAiApiKey = readTrimmed(machineData.openAiApiKey);
    const assistantName = readTrimmed(machineData.openAiAssistantName) || "Penguin";
    const machineSystemContext = readTrimmed(machineData.openAiSystemContext);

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
    const systemSections = [
      `You are ${assistantName}, a helpful voice-first assistant for Penguin Scribe desktop users.`,
      makeRuntimeDateContext(),
      makeVoiceOutputInstruction(),
    ];

    if (machineSystemContext) {
      systemSections.push(`Additional machine instruction: ${machineSystemContext}`);
    }

    const inputMessages: Array<{ role: "system" | "user"; content: string }> = [
      {
        role: "user",
        content: message,
      },
    ];

    const webSearchRequested = shouldUseWebSearch(message);

    inputMessages.unshift({
      role: "system",
      content: systemSections.join("\n"),
    });

    const recentTurnsContext = formatRecentTurnsContext(recentTurns);
    if (recentTurnsContext) {
      inputMessages.unshift({
        role: "system",
        content: `Recent chat context:\n${recentTurnsContext}`,
      });
    }

    if (webSearchRequested) {
      inputMessages.unshift({
        role: "system",
        content:
          "The user requested web search or deep research. Use web search for current or detailed facts, then answer with concise voice-friendly sentences and mention key sources naturally.",
      });
    }

    const completion = await openai.responses.create({
      model: "gpt-5.4-mini",
      temperature: 0.2,
      max_output_tokens: 160,
      tools: webSearchRequested
        ? [
            {
              type: "web_search_preview",
            },
          ]
        : undefined,
      input: inputMessages,
    });

    const answer = coerceAnswerText(completion);
    if (!answer) {
      return NextResponse.json(
        { error: "AI returned an empty response. Please try again." },
        { status: 502 }
      );
    }

    const updatedRecentTurns = [
      ...recentTurns,
      {
        user: message,
        assistant: answer,
        at: new Date().toISOString(),
      },
    ].slice(-3);

    await adminDb.collection("desktopAuthSessions").doc(desktopSession.sessionId).set(
      {
        ...desktopSession.touchPayload,
        aiLastUserMessage: message,
        aiLastAssistantAnswer: answer,
        aiLastTurnAt: new Date().toISOString(),
        aiRecentTurns: updatedRecentTurns,
      },
      { merge: true }
    );

    const webSources = extractWebSources(completion);

    return NextResponse.json({
      answer,
      model: completion.model,
      contextInjected: true,
      webSearchUsed: webSearchRequested,
      webSources,
    });
  } catch (error: unknown) {
    console.error("Desktop AI chat error:", error);
    return NextResponse.json(
      { error: "Failed to get AI response." },
      { status: 500 }
    );
  }
}