import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { hasPageAccess } from "@/lib/permissions";
import { randomUUID } from "crypto";
import { notifyCompanyLimitIfNeeded } from "@/lib/company-limit-alerts";
import { writeAuditLog } from "@/lib/audit";

type VerifiedProfile = NonNullable<Awaited<ReturnType<typeof verifyAuth>>>;

const MAX_PROMPT_NAME_LENGTH = 80;
const MAX_PROMPT_LENGTH = 6000;
const MAX_FORMAT_INPUT_TEXT_LENGTH = 120000;
const MAX_TRAINING_NOTE_LENGTH = 8000;

const getErrorMessage = (error: unknown, fallback: string) => {
  return fallback;
};

const getTenantId = (profile: VerifiedProfile, request: NextRequest) => {
  if (profile.role === "SUPERADMIN") {
    const tenantId = new URL(request.url).searchParams.get("tenantId");
    return tenantId;
  }
  return profile.tenantId;
};

type FormatSettings = {
  outputType: "report" | "plain";
  tone: "professional" | "neutral" | "concise";
  includeTitle: boolean;
  strictGrammar: boolean;
};

type NamedFormattingPrompt = {
  id: string;
  name: string;
  prompt: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
};

type OpenAIFormatResult = {
  text: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
};

type TemplateTrainingResult = {
  updatedPromptRules: string;
  changeSummary: string;
  appliedGuidelines: string[];
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
};

type ValidationResult = {
  finalText: string;
  rulesApplied: string[];
  warnings: string[];
};

const normalizeSettings = (value: unknown): FormatSettings => {
  const source = (value || {}) as Partial<FormatSettings>;
  return {
    outputType: source.outputType === "plain" ? "plain" : "report",
    tone:
      source.tone === "neutral" || source.tone === "concise"
        ? source.tone
        : "professional",
    includeTitle: source.includeTitle !== false,
    strictGrammar: source.strictGrammar !== false,
  };
};

const normalizePromptName = (value: string) => value.trim().replace(/\s+/g, " ");

const normalizeTenantPrompts = (
  tenantData: Record<string, unknown>
): NamedFormattingPrompt[] => {
  const raw = Array.isArray(tenantData.formattingPrompts)
    ? tenantData.formattingPrompts
    : [];

  const normalized = raw
    .map((item) => {
      const source = (item || {}) as Record<string, unknown>;
      const id = typeof source.id === "string" && source.id.trim() ? source.id.trim() : randomUUID();
      const name =
        typeof source.name === "string" && normalizePromptName(source.name)
          ? normalizePromptName(source.name)
          : "Untitled Prompt";
      const prompt = typeof source.prompt === "string" ? source.prompt.trim() : "";

      if (!prompt) return null;

      return {
        id,
        name,
        prompt,
        createdAt:
          typeof source.createdAt === "string" && source.createdAt
            ? source.createdAt
            : new Date().toISOString(),
        updatedAt:
          typeof source.updatedAt === "string" && source.updatedAt
            ? source.updatedAt
            : new Date().toISOString(),
        createdBy:
          typeof source.createdBy === "string" && source.createdBy
            ? source.createdBy
            : "unknown",
        updatedBy:
          typeof source.updatedBy === "string" && source.updatedBy
            ? source.updatedBy
            : "unknown",
      };
    })
    .filter((item): item is NamedFormattingPrompt => !!item);

  if (normalized.length > 0) {
    return normalized;
  }

  const legacyPrompt =
    typeof tenantData.formattingPrompt === "string"
      ? tenantData.formattingPrompt.trim()
      : "";

  if (!legacyPrompt) {
    return [];
  }

  return [
    {
      id: "legacy-default-prompt",
      name: "Default Prompt",
      prompt: legacyPrompt,
      createdAt:
        typeof tenantData.formattingPromptCreatedAt === "string"
          ? tenantData.formattingPromptCreatedAt
          : new Date().toISOString(),
      updatedAt:
        typeof tenantData.formattingPromptUpdatedAt === "string"
          ? tenantData.formattingPromptUpdatedAt
          : new Date().toISOString(),
      createdBy:
        typeof tenantData.formattingPromptCreatedBy === "string"
          ? tenantData.formattingPromptCreatedBy
          : "legacy",
      updatedBy:
        typeof tenantData.formattingPromptUpdatedBy === "string"
          ? tenantData.formattingPromptUpdatedBy
          : "legacy",
    },
  ];
};

