"use client";

import Navbar from "@/components/Navbar";
import PlainTextEditor from "@/components/ui/PlainTextEditor";
import RichTextEditor from "@/components/ui/RichTextEditor";
import { useAuth } from "@/lib/auth-context";
import { hasFeatureAccess, hasPageAccess } from "@/lib/permissions";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Clipboard,
  Download,
  FileText,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
} from "lucide-react";

interface Transcription {
  id: string;
  fileName: string;
  text: string;
  sendForFormatting?: boolean;
  formattedText?: string | null;
  formattedTextOriginal?: string | null;
  formattingVersion?: number | null;
  formattedAt?: string | null;
  formattingPrompt?: {
    id: string | null;
    name: string | null;
  } | null;
  createdAt: string;
  user: {
    name: string;
    email: string;
  };
}

type LatestPromptVersionMeta = {
  versionId: string;
  createdAt: string;
  actorName: string | null;
  actorEmail: string | null;
};

type FormatSettings = {
  outputType: "report" | "plain";
  tone: "professional" | "neutral" | "concise";
  includeTitle: boolean;
  strictGrammar: boolean;
};

type NamedPrompt = {
  id: string;
  name: string;
  prompt: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
};

type ListFilter = "all" | "pending" | "formatted";

type AuditLog = {
  id: string;
  action: string;
  createdAt: string;
  actor?: {
    id: string;
    name: string | null;
    email: string | null;
    role: "SUPERADMIN" | "ADMIN" | "USER";
  } | null;
  metadata?: Record<string, unknown> | null;
};

const FORMATTING_PAGE_SIZE = 12;

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");

const textToEditableHtml = (value: string) => {
  if (!value.trim()) return "";
  return escapeHtml(value).replace(/\n/g, "<br>");
};

const htmlToPlainText = (value: string) => {
  if (typeof window === "undefined") return value;

  const BLOCK_TAGS = new Set([
    "address",
    "article",
    "aside",
    "blockquote",
    "div",
    "dl",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "tbody",
    "td",
    "th",
    "thead",
    "tr",
    "ul",
  ]);

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || "";
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return "";
    }

    const element = node as HTMLElement;
    const tag = element.tagName.toLowerCase();

    if (tag === "br") {
      return "\n";
    }

    let result = "";
    element.childNodes.forEach((child) => {
      result += walk(child);
    });

    if (tag === "li") {
      result = `- ${result}`;
    }

    if (BLOCK_TAGS.has(tag) && !result.endsWith("\n")) {
      result += "\n";
    }

    return result;
  };

  const temp = document.createElement("div");
  temp.innerHTML = value;
  let plainText = "";
  temp.childNodes.forEach((child) => {
    plainText += walk(child);
  });

  return plainText
    .replace(/\u00a0/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
};