const postValidateMedicalReport = (
  text: string,
  settings: FormatSettings
): ValidationResult => {
  const rulesApplied: string[] = [];
  const warnings: string[] = [];

  let output = text.replace(/\r\n/g, "\n");

  const withoutControlChars = output.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
  if (withoutControlChars !== output) {
    rulesApplied.push("Removed hidden control characters");
    output = withoutControlChars;
  }

  const withoutTrailingSpaces = output.replace(/[ \t]+$/gm, "");
  if (withoutTrailingSpaces !== output) {
    rulesApplied.push("Trimmed trailing spaces");
    output = withoutTrailingSpaces;
  }

  const normalizedBullets = output
    .replace(/^\s*[•·●]\s*/gm, "- ")
    .replace(/^\s*[-*]\s+/gm, "- ");
  if (normalizedBullets !== output) {
    rulesApplied.push("Normalized bullet formatting");
    output = normalizedBullets;
  }

  const collapsedBlanks = output.replace(/\n{3,}/g, "\n\n");
  if (collapsedBlanks !== output) {
    rulesApplied.push("Collapsed excessive blank lines");
    output = collapsedBlanks;
  }

  if (settings.outputType === "report" && settings.includeTitle) {
    const firstMeaningfulLine = output
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0);

    const hasTitle =
      typeof firstMeaningfulLine === "string" &&
      /report|summary|note|consult|encounter|visit/i.test(firstMeaningfulLine);

    if (!hasTitle) {
      output = `Medical Report\n\n${output}`;
      rulesApplied.push("Injected default title header");
    }
  }

  if (/\b(inaudible|unclear|cannot\s+determine|illegible)\b/i.test(output)) {
    warnings.push("Contains uncertain terms (e.g., 'inaudible/unclear'); manual review is required.");
  }

  if (/\b(TBD|TODO|\[.*?\])\b/i.test(output)) {
    warnings.push("Contains placeholders or unresolved bracketed content.");
  }

  if (output.length < 40) {
    warnings.push("Formatted output is very short; verify no clinical details were dropped.");
  }

  return {
    finalText: output.trim(),
    rulesApplied,
    warnings,
  };
};

const formatWithOpenAI = async (
  prompt: string,
  text: string,
  settings: FormatSettings
): Promise<OpenAIFormatResult> => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  const model = process.env.OPENAI_FORMAT_MODEL || "gpt-4.1";

  const body = JSON.stringify({
    model,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content:
          "You are a strict medical/legal/business transcript formatter. Use the company formatting instructions exactly. Return only the final formatted text.",
      },
      {
        role: "user",
        content: `Company formatting instructions:\n${prompt}`,
      },
      {
        role: "user",
        content:
          `Formatting settings:\n` +
          `- Output type: ${settings.outputType}\n` +
          `- Tone: ${settings.tone}\n` +
          `- Include title: ${settings.includeTitle ? "yes" : "no"}\n` +
          `- Strict grammar cleanup: ${settings.strictGrammar ? "yes" : "no"}\n` +
          `Apply these settings exactly.`,
      },
      {
        role: "user",
        content: `Raw transcription:\n${text}`,
      },
    ],
  });

  let response: Response | null = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body,
        signal: controller.signal,
      });

      if (response.ok || response.status < 500 || attempt === 3) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    } finally {
      clearTimeout(timeout);
    }
  }

  if (!response) {
    throw new Error("OpenAI formatting failed");
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    console.warn("OpenAI formatting error", {
      status: response.status,
      hasApiError: !!data?.error,
    });
    throw new Error("OpenAI formatting failed");
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("OpenAI returned empty formatted text");
  }

  const promptTokens =
    typeof data?.usage?.prompt_tokens === "number" ? data.usage.prompt_tokens : 0;
  const completionTokens =
    typeof data?.usage?.completion_tokens === "number"
      ? data.usage.completion_tokens
      : 0;
  const totalTokens =
    typeof data?.usage?.total_tokens === "number"
      ? data.usage.total_tokens
      : promptTokens + completionTokens;

  return {
    text: content.trim(),
    usage: {
      promptTokens,
      completionTokens,
      totalTokens,
    },
  };
};

const extractJsonObject = (raw: string) => {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return trimmed;
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  return trimmed;
};