export default function FormatingPage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [prompts, setPrompts] = useState<NamedPrompt[]>([]);
  const [defaultPromptId, setDefaultPromptId] = useState("");
  const [promptByTranscriptionId, setPromptByTranscriptionId] = useState<Record<string, string>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [promptDrafts, setPromptDrafts] = useState<NamedPrompt[]>([]);
  const [defaultDraftPromptId, setDefaultDraftPromptId] = useState("");
  const [latestPromptVersions, setLatestPromptVersions] = useState<
    Record<string, LatestPromptVersionMeta>
  >({});

  const [transcriptions, setTranscriptions] = useState<Transcription[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loadingData, setLoadingData] = useState(true);

  const [savingSettings, setSavingSettings] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [search, setSearch] = useState("");
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [settings, setSettings] = useState<FormatSettings>({
    outputType: "report",
    tone: "professional",
    includeTitle: true,
    strictGrammar: true,
  });

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pipelineInfo, setPipelineInfo] = useState<{
    rulesApplied: string[];
    warnings: string[];
    usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  } | null>(null);
  const [showRichEditor, setShowRichEditor] = useState(false);
  const [richEditorHtmlById, setRichEditorHtmlById] = useState<Record<string, string>>({});
  const [showEditorAudit, setShowEditorAudit] = useState(false);
  const [editorAuditLogs, setEditorAuditLogs] = useState<AuditLog[]>([]);
  const [loadingEditorAudit, setLoadingEditorAudit] = useState(false);
  const [savingRichEdit, setSavingRichEdit] = useState(false);
  const [revertingToOriginal, setRevertingToOriginal] = useState(false);
  const [showTrainModal, setShowTrainModal] = useState(false);
  const [trainingChangesNotes, setTrainingChangesNotes] = useState("");
  const [trainingTemplate, setTrainingTemplate] = useState(false);
  const [requestedTranscriptionId, setRequestedTranscriptionId] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const value = new URLSearchParams(window.location.search).get("transcriptionId") || "";
    setRequestedTranscriptionId(value.trim());
  }, []);

  const fetchAll = useCallback(async () => {
    if (!user) return;

    setLoadingData(true);
    setError("");

    try {
      const token = await user.getIdToken();

      const cfgPromise = fetch("/api/formating", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

      const fetchAllTranscriptions = async () => {
        const combined: Transcription[] = [];
        let cursor: string | null = null;
        let hasMore = true;
        let pagesFetched = 0;

        while (hasMore && pagesFetched < 100) {
          const params = new URLSearchParams();
          params.set("limit", "300");
          if (cursor) {
            params.set("cursor", cursor);
          }

          const response = await fetch(`/api/transcribe?${params.toString()}`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          });

          const payload = await response.json().catch(() => ({}));
          if (!response.ok) {
            throw new Error(payload.error || "Failed to load transcriptions");
          }

          const pageItems = Array.isArray(payload.transcriptions)
            ? (payload.transcriptions as Transcription[])
            : [];

          combined.push(...pageItems);
          hasMore = payload.hasMore === true;
          cursor = typeof payload.nextCursor === "string" ? payload.nextCursor : null;

          if (hasMore && !cursor) {
            hasMore = false;
          }

          pagesFetched += 1;
        }

        return combined;
      };

      const [cfgRes, allTranscriptions] = await Promise.all([
        cfgPromise,
        fetchAllTranscriptions(),
      ]);

      const cfg = await cfgRes.json().catch(() => ({}));

      if (!cfgRes.ok) {
        throw new Error(cfg.error || "Failed to load formatting settings");
      }
      const rawItems = allTranscriptions;
      const items = rawItems.filter((item) => item.sendForFormatting !== false);
      const loadedPrompts: NamedPrompt[] = Array.isArray(cfg.prompts) ? cfg.prompts : [];
      const defaultPromptId =
        typeof cfg.defaultPromptId === "string" ? cfg.defaultPromptId : "";
      const resolvedDefaultPromptId =
        defaultPromptId && loadedPrompts.some((item) => item.id === defaultPromptId)
          ? defaultPromptId
          : loadedPrompts[0]?.id || "";

      setPrompts(loadedPrompts);
      setLatestPromptVersions(
        cfg?.latestPromptVersions && typeof cfg.latestPromptVersions === "object"
          ? (cfg.latestPromptVersions as Record<string, LatestPromptVersionMeta>)
          : {}
      );
      setDefaultPromptId((prev) => {
        if (prev && loadedPrompts.some((item) => item.id === prev)) {
          return prev;
        }
        return resolvedDefaultPromptId;
      });
      setTranscriptions(items);
      setPromptByTranscriptionId((prev) => {
        const validPromptIds = new Set(loadedPrompts.map((item) => item.id));
        const next: Record<string, string> = {};

        for (const item of items) {
          const current = prev[item.id];
          if (current && validPromptIds.has(current)) {
            next[item.id] = current;
          } else if (resolvedDefaultPromptId) {
            next[item.id] = resolvedDefaultPromptId;
          }
        }

        return next;
      });

      if (items.length > 0) {
        setSelectedId((prev) => prev || items[0].id);
      }
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Failed to load data"));
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }

    if (!hasPageAccess(profile.role, profile.permissions, "formating")) {
      router.replace("/dashboard");
      return;
    }

    void fetchAll();
  }, [fetchAll, loading, profile, router, user]);

  const filteredTranscriptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transcriptions.filter((t) => {
      if (listFilter === "pending" && t.formattedText) return false;
      if (listFilter === "formatted" && !t.formattedText) return false;
      if (!q) return true;
      return (
        t.fileName.toLowerCase().includes(q) ||
        (t.user.name || "").toLowerCase().includes(q) ||
        (t.user.email || "").toLowerCase().includes(q)
      );
    });
  }, [listFilter, search, transcriptions]);

  const totalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredTranscriptions.length / FORMATTING_PAGE_SIZE));
  }, [filteredTranscriptions.length]);

  const paginatedTranscriptions = useMemo(() => {
    const start = (currentPage - 1) * FORMATTING_PAGE_SIZE;
    return filteredTranscriptions.slice(start, start + FORMATTING_PAGE_SIZE);
  }, [filteredTranscriptions, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, listFilter]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  useEffect(() => {
    if (!requestedTranscriptionId) return;
    if (!transcriptions.some((item) => item.id === requestedTranscriptionId)) return;
    setSelectedId(requestedTranscriptionId);
  }, [requestedTranscriptionId, transcriptions]);

  const stats = useMemo(() => {
    const total = transcriptions.length;
    const formatted = transcriptions.filter((t) => !!t.formattedText).length;
    return { total, formatted, pending: total - formatted };
  }, [transcriptions]);

  const selected = useMemo(
    () =>
      filteredTranscriptions.find((t) => t.id === selectedId) ||
      transcriptions.find((t) => t.id === selectedId) ||
      null,
    [filteredTranscriptions, selectedId, transcriptions]
  );

  const activeSelectedPromptId = selected?.id
    ? promptByTranscriptionId[selected.id] || defaultPromptId || ""
    : defaultPromptId || "";

  const selectedPrompt = useMemo(
    () => prompts.find((item) => item.id === activeSelectedPromptId) || null,
    [activeSelectedPromptId, prompts]
  );

  const isSelectedLocked = !!selected?.formattedText;
  const selectedRichHtml = useMemo(() => {
    if (!selected?.id || !selected.formattedText) return "";
    const existing = richEditorHtmlById[selected.id];
    return typeof existing === "string"
      ? existing
      : textToEditableHtml(selected.formattedText);
  }, [richEditorHtmlById, selected]);

  const selectedFormattedPreviewText = useMemo(() => {
    if (!selected?.formattedText) return "";
    if (selectedRichHtml) {
      return htmlToPlainText(selectedRichHtml);
    }
    return selected.formattedText;
  }, [selected, selectedRichHtml]);

  const canOpenSettings = profile
    ? hasFeatureAccess(
        profile.role,
        profile.permissions,
        "formatingOpenSettings"
      )
    : false;

  const canGenerateFinalFormat = profile
    ? hasFeatureAccess(
        profile.role,
        profile.permissions,
        "formatingGenerateFinalFormat"
      )
    : false;

  const saveSettings = async () => {
    if (!user) return;
    if (!canOpenSettings) {
      setError("You do not have permission to edit formatting settings.");
      return;
    }

    const nameSet = new Set<string>();
    for (const item of promptDrafts) {
      const name = item.name.trim();
      const prompt = item.prompt.trim();

      if (!name || !prompt) {
        setError("Each prompt needs both a name and instructions.");
        return;
      }

      const key = name.toLowerCase();
      if (nameSet.has(key)) {
        setError("Prompt names must be unique.");
        return;
      }

      nameSet.add(key);
    }

    const resolvedDefaultId =
      defaultDraftPromptId && promptDrafts.some((item) => item.id === defaultDraftPromptId)
        ? defaultDraftPromptId
        : promptDrafts[0]?.id || "";

    if (!resolvedDefaultId) {
      setError("Select a default prompt.");
      return;
    }

    setSavingSettings(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/formating", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompts: promptDrafts.map((item) => ({
            id: item.id,
            name: item.name.trim(),
            prompt: item.prompt.trim(),
          })),
          defaultPromptId: resolvedDefaultId,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to save prompt");
      }

      setSuccess("Formatting prompts saved for this company.");
      await fetchAll();
      setShowSettings(false);
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Failed to save prompt"));
    } finally {
      setSavingSettings(false);
    }
  };

  const openSettingsModal = () => {
    const drafts = prompts.map((item) => ({ ...item }));
    setPromptDrafts(drafts);
    setDefaultDraftPromptId(
      activeSelectedPromptId && drafts.some((item) => item.id === activeSelectedPromptId)
        ? activeSelectedPromptId
        : drafts[0]?.id || ""
    );
    setShowSettings(true);
  };

  const handleFormat = async () => {
    if (!user || !selectedId) return;
    if (!canGenerateFinalFormat) {
      setError("You do not have permission to generate final format.");
      return;
    }
    if (!activeSelectedPromptId) {
      setError("Select a prompt by name before formatting.");
      return;
    }
    if (isSelectedLocked) {
      setError("This transcription is already formatted and locked. Retry is not allowed.");
      return;
    }

    setFormatting(true);
    setError("");
    setSuccess("");
    setPipelineInfo(null);

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/formating", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          transcriptionId: selectedId,
          promptId: activeSelectedPromptId,
          settings,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to format transcription");
      }

      const formattedText = data?.transcription?.formattedText || null;
      if (formattedText) {
        setTranscriptions((prev) =>
          prev.map((t) =>
            t.id === selectedId
              ? {
                  ...t,
                  formattedText,
                  formattedAt: new Date().toISOString(),
                }
              : t
          )
        );
        setRichEditorHtmlById((prev) => ({
          ...prev,
          [selectedId]: textToEditableHtml(formattedText),
        }));
      }

      setPipelineInfo({
        rulesApplied: Array.isArray(data?.validation?.rulesApplied)
          ? data.validation.rulesApplied
          : [],
        warnings: Array.isArray(data?.validation?.warnings)
          ? data.validation.warnings
          : [],
        usage:
          typeof data?.usage?.totalTokens === "number"
            ? {
                promptTokens: data.usage.promptTokens || 0,
                completionTokens: data.usage.completionTokens || 0,
                totalTokens: data.usage.totalTokens || 0,
              }
            : undefined,
      });

      setSuccess("Transcription formatted successfully.");
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Failed to format transcription"));
    } finally {
      setFormatting(false);
    }
  };

  const copyFormatted = async () => {
    if (!selected?.formattedText) return;

    const currentHtml = selectedRichHtml;
    const plainText = currentHtml
      ? htmlToPlainText(currentHtml)
      : selected.formattedText;

    const clipboardWithFormattingSupported =
      typeof window !== "undefined" &&
      "ClipboardItem" in window &&
      !!navigator.clipboard?.write;

    if (clipboardWithFormattingSupported && currentHtml) {
      const item = new ClipboardItem({
        "text/plain": new Blob([plainText], { type: "text/plain" }),
        "text/html": new Blob([currentHtml], { type: "text/html" }),
      });
      await navigator.clipboard.write([item]);
    } else {
      await navigator.clipboard.writeText(plainText);
    }

    setSuccess("Formatted text copied to clipboard.");
  };

  const downloadFormatted = () => {
    if (!selected?.formattedText) return;
    const plainText = selectedRichHtml
      ? htmlToPlainText(selectedRichHtml)
      : selected.formattedText;
    const blob = new Blob([plainText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selected.fileName || "formatted"}-formatted.txt`;
    a.click();
    URL.revokeObjectURL(url);
    setSuccess("Formatted text downloaded.");
  };

  const copyOriginal = async () => {
    if (!selected?.text) return;
    await navigator.clipboard.writeText(selected.text);
    setSuccess("Original text copied to clipboard.");
  };

  const openRichEditor = () => {
    if (!selected?.id || !selected.formattedText) return;
    setRichEditorHtmlById((prev) => {
      if (prev[selected.id]) return prev;
      return {
        ...prev,
        [selected.id]: textToEditableHtml(selected.formattedText || ""),
      };
    });
    setShowEditorAudit(false);
    setEditorAuditLogs([]);
    setShowTrainModal(false);
    setTrainingChangesNotes("");
    setShowRichEditor(true);
  };

  const trainTemplateFromCurrentEdits = async () => {
    if (!user || !selected?.id || !selected.formattedText) return;
    const trainingPromptId =
      selected.formattingPrompt?.id && selected.formattingPrompt.id.trim()
        ? selected.formattingPrompt.id.trim()
        : "";
    if (!trainingPromptId) {
      setError(
        "This report is missing the original formatting template reference. Please regenerate format once and try training again."
      );
      return;
    }

    const html =
      richEditorHtmlById[selected.id] ?? textToEditableHtml(selected.formattedText || "");
    const editedPlainText = htmlToPlainText(html);

    if (!editedPlainText.trim()) {
      setError("Edited formatted report is empty. Add content before training.");
      return;
    }

    setTrainingTemplate(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/formating", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "train-template",
          transcriptionId: selected.id,
          promptId: trainingPromptId,
          formattedText: editedPlainText,
          changedThings: trainingChangesNotes,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to train template");
      }

      await fetchAll();
      setShowTrainModal(false);
      setTrainingChangesNotes("");

      const summary =
        typeof data?.training?.changeSummary === "string" && data.training.changeSummary.trim()
          ? ` Summary: ${data.training.changeSummary.trim()}`
          : "";
      setSuccess(`Template trained and updated successfully.${summary}`);
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Failed to train template"));
    } finally {
      setTrainingTemplate(false);
    }
  };

  const revertPromptToPreviousVersion = async (promptId: string) => {
    if (!user) return;
    setSavingSettings(true);
    setError("");
    setSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/formating", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "revert-last-prompt-version",
          promptId,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to revert prompt version");
      }

      setSuccess("Prompt reverted to previous version.");
      await fetchAll();
      setShowSettings(false);
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Failed to revert prompt version"));
    } finally {
      setSavingSettings(false);
    }
  };

  const applyRichEditsToState = async () => {
    if (!user || !selected?.id || !selected.formattedText) return;
    const html = richEditorHtmlById[selected.id];
    if (typeof html !== "string") return;

    const plainText = htmlToPlainText(html);
    setSavingRichEdit(true);
    setError("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/formating", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "save-edit",
          transcriptionId: selected.id,
          formattedText: plainText,
          formattedHtml: html,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to save formatted edits");
      }

      setTranscriptions((prev) =>
        prev.map((item) =>
          item.id === selected.id
            ? {
                ...item,
                formattedText: data?.transcription?.formattedText || plainText,
                formattedTextOriginal:
                  data?.transcription?.formattedTextOriginal || item.formattedTextOriginal,
                formattingVersion:
                  typeof data?.transcription?.formattingVersion === "number"
                    ? data.transcription.formattingVersion
                    : item.formattingVersion,
              }
            : item
        )
      );
      setSuccess("Rich-text edits saved and audited.");
      if (showEditorAudit) {
        await fetchEditorAudit();
      }
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Failed to save formatted edits"));
    } finally {
      setSavingRichEdit(false);
    }
  };

  const fetchEditorAudit = async () => {
    if (!user || !selected?.id) return;

    setLoadingEditorAudit(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/audit?targetId=${encodeURIComponent(selected.id)}&limit=200`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch audit history");
      }

      const allLogs = Array.isArray(data.logs) ? data.logs : [];
      const formattingLogs = allLogs.filter((log: AuditLog) =>
        typeof log.action === "string" &&
        (log.action === "formatting.generate" ||
          log.action === "formatting.edit" ||
          log.action === "formatting.revert_original")
      );

      setEditorAuditLogs(formattingLogs);
      setShowEditorAudit(true);
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Failed to fetch audit history"));
    } finally {
      setLoadingEditorAudit(false);
    }
  };

  const revertToOriginalFormatted = async () => {
    if (!user || !selected?.id || !selected.formattedText) return;

    setRevertingToOriginal(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/formating", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "revert-original",
          transcriptionId: selected.id,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to revert to original");
      }

      const revertedText = data?.transcription?.formattedText || "";
      setTranscriptions((prev) =>
        prev.map((item) =>
          item.id === selected.id
            ? {
                ...item,
                formattedText: revertedText,
                formattedTextOriginal:
                  data?.transcription?.formattedTextOriginal || item.formattedTextOriginal,
                formattingVersion:
                  typeof data?.transcription?.formattingVersion === "number"
                    ? data.transcription.formattingVersion
                    : item.formattingVersion,
              }
            : item
        )
      );
      setRichEditorHtmlById((prev) => ({
        ...prev,
        [selected.id]: textToEditableHtml(revertedText),
      }));
      setSuccess("Formatted text reverted to original and audited.");
      if (showEditorAudit) {
        await fetchEditorAudit();
      }
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Failed to revert to original"));
    } finally {
      setRevertingToOriginal(false);
    }
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="animate-pulse text-slate-700 text-xl">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-slate-900 marketing-dashboard-theme formating-page-theme pt-24">
      <Navbar />

      <main className="max-w-7xl mx-auto p-4 sm:p-8 space-y-5 sm:space-y-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">Formatting Studio</p>
              <h1 className="text-2xl sm:text-3xl font-bold mt-1 inline-flex items-center gap-2"><FileText className="h-7 w-7 text-emerald-500" />Formating</h1>
              <p className="text-slate-400 mt-2 text-sm sm:text-base">
                New workflow: open a transcript card, review side-by-side, then generate final locked output.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <button
                onClick={fetchAll}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Data
              </button>
              <button
                onClick={openSettingsModal}
                disabled={!canOpenSettings}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-neutral-900 hover:bg-neutral-800 text-white"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Open Settings
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-xs text-slate-500">Total Library</p>
              <p className="text-xl font-semibold mt-1">{stats.total}</p>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-amber-600/10 p-3">
              <p className="text-xs text-amber-200/75">Ready To Format</p>
              <p className="text-xl font-semibold text-amber-300 mt-1">{stats.pending}</p>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-600/10 p-3">
              <p className="text-xs text-emerald-200/75">Locked Outputs</p>
              <p className="text-xl font-semibold text-emerald-300 mt-1">{stats.formatted}</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-2">
            <div className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-xs">
              <span className="text-slate-400">Step 1</span>
              <p className="text-slate-200 mt-0.5">Raw text input</p>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-xs">
              <span className="text-slate-400">Step 2</span>
              <p className="text-slate-200 mt-0.5">Medical Formatter Agent</p>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-xs">
              <span className="text-slate-400">Step 3</span>
              <p className="text-slate-200 mt-0.5">Post-validation (regex / rules)</p>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-xs">
              <span className="text-slate-400">Step 4</span>
              <p className="text-slate-200 mt-0.5">Final report (locked)</p>
            </div>
          </div>

          <p className="text-xs text-slate-500 mt-4">
            Prompts configured: {prompts.length}
            {selectedPrompt?.name ? ` · Selected: ${selectedPrompt.name}` : " · No prompt selected"}
            {selectedPrompt?.updatedAt
              ? ` · Updated: ${new Date(selectedPrompt.updatedAt).toLocaleString()}`
              : ""}
          </p>
        </section>

        {error && (
          <div className="p-3 rounded-lg bg-red-900/40 border border-red-500/40 text-red-300 text-sm">
            {error}
          </div>
        )}

        <section className="rounded-2xl border border-amber-500/30 bg-amber-600/10 p-4 sm:p-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-amber-200 mb-2">
            Critical Documentation & Safety Notes
          </h3>
          <ul className="text-sm text-amber-100/90 space-y-1.5 list-disc pl-5">
            <li>AI can make mistakes. Every formatted report must be reviewed by a qualified human before use.</li>
            <li>Never treat AI output as final diagnosis or medical advice without clinical verification.</li>
            <li>Check medications, dosages, dates, names, and units against the original transcript.</li>
            <li>If output contains unclear terms (for example: inaudible/unclear), mark and manually correct them.</li>
            <li>Store and share reports only under your organization’s privacy/compliance policies.</li>
          </ul>
        </section>

        {pipelineInfo && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">
              Pipeline Result Details
            </h3>

            {pipelineInfo.usage && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-2.5">
                  Prompt Tokens: {pipelineInfo.usage.promptTokens}
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-2.5">
                  Completion Tokens: {pipelineInfo.usage.completionTokens}
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-2.5">
                  Total Tokens: {pipelineInfo.usage.totalTokens}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs text-slate-400 mb-1">Post-validation rules applied</p>
              {pipelineInfo.rulesApplied.length > 0 ? (
                <ul className="text-sm text-slate-200 list-disc pl-5 space-y-1">
                  {pipelineInfo.rulesApplied.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">No normalization rule was needed.</p>
              )}
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-1">Warnings</p>
              {pipelineInfo.warnings.length > 0 ? (
                <ul className="text-sm text-amber-200 list-disc pl-5 space-y-1">
                  {pipelineInfo.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-emerald-300">No validator warnings for this output.</p>
              )}
            </div>
          </section>
        )}
        {success && (
          <div className="p-3 rounded-lg bg-emerald-900/40 border border-emerald-500/40 text-emerald-300 text-sm">
            {success}
          </div>
        )}

        <section className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="font-semibold">Transcript Library</h3>
              <span className="text-[11px] text-slate-500">{filteredTranscriptions.length} shown</span>
            </div>

            <div className="flex flex-wrap gap-2 mb-3">
              <button
                onClick={() => setListFilter("all")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  listFilter === "all"
                    ? "bg-slate-700 text-white border-slate-600"
                    : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
                }`}
              >
                All
              </button>
              <button
                onClick={() => setListFilter("pending")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  listFilter === "pending"
                    ? "bg-amber-600/30 text-amber-200 border-amber-500/40"
                    : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
                }`}
              >
                Ready
              </button>
              <button
                onClick={() => setListFilter("formatted")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  listFilter === "formatted"
                    ? "bg-emerald-600/30 text-emerald-200 border-emerald-500/40"
                    : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
                }`}
              >
                Locked
              </button>
            </div>

            <div className="relative mb-3">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search transcript..."
                className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {loadingData ? (
              <p className="text-sm text-emerald-400">Loading transcripts...</p>
            ) : filteredTranscriptions.length === 0 ? (
              <p className="text-sm text-slate-400">No transcriptions found.</p>
            ) : (
              <>
                <p className="text-xs text-slate-500 mb-2">
                  Showing {(currentPage - 1) * FORMATTING_PAGE_SIZE + 1}-{(currentPage - 1) * FORMATTING_PAGE_SIZE + paginatedTranscriptions.length} of {filteredTranscriptions.length} filtered transcripts ({transcriptions.length} total)
                </p>
                <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
                  {paginatedTranscriptions.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedId(t.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors ${
                        t.id === selectedId
                          ? "border-emerald-500/70 bg-emerald-600/10"
                          : "border-slate-700 bg-slate-800/50 hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{t.fileName}</p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            {new Date(t.createdAt).toLocaleString()}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {t.user.name || t.user.email}
                          </p>
                        </div>
                        {t.formattedText ? (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-600/20 text-emerald-300">
                            locked
                          </span>
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-600/20 text-amber-300">
                            ready
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>

                {filteredTranscriptions.length > FORMATTING_PAGE_SIZE && (
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">Page {currentPage} of {totalPages}</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage <= 1}
                        className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed bg-slate-900 text-slate-200 hover:bg-slate-800"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage >= totalPages}
                        className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed bg-slate-900 text-slate-200 hover:bg-slate-800"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="lg:col-span-8 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
            {selected ? (
              <>
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 mb-4">
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-500">Active Transcript</p>
                    <h3 className="text-lg font-semibold mt-1 break-all">{selected.fileName}</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Owner: {selected.user.name || selected.user.email}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selected.formattedAt && (
                      <span className="text-[11px] px-2 py-1 rounded-md bg-emerald-600/20 text-emerald-300">
                        Locked at {new Date(selected.formattedAt).toLocaleString()}
                      </span>
                    )}
                    {isSelectedLocked && (
                      <span className="text-[11px] px-2 py-1 rounded-md bg-amber-600/20 text-amber-300">
                        No retry allowed
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid xl:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-700 bg-slate-800/60 p-4">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-[11px] uppercase tracking-wide text-slate-300">Original Transcript</p>
                      <button
                        onClick={copyOriginal}
                        disabled={!selected.text}
                        className="text-[11px] inline-flex items-center gap-1.5 text-slate-100 bg-slate-800 hover:bg-slate-700 disabled:bg-slate-700 disabled:text-slate-400 px-2 py-1 rounded"
                      >
                        <Clipboard className="h-3.5 w-3.5" />
                        Copy
                      </button>
                    </div>
                    <div className="max-h-[360px] overflow-y-auto pr-1">
                      <PlainTextEditor
                        value={selected.text}
                        rows={14}
                        className="max-h-[360px] overflow-y-auto"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-600/10 p-4">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-[11px] uppercase tracking-wide text-emerald-200">Formatted Output</p>
                      <div className="flex items-center gap-2 flex-wrap justify-end">
                        <button
                          onClick={openRichEditor}
                          disabled={!selected.formattedText}
                          className="text-[11px] inline-flex items-center gap-1.5 text-slate-100 bg-slate-800 hover:bg-slate-700 disabled:bg-slate-700 disabled:text-slate-400 px-2 py-1 rounded"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Open Editor
                        </button>
                        <button
                          onClick={copyFormatted}
                          disabled={!selected.formattedText}
                          className="text-[11px] inline-flex items-center gap-1.5 text-slate-100 bg-slate-800 hover:bg-slate-700 disabled:bg-slate-700 disabled:text-slate-400 px-2 py-1 rounded"
                        >
                          <Clipboard className="h-3.5 w-3.5" />
                          Copy
                        </button>
                        <button
                          onClick={downloadFormatted}
                          disabled={!selected.formattedText}
                          className="text-[11px] inline-flex items-center gap-1.5 text-slate-100 bg-slate-800 hover:bg-slate-700 disabled:bg-slate-700 disabled:text-slate-400 px-2 py-1 rounded"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </button>
                      </div>
                    </div>
                    <div className="max-h-[360px] overflow-y-auto pr-1">
                      <PlainTextEditor
                        value={selectedFormattedPreviewText}
                        placeholder="Click 'Generate Final Format' to create output."
                        rows={14}
                        className="max-h-[360px] overflow-y-auto"
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-slate-700 bg-slate-800/60 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="w-full sm:flex-1 space-y-2">
                    <p className="text-xs text-slate-400">
                      {isSelectedLocked
                        ? "This transcript is locked after one formatting run."
                        : "Select a named prompt, then generate to create and lock the formatted version."}
                    </p>
                    <select
                      value={activeSelectedPromptId}
                      onChange={(e) => {
                        if (!selected?.id) return;
                        setPromptByTranscriptionId((prev) => ({
                          ...prev,
                          [selected.id]: e.target.value,
                        }));
                      }}
                      className="w-full sm:max-w-sm bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
                    >
                      <option value="">Select prompt by name</option>
                      {prompts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    onClick={handleFormat}
                    disabled={!canGenerateFinalFormat || !activeSelectedPromptId || !selectedId || formatting || loadingData || isSelectedLocked}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors"
                  >
                    <Sparkles className="h-4 w-4" />
                    {formatting
                      ? "Generating..."
                      : isSelectedLocked
                      ? "Already Locked"
                      : "Generate Final Format"}
                  </button>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-slate-700 bg-slate-800/50 p-6 text-center">
                <p className="text-slate-300">Select a transcript card from the library to start.</p>
              </div>
            )}
          </div>
        </section>

        {showSettings && (
          <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold">Formatting Settings</h3>
                <button
                  onClick={() => setShowSettings(false)}
                  className="text-slate-400 hover:text-slate-200"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <label className="block text-sm text-slate-300">Named Prompts</label>
                  <button
                    type="button"
                    onClick={() => {
                      const id =
                        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                          ? crypto.randomUUID()
                          : `prompt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
                      setPromptDrafts((prev) => [
                        ...prev,
                        {
                          id,
                          name: "",
                          prompt: "",
                          createdAt: new Date().toISOString(),
                          updatedAt: new Date().toISOString(),
                          createdBy: profile.uid,
                          updatedBy: profile.uid,
                        },
                      ]);
                      setDefaultDraftPromptId((prev) => prev || id);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500"
                  >
                    Add Prompt
                  </button>
                </div>

                {promptDrafts.length === 0 ? (
                  <div className="rounded-lg border border-slate-700 bg-slate-800/50 p-3 text-sm text-slate-400">
                    No prompts yet. Add one or more named prompts.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {promptDrafts.map((item) => (
                      <div key={item.id} className="rounded-xl border border-slate-700 bg-slate-800/50 p-3 space-y-2">
                        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                          <input
                            value={item.name}
                            onChange={(e) =>
                              setPromptDrafts((prev) =>
                                prev.map((entry) =>
                                  entry.id === item.id
                                    ? { ...entry, name: e.target.value }
                                    : entry
                                )
                              )
                            }
                            placeholder="Prompt name (e.g., SOAP Report)"
                            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm"
                          />
                          <label className="flex items-center gap-2 text-xs text-slate-300">
                            <input
                              type="radio"
                              checked={defaultDraftPromptId === item.id}
                              onChange={() => setDefaultDraftPromptId(item.id)}
                              className="accent-emerald-500"
                            />
                            Default
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              void revertPromptToPreviousVersion(item.id);
                            }}
                            disabled={!latestPromptVersions[item.id] || savingSettings}
                            className="px-2 py-1 rounded bg-blue-900/30 text-blue-300 text-xs disabled:bg-slate-800 disabled:text-slate-500"
                          >
                            Revert Previous
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPromptDrafts((prev) => prev.filter((entry) => entry.id !== item.id));
                              setDefaultDraftPromptId((prev) => (prev === item.id ? "" : prev));
                            }}
                            className="px-2 py-1 rounded bg-red-900/30 text-red-300 text-xs"
                          >
                            Remove
                          </button>
                        </div>
                        {latestPromptVersions[item.id] && (
                          <p className="text-[11px] text-slate-500">
                            Last trained version: {new Date(latestPromptVersions[item.id].createdAt).toLocaleString()} by {latestPromptVersions[item.id].actorName || latestPromptVersions[item.id].actorEmail || "Unknown"}
                          </p>
                        )}
                        <textarea
                          value={item.prompt}
                          onChange={(e) =>
                            setPromptDrafts((prev) =>
                              prev.map((entry) =>
                                entry.id === item.id
                                  ? { ...entry, prompt: e.target.value }
                                  : entry
                              )
                            )
                          }
                          rows={5}
                          placeholder="Write formatting instructions for this named prompt..."
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Output Type</label>
                    <select
                      value={settings.outputType}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          outputType: e.target.value as "report" | "plain",
                        }))
                      }
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
                    >
                      <option value="report">Structured Report</option>
                      <option value="plain">Clean Plain Text</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Tone</label>
                    <select
                      value={settings.tone}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          tone: e.target.value as "professional" | "neutral" | "concise",
                        }))
                      }
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
                    >
                      <option value="professional">Professional</option>
                      <option value="neutral">Neutral</option>
                      <option value="concise">Concise</option>
                    </select>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-2 text-sm">
                  <label className="flex items-center gap-2 text-slate-300">
                    <input
                      type="checkbox"
                      checked={settings.includeTitle}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, includeTitle: e.target.checked }))
                      }
                      className="accent-emerald-500"
                    />
                    Include title/header
                  </label>
                  <label className="flex items-center gap-2 text-slate-300">
                    <input
                      type="checkbox"
                      checked={settings.strictGrammar}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, strictGrammar: e.target.checked }))
                      }
                      className="accent-emerald-500"
                    />
                    Strict grammar cleanup
                  </label>
                </div>
              </div>

              <div className="mt-6 flex flex-col-reverse sm:flex-row justify-end gap-3">
                <button
                  onClick={() => setShowSettings(false)}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={saveSettings}
                  disabled={savingSettings}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-sm font-semibold"
                >
                  {savingSettings ? "Saving..." : "Save Settings"}
                </button>
              </div>
            </div>
          </div>
        )}

        {showRichEditor && selected?.formattedText && (
          <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-5xl bg-slate-900 border border-slate-700 rounded-2xl p-4 sm:p-6 max-h-[90vh] overflow-hidden flex flex-col">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">Rich Text Editor</p>
                  <h3 className="text-lg font-semibold break-all">{selected.fileName}</h3>
                </div>
                <button
                  onClick={() => {
                    setShowTrainModal(false);
                    setShowRichEditor(false);
                  }}
                  className="text-slate-400 hover:text-slate-200"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 min-h-0 rounded-xl border border-emerald-500/30 bg-slate-950/60 p-3 sm:p-4 overflow-y-auto">
                <RichTextEditor
                  value={
                    richEditorHtmlById[selected.id] ??
                    textToEditableHtml(selected.formattedText || "")
                  }
                  onChange={(html) => {
                    setRichEditorHtmlById((prev) => ({
                      ...prev,
                      [selected.id]: html,
                    }));
                  }}
                />
              </div>

              <div className="mt-4 flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
                <button
                  onClick={() => setShowRichEditor(false)}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm"
                >
                  Close
                </button>
                <button
                  onClick={fetchEditorAudit}
                  disabled={loadingEditorAudit}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:bg-slate-700 text-slate-100 text-sm"
                >
                  {loadingEditorAudit ? "Loading Audit..." : "View Audit"}
                </button>
                <button
                  onClick={revertToOriginalFormatted}
                  disabled={revertingToOriginal}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:bg-slate-700 text-slate-900 text-sm font-semibold"
                >
                  {revertingToOriginal ? "Reverting..." : "Revert To Original"}
                </button>
                <button
                  onClick={copyFormatted}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm inline-flex items-center justify-center gap-2"
                >
                  <Clipboard className="h-4 w-4" />
                  Copy Current State
                </button>
                <button
                  onClick={() => {
                    setTrainingChangesNotes("");
                    setShowTrainModal(true);
                  }}
                  disabled={
                    trainingTemplate ||
                    !selected?.formattingPrompt?.id ||
                    !selected.formattingPrompt.id.trim()
                  }
                  className="w-full sm:w-auto px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 text-white text-sm font-semibold"
                >
                  {trainingTemplate ? "Training..." : "Train Model"}
                </button>
                <button
                  onClick={applyRichEditsToState}
                  disabled={savingRichEdit}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-slate-900 text-sm font-semibold"
                >
                  {savingRichEdit ? "Saving..." : "Save Edits"}
                </button>
              </div>

              {showTrainModal && (
                <div className="mt-4 rounded-xl border border-blue-500/40 bg-slate-950/70 p-4">
                  <h4 className="text-sm font-semibold text-slate-100">Train Template From Current Edits</h4>
                  <p className="text-xs text-slate-400 mt-1">
                    Describe what you changed in this report. We will send current template rules, first AI output, your edited report, and these notes to update this template.
                  </p>
                  <textarea
                    value={trainingChangesNotes}
                    onChange={(e) => setTrainingChangesNotes(e.target.value)}
                    rows={5}
                    placeholder="Example: changed heading order, forced diagnosis before treatment, replaced casual terms with legal-medical wording, fixed bullet style..."
                    className="mt-3 w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
                  />
                  <div className="mt-3 flex flex-col-reverse sm:flex-row justify-end gap-2">
                    <button
                      onClick={() => setShowTrainModal(false)}
                      disabled={trainingTemplate}
                      className="w-full sm:w-auto px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:bg-slate-700 text-slate-100 text-sm"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={trainTemplateFromCurrentEdits}
                      disabled={
                        trainingTemplate ||
                        !selected?.formattingPrompt?.id ||
                        !selected.formattingPrompt.id.trim()
                      }
                      className="w-full sm:w-auto px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 text-white text-sm font-semibold"
                    >
                      {trainingTemplate ? "Training..." : "Train"}
                    </button>
                  </div>
                </div>
              )}

              {showEditorAudit && (
                <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950/60 p-3 sm:p-4 max-h-[240px] overflow-y-auto">
                  <h4 className="text-sm font-semibold text-slate-100 mb-2">Formatting Audit Trail</h4>
                  {loadingEditorAudit ? (
                    <p className="text-xs text-slate-400">Loading audit history...</p>
                  ) : editorAuditLogs.length === 0 ? (
                    <p className="text-xs text-slate-400">No audit entries yet for this formatted text.</p>
                  ) : (
                    <div className="space-y-2">
                      {editorAuditLogs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-emerald-300">
                              {log.action === "formatting.generate"
                                ? "Generated"
                                : log.action === "formatting.revert_original"
                                ? "Reverted to original"
                                : "Manual edit saved"}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {new Date(log.createdAt).toLocaleString()}
                            </p>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1">
                            By {log.actor?.name || log.actor?.email || "Unknown user"}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            Version {String((log.metadata?.fromVersion as number | undefined) ?? "-")} → {String((log.metadata?.toVersion as number | undefined) ?? "-")}
                            {typeof log.metadata?.previousLength === "number" && typeof log.metadata?.nextLength === "number"
                              ? ` · length ${log.metadata.previousLength} → ${log.metadata.nextLength}`
                              : ""}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