const trainTemplatePromptWithOpenAI = async (params: {
  currentPromptRules: string;
  rawTranscription: string;
  firstFormattedReport: string;
  editedReport: string;
  changedThings: string;
}): Promise<TemplateTrainingResult> => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  const model = process.env.OPENAI_FORMAT_MODEL || "gpt-4.1";

  const body = JSON.stringify({
    model,
    temperature: 0,
    messages: [
      {
        role: "system",
        content:
          "You are a prompt engineer for transcript formatting templates. Improve template rules based on user edits. Output strict JSON only.",
      },
      {
        role: "user",
        content:
          "Return JSON with keys: updatedPromptRules (string), changeSummary (string), appliedGuidelines (string[]). " +
          "updatedPromptRules must be directly usable as the next template prompt rules.",
      },
      {
        role: "user",
        content: `Current template rules:\n${params.currentPromptRules}`,
      },
      {
        role: "user",
        content: `Raw transcription used:\n${params.rawTranscription}`,
      },
      {
        role: "user",
        content: `First formatted report from AI:\n${params.firstFormattedReport}`,
      },
      {
        role: "user",
        content: `User edited report:\n${params.editedReport}`,
      },
      {
        role: "user",
        content: `User-described changes:\n${params.changedThings || "(none provided)"}`,
      },
      {
        role: "user",
        content:
          "Constraints for updatedPromptRules: deterministic, section order explicit, strict headings, style words to use/avoid, and mandatory checks before final output.",
      },
    ],
  });

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error("OpenAI training call failed");
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("OpenAI returned empty training output");
  }

  const jsonText = extractJsonObject(content);
  let parsed: any = null;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("OpenAI training output was not valid JSON");
  }

  const updatedPromptRules =
    typeof parsed?.updatedPromptRules === "string" ? parsed.updatedPromptRules.trim() : "";
  const changeSummary =
    typeof parsed?.changeSummary === "string" ? parsed.changeSummary.trim() : "";
  const appliedGuidelines = Array.isArray(parsed?.appliedGuidelines)
    ? parsed.appliedGuidelines.filter((item: unknown) => typeof item === "string")
    : [];

  if (!updatedPromptRules) {
    throw new Error("OpenAI training output missing updatedPromptRules");
  }

  if (updatedPromptRules.length > MAX_PROMPT_LENGTH) {
    throw new Error(`Updated prompt rules exceed ${MAX_PROMPT_LENGTH} characters`);
  }

  const promptTokens =
    typeof data?.usage?.prompt_tokens === "number" ? data.usage.prompt_tokens : 0;
  const completionTokens =
    typeof data?.usage?.completion_tokens === "number"
      ? data.usage.completion_tokens
      : 0;
  const totalTokens =
    typeof data?.usage?.total_tokens === "number"
      ? data.usage.total_tokens
      : promptTokens + completionTokens;

  return {
    updatedPromptRules,
    changeSummary,
    appliedGuidelines,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens,
    },
  };
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!hasPageAccess(profile.role, profile.permissions, "formating")) {
      return NextResponse.json(
        { error: "You do not have access to formatting." },
        { status: 403 }
      );
    }

    const tenantId = getTenantId(profile, request);
    if (!tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const tenantDoc = await adminDb.collection("tenants").doc(tenantId).get();
    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
    }

    const tenant = tenantDoc.data() || {};
    const prompts = normalizeTenantPrompts(tenant as Record<string, unknown>);
    const defaultPromptIdRaw =
      typeof tenant.formattingDefaultPromptId === "string"
        ? tenant.formattingDefaultPromptId
        : null;
    const defaultPromptId =
      defaultPromptIdRaw && prompts.some((item) => item.id === defaultPromptIdRaw)
        ? defaultPromptIdRaw
        : prompts[0]?.id || null;

    const selectedPrompt = prompts.find((item) => item.id === defaultPromptId) || null;

    const versionsSnapshot = await adminDb
      .collection("formattingPromptVersions")
      .where("tenantId", "==", tenantId)
      .get();

    const latestPromptVersions: Record<string, { versionId: string; createdAt: string; actorName: string | null; actorEmail: string | null }> = {};
    for (const versionDoc of versionsSnapshot.docs) {
      const versionData = versionDoc.data() as Record<string, unknown>;
      const promptId =
        typeof versionData.promptId === "string" ? versionData.promptId : "";
      const createdAt =
        typeof versionData.createdAt === "string" ? versionData.createdAt : "";
      if (!promptId || !createdAt) continue;

      const existing = latestPromptVersions[promptId];
      if (!existing || createdAt > existing.createdAt) {
        latestPromptVersions[promptId] = {
          versionId: versionDoc.id,
          createdAt,
          actorName:
            typeof versionData.actorName === "string" ? versionData.actorName : null,
          actorEmail:
            typeof versionData.actorEmail === "string" ? versionData.actorEmail : null,
        };
      }
    }

    return NextResponse.json({
      tenantId,
      prompts,
      defaultPromptId,
      latestPromptVersions,
      prompt: selectedPrompt?.prompt || null,
      promptCreatedAt: selectedPrompt?.createdAt || null,
      promptUpdatedAt: selectedPrompt?.updatedAt || null,
      promptCreatedBy: selectedPrompt?.createdBy || null,
      promptUpdatedBy: selectedPrompt?.updatedBy || null,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Fetch formatting config error:", error);
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to fetch formatting config") },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!hasPageAccess(profile.role, profile.permissions, "formating")) {
      return NextResponse.json(
        { error: "You do not have access to formatting." },
        { status: 403 }
      );
    }

    const body = await request.json();

    const tenantId =
      profile.role === "SUPERADMIN"
        ? typeof body.tenantId === "string"
          ? body.tenantId
          : null
        : profile.tenantId;

    if (!tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const tenantRef = adminDb.collection("tenants").doc(tenantId);
    const tenantDoc = await tenantRef.get();

    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const now = new Date().toISOString();

    if (body.action === "revert-last-prompt-version") {
      const promptId = typeof body.promptId === "string" ? body.promptId.trim() : "";
      if (!promptId) {
        return NextResponse.json({ error: "promptId is required" }, { status: 400 });
      }

      const prompts = normalizeTenantPrompts(tenantData as Record<string, unknown>);
      const promptIndex = prompts.findIndex((item) => item.id === promptId);
      if (promptIndex < 0) {
        return NextResponse.json({ error: "Prompt not found" }, { status: 404 });
      }

      const versionSnapshot = await adminDb
        .collection("formattingPromptVersions")
        .where("tenantId", "==", tenantId)
        .where("promptId", "==", promptId)
        .get();

      if (versionSnapshot.empty) {
        return NextResponse.json(
          { error: "No previous version found for this prompt" },
          { status: 404 }
        );
      }

      const latestVersionDoc = versionSnapshot.docs.sort((a, b) => {
        const aCreated = String((a.data() as Record<string, unknown>).createdAt || "");
        const bCreated = String((b.data() as Record<string, unknown>).createdAt || "");
        return bCreated.localeCompare(aCreated);
      })[0];

      const latestVersion = latestVersionDoc.data() as Record<string, unknown>;
      const previousPrompt =
        typeof latestVersion.previousPrompt === "string"
          ? latestVersion.previousPrompt.trim()
          : "";

      if (!previousPrompt) {
        return NextResponse.json(
          { error: "Previous prompt version is empty" },
          { status: 400 }
        );
      }

      const existingPrompt = prompts[promptIndex];
      const updatedPrompts = [...prompts];
      updatedPrompts[promptIndex] = {
        ...existingPrompt,
        prompt: previousPrompt,
        updatedAt: now,
        updatedBy: profile.uid,
      };

      const defaultPromptIdRaw =
        typeof tenantData.formattingDefaultPromptId === "string"
          ? tenantData.formattingDefaultPromptId
          : "";
      const defaultPromptId =
        defaultPromptIdRaw && updatedPrompts.some((item) => item.id === defaultPromptIdRaw)
          ? defaultPromptIdRaw
          : updatedPrompts[0]?.id || null;
      const defaultPrompt =
        updatedPrompts.find((item) => item.id === defaultPromptId) || null;

      await tenantRef.set(
        {
          formattingPrompts: updatedPrompts,
          formattingDefaultPromptId: defaultPromptId,
          formattingPrompt: defaultPrompt?.prompt || null,
          formattingPromptCreatedAt: defaultPrompt?.createdAt || null,
          formattingPromptCreatedBy: defaultPrompt?.createdBy || null,
          formattingPromptUpdatedAt: defaultPrompt?.updatedAt || null,
          formattingPromptUpdatedBy: defaultPrompt?.updatedBy || null,
        },
        { merge: true }
      );

      await adminDb.collection("formattingPromptVersions").add({
        tenantId,
        promptId,
        promptName: existingPrompt.name,
        previousPrompt: existingPrompt.prompt,
        updatedPrompt: previousPrompt,
        changeSummary: "Manual revert to previous version",
        appliedGuidelines: ["Reverted template prompt to prior saved version"],
        changedThings: "Manual revert",
        actorId: profile.uid,
        actorEmail: profile.email || null,
        actorName: profile.name || null,
        usage: {
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
        },
        createdAt: now,
      });

      await writeAuditLog({
        action: "formatting.template_revert",
        actor: {
          id: profile.uid,
          email: profile.email,
          name: profile.name,
          role: profile.role,
        },
        tenantId,
        target: {
          type: "formatting_prompt",
          id: existingPrompt.id,
          label: existingPrompt.name,
        },
        metadata: {
          fromVersionId: latestVersionDoc.id,
          revertedToPrevious: true,
        },
      });

      return NextResponse.json({
        message: "Prompt reverted to previous version",
        prompts: updatedPrompts,
        defaultPromptId,
      });
    }

    let nextPrompts: NamedFormattingPrompt[] = [];
    let message = "Formatting prompts saved";

    if (Array.isArray(body.prompts)) {
      const existing = normalizeTenantPrompts(tenantData as Record<string, unknown>);
      const existingMap = new Map(existing.map((item) => [item.id, item]));

      nextPrompts = body.prompts
        .map((item: unknown) => {
          const source = (item || {}) as Record<string, unknown>;
          const id = typeof source.id === "string" && source.id.trim() ? source.id.trim() : randomUUID();
          const name = typeof source.name === "string" ? normalizePromptName(source.name) : "";
          const prompt = typeof source.prompt === "string" ? source.prompt.trim() : "";

          if (!name || !prompt) return null;
          if (name.length > MAX_PROMPT_NAME_LENGTH) return null;
          if (prompt.length > MAX_PROMPT_LENGTH) return null;

          const previous = existingMap.get(id);
          return {
            id,
            name,
            prompt,
            createdAt: previous?.createdAt || now,
            updatedAt: now,
            createdBy: previous?.createdBy || profile.uid,
            updatedBy: profile.uid,
          } as NamedFormattingPrompt;
        })
        .filter(
          (item: NamedFormattingPrompt | null): item is NamedFormattingPrompt =>
            !!item
        );

      const duplicateName = (() => {
        const names = new Set<string>();
        for (const item of nextPrompts) {
          const key = item.name.toLowerCase();
          if (names.has(key)) return item.name;
          names.add(key);
        }
        return null;
      })();

      if (duplicateName) {
        return NextResponse.json(
          { error: `Prompt name '${duplicateName}' is duplicated. Use unique prompt names.` },
          { status: 400 }
        );
      }

      if (nextPrompts.length === 0) {
        return NextResponse.json(
          { error: "At least one named prompt is required" },
          { status: 400 }
        );
      }
    } else {
      const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
      const promptName = typeof body.promptName === "string" ? normalizePromptName(body.promptName) : "Default Prompt";

      if (!prompt) {
        return NextResponse.json(
          { error: "Formatting prompt is required" },
          { status: 400 }
        );
      }

      if (prompt.length > MAX_PROMPT_LENGTH) {
        return NextResponse.json(
          { error: `Formatting prompt exceeds ${MAX_PROMPT_LENGTH} characters` },
          { status: 400 }
        );
      }

      if (promptName.length > MAX_PROMPT_NAME_LENGTH) {
        return NextResponse.json(
          { error: `Prompt name exceeds ${MAX_PROMPT_NAME_LENGTH} characters` },
          { status: 400 }
        );
      }

      const legacy = normalizeTenantPrompts(tenantData as Record<string, unknown>);
      const existingDefault = legacy.find((item) => item.name.toLowerCase() === promptName.toLowerCase());

      nextPrompts = [
        ...legacy.filter((item) => item.id !== existingDefault?.id),
        {
          id: existingDefault?.id || randomUUID(),
          name: promptName || "Default Prompt",
          prompt,
          createdAt: existingDefault?.createdAt || now,
          updatedAt: now,
          createdBy: existingDefault?.createdBy || profile.uid,
          updatedBy: profile.uid,
        },
      ];
      message = existingDefault ? "Formatting prompt updated" : "Formatting prompt saved";
    }

    const requestedDefaultPromptId =
      typeof body.defaultPromptId === "string" ? body.defaultPromptId.trim() : "";
    const defaultPromptId =
      requestedDefaultPromptId && nextPrompts.some((item) => item.id === requestedDefaultPromptId)
        ? requestedDefaultPromptId
        : nextPrompts[0]?.id || null;
    const defaultPrompt = nextPrompts.find((item) => item.id === defaultPromptId) || null;

    await tenantRef.set(
      {
        formattingPrompts: nextPrompts,
        formattingDefaultPromptId: defaultPromptId,
        formattingPrompt: defaultPrompt?.prompt || null,
        formattingPromptCreatedAt: defaultPrompt?.createdAt || null,
        formattingPromptCreatedBy: defaultPrompt?.createdBy || null,
        formattingPromptUpdatedAt: defaultPrompt?.updatedAt || null,
        formattingPromptUpdatedBy: defaultPrompt?.updatedBy || null,
      },
      { merge: true }
    );

    return NextResponse.json({
      message,
      prompts: nextPrompts,
      defaultPromptId,
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Save formatting config error:", error);
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to save formatting prompt") },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!hasPageAccess(profile.role, profile.permissions, "formating")) {
      return NextResponse.json(
        { error: "You do not have access to formatting." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const transcriptionId =
      typeof body.transcriptionId === "string" ? body.transcriptionId : "";
    const promptId = typeof body.promptId === "string" ? body.promptId.trim() : "";
    const settings = normalizeSettings(body.settings);

    if (!transcriptionId) {
      return NextResponse.json(
        { error: "transcriptionId is required" },
        { status: 400 }
      );
    }

    if (!promptId) {
      return NextResponse.json(
        { error: "promptId is required. Select a named prompt before formatting." },
        { status: 400 }
      );
    }

    const tenantId =
      profile.role === "SUPERADMIN"
        ? typeof body.tenantId === "string"
          ? body.tenantId
          : null
        : profile.tenantId;

    if (!tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const tenantDoc = await adminDb.collection("tenants").doc(tenantId).get();
    if (!tenantDoc.exists) {
      return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
    }

    const tenantData = tenantDoc.data() || {};
    const prompts = normalizeTenantPrompts(tenantData as Record<string, unknown>);
    const selectedPrompt = prompts.find((item) => item.id === promptId) || null;
    const maxOpenAITokens =
      typeof tenantData?.limits?.maxOpenAITokens === "number"
        ? tenantData.limits.maxOpenAITokens
        : null;
    const usedOpenAITokens =
      typeof tenantData?.usage?.openaiTokens === "number"
        ? tenantData.usage.openaiTokens
        : 0;

    if (maxOpenAITokens !== null && usedOpenAITokens >= maxOpenAITokens) {
      await notifyCompanyLimitIfNeeded({
        tenantId,
        tenantData: tenantData as Record<string, unknown>,
        feature: "openaiTokens",
        currentValue: usedOpenAITokens,
        limitValue: maxOpenAITokens,
        actorName: profile.name || profile.email,
        actorEmail: profile.email,
        eventLabel: "OpenAI token limit exceeded. Formatting blocked.",
      });
      return NextResponse.json(
        {
          error:
            "OpenAI token limit reached for this company. Ask superadmin to increase the token limit.",
        },
        { status: 403 }
      );
    }

    if (!selectedPrompt?.prompt) {
      return NextResponse.json(
        { error: "Selected formatting prompt is invalid or missing for this company" },
        { status: 400 }
      );
    }

    const transcriptionRef = adminDb.collection("transcriptions").doc(transcriptionId);
    const transcriptionDoc = await transcriptionRef.get();

    if (!transcriptionDoc.exists) {
      return NextResponse.json({ error: "Transcription not found" }, { status: 404 });
    }

    const transcription = transcriptionDoc.data() || {};

    if (transcription.sendForFormatting === false) {
      return NextResponse.json(
        {
          error:
            "This transcript is excluded from formatting. Open it in Realtime Transcription and enable 'Send for formatting' before formatting.",
        },
        { status: 400 }
      );
    }

    const existingFormattedText =
      typeof transcription.formattedText === "string"
        ? transcription.formattedText.trim()
        : "";
    if (existingFormattedText) {
      return NextResponse.json(
        {
          error:
            "This transcription is already formatted and locked. Retry is not allowed.",
        },
        { status: 409 }
      );
    }

    if (transcription.tenantId !== tenantId && profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (profile.role === "USER") {
      const canTenantView = hasPageAccess(
        profile.role,
        profile.permissions,
        "transcriptions"
      );
      if (!canTenantView && transcription.userId !== profile.uid) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    const rawText = typeof transcription.text === "string" ? transcription.text.trim() : "";
    if (!rawText) {
      return NextResponse.json(
        { error: "Selected transcription has no text" },
        { status: 400 }
      );
    }

    if (rawText.length > MAX_FORMAT_INPUT_TEXT_LENGTH) {
      return NextResponse.json(
        {
          error:
            "Transcription text is too large to format in one request. Please shorten it and retry.",
        },
        { status: 400 }
      );
    }

    const openAIResult = await formatWithOpenAI(selectedPrompt.prompt, rawText, settings);
    const validation = postValidateMedicalReport(openAIResult.text, settings);
    const formattedText = validation.finalText;
    const { promptTokens, completionTokens, totalTokens } = openAIResult.usage;

    await transcriptionRef.set(
      {
        formattedText,
        formattedTextOriginal: formattedText,
        formattingVersion: 1,
        formattingSettings: settings,
        formattingPrompt: {
          id: selectedPrompt.id,
          name: selectedPrompt.name,
        },
        formattedAt: new Date().toISOString(),
        formattedBy: profile.uid,
        formattingUsage: {
          openaiModel: process.env.OPENAI_FORMAT_MODEL || "gpt-4.1",
          promptTokens,
          completionTokens,
          totalTokens,
          capturedAt: new Date().toISOString(),
        },
        formattingValidation: {
          rulesApplied: validation.rulesApplied,
          warnings: validation.warnings,
          validatorVersion: "medical-post-validator-v1",
          validatedAt: new Date().toISOString(),
        },
      },
      { merge: true }
    );

    await writeAuditLog({
      action: "formatting.generate",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId,
      target: {
        type: "transcription",
        id: transcriptionId,
        label: typeof transcription.fileName === "string" ? transcription.fileName : transcriptionId,
      },
      metadata: {
        promptId: selectedPrompt.id,
        promptName: selectedPrompt.name,
        settings,
        validation: {
          rulesApplied: validation.rulesApplied,
          warnings: validation.warnings,
        },
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
        },
        formattingVersion: 1,
      },
    });

    await adminDb
      .collection("tenants")
      .doc(tenantId)
      .set(
        {
          usage: {
            openaiTokens: usedOpenAITokens + totalTokens,
            openaiPromptTokens:
              (typeof tenantData?.usage?.openaiPromptTokens === "number"
                ? tenantData.usage.openaiPromptTokens
                : 0) + promptTokens,
            openaiCompletionTokens:
              (typeof tenantData?.usage?.openaiCompletionTokens === "number"
                ? tenantData.usage.openaiCompletionTokens
                : 0) + completionTokens,
            openaiCalls:
              (typeof tenantData?.usage?.openaiCalls === "number"
                ? tenantData.usage.openaiCalls
                : 0) + 1,
          },
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

    if (maxOpenAITokens !== null) {
      await notifyCompanyLimitIfNeeded({
        tenantId,
        tenantData: tenantData as Record<string, unknown>,
        feature: "openaiTokens",
        currentValue: usedOpenAITokens + totalTokens,
        limitValue: maxOpenAITokens,
        actorName: profile.name || profile.email,
        actorEmail: profile.email,
        eventLabel: "Formatting token usage updated",
      });
    }

    return NextResponse.json({
      message: "Text formatted successfully",
      transcription: {
        id: transcriptionId,
        formattedText,
        formattingPrompt: {
          id: selectedPrompt.id,
          name: selectedPrompt.name,
        },
      },
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
      },
      validation: {
        rulesApplied: validation.rulesApplied,
        warnings: validation.warnings,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Format transcription error:", error);
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to format transcription") },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);

    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!hasPageAccess(profile.role, profile.permissions, "formating")) {
      return NextResponse.json(
        { error: "You do not have access to formatting." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const transcriptionId =
      typeof body.transcriptionId === "string" ? body.transcriptionId.trim() : "";
    const action =
      body.action === "revert-original"
        ? "revert-original"
        : body.action === "train-template"
        ? "train-template"
        : "save-edit";
    const incomingFormattedText =
      typeof body.formattedText === "string" ? body.formattedText : "";
    const incomingFormattedHtml =
      typeof body.formattedHtml === "string" ? body.formattedHtml : null;
    const promptId = typeof body.promptId === "string" ? body.promptId.trim() : "";
    const changedThingsRaw =
      typeof body.changedThings === "string" ? body.changedThings : "";
    const changedThings = changedThingsRaw.trim();

    if (!transcriptionId) {
      return NextResponse.json(
        { error: "transcriptionId is required" },
        { status: 400 }
      );
    }

    const transcriptionRef = adminDb.collection("transcriptions").doc(transcriptionId);
    const transcriptionDoc = await transcriptionRef.get();

    if (!transcriptionDoc.exists) {
      return NextResponse.json({ error: "Transcription not found" }, { status: 404 });
    }

    const transcription = transcriptionDoc.data() || {};
    const tenantId =
      profile.role === "SUPERADMIN"
        ? typeof body.tenantId === "string"
          ? body.tenantId
          : transcription.tenantId
        : profile.tenantId;

    if (!tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    if (transcription.tenantId !== tenantId && profile.role !== "SUPERADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const currentFormattedText =
      typeof transcription.formattedText === "string" ? transcription.formattedText : "";
    if (!currentFormattedText) {
      return NextResponse.json(
        { error: "This transcription has no formatted output to edit." },
        { status: 400 }
      );
    }

    const originalFormattedText =
      typeof transcription.formattedTextOriginal === "string" && transcription.formattedTextOriginal
        ? transcription.formattedTextOriginal
        : currentFormattedText;

    const nextFormattedText =
      action === "revert-original"
        ? originalFormattedText
        : incomingFormattedText.replace(/\r\n/g, "\n").trim();

    if (!nextFormattedText) {
      return NextResponse.json(
        { error: "formattedText is required" },
        { status: 400 }
      );
    }

    if (nextFormattedText.length > MAX_FORMAT_INPUT_TEXT_LENGTH) {
      return NextResponse.json(
        { error: `formattedText exceeds ${MAX_FORMAT_INPUT_TEXT_LENGTH} characters` },
        { status: 400 }
      );
    }

    if (action === "train-template") {
      if (!promptId) {
        return NextResponse.json(
          { error: "promptId is required for train-template action" },
          { status: 400 }
        );
      }

      if (changedThings.length > MAX_TRAINING_NOTE_LENGTH) {
        return NextResponse.json(
          { error: `changedThings exceeds ${MAX_TRAINING_NOTE_LENGTH} characters` },
          { status: 400 }
        );
      }

      const tenantRef = adminDb.collection("tenants").doc(tenantId);
      const tenantDoc = await tenantRef.get();
      if (!tenantDoc.exists) {
        return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
      }

      const tenantData = tenantDoc.data() || {};
      const prompts = normalizeTenantPrompts(tenantData as Record<string, unknown>);
      const targetPromptIndex = prompts.findIndex((item) => item.id === promptId);
      if (targetPromptIndex < 0) {
        return NextResponse.json(
          { error: "Selected template prompt not found" },
          { status: 404 }
        );
      }

      const targetPrompt = prompts[targetPromptIndex];
      const firstFormattedReport =
        typeof transcription.formattedTextOriginal === "string" && transcription.formattedTextOriginal.trim()
          ? transcription.formattedTextOriginal.trim()
          : currentFormattedText.trim();
      const rawTranscription =
        typeof transcription.text === "string" ? transcription.text.trim() : "";

      const maxOpenAITokens =
        typeof tenantData?.limits?.maxOpenAITokens === "number"
          ? tenantData.limits.maxOpenAITokens
          : null;
      const usedOpenAITokens =
        typeof tenantData?.usage?.openaiTokens === "number"
          ? tenantData.usage.openaiTokens
          : 0;

      if (maxOpenAITokens !== null && usedOpenAITokens >= maxOpenAITokens) {
        return NextResponse.json(
          {
            error:
              "OpenAI token limit reached for this company. Ask superadmin to increase the token limit.",
          },
          { status: 403 }
        );
      }

      const trainingResult = await trainTemplatePromptWithOpenAI({
        currentPromptRules: targetPrompt.prompt,
        rawTranscription,
        firstFormattedReport,
        editedReport: nextFormattedText,
        changedThings,
      });

      const updatedPrompts = [...prompts];
      updatedPrompts[targetPromptIndex] = {
        ...targetPrompt,
        prompt: trainingResult.updatedPromptRules,
        updatedAt: new Date().toISOString(),
        updatedBy: profile.uid,
      };

      const defaultPromptIdRaw =
        typeof tenantData.formattingDefaultPromptId === "string"
          ? tenantData.formattingDefaultPromptId
          : "";
      const defaultPromptId =
        defaultPromptIdRaw && updatedPrompts.some((item) => item.id === defaultPromptIdRaw)
          ? defaultPromptIdRaw
          : updatedPrompts[0]?.id || null;
      const defaultPrompt =
        updatedPrompts.find((item) => item.id === defaultPromptId) || null;

      await tenantRef.set(
        {
          formattingPrompts: updatedPrompts,
          formattingDefaultPromptId: defaultPromptId,
          formattingPrompt: defaultPrompt?.prompt || null,
          formattingPromptCreatedAt: defaultPrompt?.createdAt || null,
          formattingPromptCreatedBy: defaultPrompt?.createdBy || null,
          formattingPromptUpdatedAt: defaultPrompt?.updatedAt || null,
          formattingPromptUpdatedBy: defaultPrompt?.updatedBy || null,
          usage: {
            openaiTokens: usedOpenAITokens + trainingResult.usage.totalTokens,
            openaiPromptTokens:
              (typeof tenantData?.usage?.openaiPromptTokens === "number"
                ? tenantData.usage.openaiPromptTokens
                : 0) + trainingResult.usage.promptTokens,
            openaiCompletionTokens:
              (typeof tenantData?.usage?.openaiCompletionTokens === "number"
                ? tenantData.usage.openaiCompletionTokens
                : 0) + trainingResult.usage.completionTokens,
            openaiCalls:
              (typeof tenantData?.usage?.openaiCalls === "number"
                ? tenantData.usage.openaiCalls
                : 0) + 1,
          },
        },
        { merge: true }
      );

      await adminDb.collection("formattingPromptVersions").add({
        tenantId,
        promptId: targetPrompt.id,
        promptName: targetPrompt.name,
        previousPrompt: targetPrompt.prompt,
        updatedPrompt: trainingResult.updatedPromptRules,
        changeSummary: trainingResult.changeSummary,
        appliedGuidelines: trainingResult.appliedGuidelines,
        changedThings,
        transcriptionId,
        firstFormattedReport,
        editedReport: nextFormattedText,
        actorId: profile.uid,
        actorEmail: profile.email || null,
        actorName: profile.name || null,
        usage: trainingResult.usage,
        createdAt: new Date().toISOString(),
      });

      await writeAuditLog({
        action: "formatting.template_train",
        actor: {
          id: profile.uid,
          email: profile.email,
          name: profile.name,
          role: profile.role,
        },
        tenantId,
        target: {
          type: "formatting_prompt",
          id: targetPrompt.id,
          label: targetPrompt.name,
        },
        metadata: {
          transcriptionId,
          changeSummary: trainingResult.changeSummary,
          appliedGuidelines: trainingResult.appliedGuidelines,
          changedThings,
          usage: trainingResult.usage,
        },
      });

      return NextResponse.json({
        message: "Template trained and updated successfully",
        prompt: {
          id: targetPrompt.id,
          name: targetPrompt.name,
          prompt: trainingResult.updatedPromptRules,
          updatedAt: updatedPrompts[targetPromptIndex].updatedAt,
          updatedBy: profile.uid,
        },
        training: {
          changeSummary: trainingResult.changeSummary,
          appliedGuidelines: trainingResult.appliedGuidelines,
          usage: trainingResult.usage,
        },
      });
    }

    const currentVersion =
      typeof transcription.formattingVersion === "number" && transcription.formattingVersion > 0
        ? Math.floor(transcription.formattingVersion)
        : 1;
    const nextVersion = nextFormattedText === currentFormattedText ? currentVersion : currentVersion + 1;

    await transcriptionRef.set(
      {
        formattedText: nextFormattedText,
        formattedHtml:
          action === "save-edit"
            ? incomingFormattedHtml
            : null,
        formattedTextOriginal: originalFormattedText,
        formattingVersion: nextVersion,
        formattingLastAction:
          action === "revert-original" ? "revert-original" : "manual-edit",
        formattedEditedAt: new Date().toISOString(),
        formattedEditedBy: profile.uid,
      },
      { merge: true }
    );

    await writeAuditLog({
      action:
        action === "revert-original"
          ? "formatting.revert_original"
          : "formatting.edit",
      actor: {
        id: profile.uid,
        email: profile.email,
        name: profile.name,
        role: profile.role,
      },
      tenantId,
      target: {
        type: "transcription",
        id: transcriptionId,
        label: typeof transcription.fileName === "string" ? transcription.fileName : transcriptionId,
      },
      metadata: {
        previousFormattedText: currentFormattedText,
        nextFormattedText,
        previousLength: currentFormattedText.length,
        nextLength: nextFormattedText.length,
        fromVersion: currentVersion,
        toVersion: nextVersion,
      },
    });

    return NextResponse.json({
      message:
        action === "revert-original"
          ? "Formatted text reverted to original"
          : "Formatted text saved",
      transcription: {
        id: transcriptionId,
        formattedText: nextFormattedText,
        formattingVersion: nextVersion,
        formattedTextOriginal: originalFormattedText,
      },
    });
  } catch (error: unknown) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Save formatted text error:", error);
    return NextResponse.json(
      { error: getErrorMessage(error, "Failed to save formatted text") },
      { status: 500 }
    );
  }
}
