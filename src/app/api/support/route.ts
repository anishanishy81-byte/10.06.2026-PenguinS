import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";
import { sendCompanySupportEmail, sendSupportAlertEmail } from "@/lib/support-mail";
import { randomUUID } from "crypto";

const MAX_SUPPORT_TEXT_LENGTH = 6000;
const MAX_TASK_TITLE_LENGTH = 200;
const SUPERADMINS_CACHE_TTL_MS = 60 * 1000;
let superAdminsCache: { value: UserDoc[]; expiresAt: number } | null = null;

type AttachmentType = "transcription" | "recording" | "link" | "note";
type SupportMessageDoc = {
  id?: string;
  tenantId?: string;
  createdAt?: string;
  text?: string | null;
  messageType?: string;
  senderRole?: string;
  supportStatus?: "pending" | "replied" | null;
  repliedAt?: string | null;
  repliedBy?: string | null;
  repliedByName?: string | null;
  replyMessageId?: string | null;
  replyToMessageId?: string | null;
};

type UserDoc = {
  id: string;
  name?: string;
  email?: string;
  active?: boolean;
};

const createNotification = async (
  recipientId: string,
  tenantId: string,
  payload: {
    title: string;
    body: string;
    type: "support-message" | "support-task" | "support-task-completed";
    referenceId: string;
  }
) => {
  await adminDb.collection("notifications").add({
    recipientId,
    tenantId,
    title: payload.title,
    body: payload.body,
    type: payload.type,
    referenceId: payload.referenceId,
    read: false,
    createdAt: new Date().toISOString(),
  });
};

const getSuperAdmins = async () => {
  const now = Date.now();
  if (superAdminsCache && superAdminsCache.expiresAt > now) {
    return superAdminsCache.value;
  }

  const superAdminsSnapshot = await adminDb.collection("users").where("role", "==", "SUPERADMIN").get();
  const value = superAdminsSnapshot.docs.map((doc) => ({
    id: doc.id,
    ...(doc.data() || {}),
  })) as UserDoc[];
  superAdminsCache = {
    value,
    expiresAt: now + SUPERADMINS_CACHE_TTL_MS,
  };
  return value;
};

const chunkArray = <T,>(items: T[], chunkSize: number) => {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const all = profile.role === "SUPERADMIN" && url.searchParams.get("all") === "true";
    const tenantId =
      profile.role === "SUPERADMIN"
        ? url.searchParams.get("tenantId")
        : profile.tenantId;

    if (all) {
      const snapshot = await adminDb.collection("support_messages").orderBy("createdAt", "desc").limit(1000).get();

      const rows = snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) } as Record<string, unknown>));

      const tenantIds = Array.from(
        new Set(
          rows
            .map((row) => (typeof row.tenantId === "string" ? row.tenantId : ""))
            .filter(Boolean)
        )
      );

      const tenantMeta = new Map<string, { name: string; companyEmail: string | null }>();
      const tenantChunks = chunkArray(tenantIds, 200);

      for (const tenantChunk of tenantChunks) {
        const refs = tenantChunk.map((tenantId) => adminDb.collection("tenants").doc(tenantId));
        const docs = await adminDb.getAll(...refs);
        for (const tenantDoc of docs) {
          const tenantData = tenantDoc.data() || {};
          tenantMeta.set(tenantDoc.id, {
            name:
              typeof tenantData.name === "string"
                ? tenantData.name
                : tenantDoc.id,
            companyEmail:
              typeof tenantData.companyEmail === "string"
                ? tenantData.companyEmail
                : null,
          });
        }
      }

      const threadMap = new Map<string, { tenantId: string; tenantName: string; companyEmail: string | null; lastMessageAt: string; lastPreview: string; count: number; pendingCount: number }>();

      for (const row of rows) {
        const currentTenantId = typeof row.tenantId === "string" ? row.tenantId : "";
        if (!currentTenantId) continue;

        const existing = threadMap.get(currentTenantId);
        const preview =
          typeof row.text === "string" && row.text
            ? row.text
            : typeof row.messageType === "string" && row.messageType === "task"
            ? "Task"
            : "Message";
        const createdAt = typeof row.createdAt === "string" ? row.createdAt : "";
        const senderRole = typeof row.senderRole === "string" ? row.senderRole : "";
        const status = typeof row.supportStatus === "string" ? row.supportStatus : "";
        const isPendingRequest = senderRole !== "SUPERADMIN" && status !== "replied";

        if (!existing) {
          const meta = tenantMeta.get(currentTenantId);
          threadMap.set(currentTenantId, {
            tenantId: currentTenantId,
            tenantName: meta?.name || currentTenantId,
            companyEmail: meta?.companyEmail || null,
            lastMessageAt: createdAt,
            lastPreview: preview,
            count: 1,
            pendingCount: isPendingRequest ? 1 : 0,
          });
        } else {
          if (createdAt > existing.lastMessageAt) {
            existing.lastMessageAt = createdAt;
            existing.lastPreview = preview;
          }
          existing.count += 1;
          if (isPendingRequest) {
            existing.pendingCount += 1;
          }
        }
      }

      const threads = Array.from(threadMap.values()).sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
      return NextResponse.json({ threads });
    }

    if (!tenantId) {
      return NextResponse.json({ error: "Missing tenant id" }, { status: 400 });
    }

    const messageQuery = adminDb.collection("support_messages").where("tenantId", "==", tenantId);

    let messagesSnapshot: FirebaseFirestore.QuerySnapshot;
    try {
      messagesSnapshot = await messageQuery.orderBy("createdAt", "asc").limit(300).get();
    } catch {
      messagesSnapshot = await messageQuery.get();
    }

    const messages = messagesSnapshot.docs
      .map((doc) => ({ id: doc.id, ...(doc.data() as SupportMessageDoc) }))
      .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));

    const superAdmins = await getSuperAdmins();

    const participantMap = new Map<string, { id: string; name: string | null; email: string | null; role: string; support: boolean }>();

    for (const admin of superAdmins) {
      participantMap.set(admin.id, {
        id: admin.id,
        name: typeof admin.name === "string" ? admin.name : "Support",
        email: typeof admin.email === "string" ? admin.email : null,
        role: "SUPERADMIN",
        support: true,
      });
    }

    return NextResponse.json({
      tenantId,
      participants: Array.from(participantMap.values()),
      messages,
    });
  } catch (error) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Support chat fetch error:", error);
    return NextResponse.json({ error: "Failed to fetch support chat" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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

    const text = typeof body.text === "string" ? body.text.trim() : "";
    const sendAsTask = body.sendAsTask === true;
    const taskTitle = typeof body.taskTitle === "string" ? body.taskTitle.trim() : "";

    if (text.length > MAX_SUPPORT_TEXT_LENGTH) {
      return NextResponse.json(
        { error: `Message exceeds ${MAX_SUPPORT_TEXT_LENGTH} characters` },
        { status: 400 }
      );
    }

    if (taskTitle.length > MAX_TASK_TITLE_LENGTH) {
      return NextResponse.json(
        { error: `Task title exceeds ${MAX_TASK_TITLE_LENGTH} characters` },
        { status: 400 }
      );
    }

    if (!text && !sendAsTask) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 });
    }

    if (sendAsTask && !taskTitle) {
      return NextResponse.json({ error: "Task title is required" }, { status: 400 });
    }

    const attachment =
      body.attachment && typeof body.attachment === "object"
        ? {
            type:
              body.attachment.type === "transcription" ||
              body.attachment.type === "recording" ||
              body.attachment.type === "link" ||
              body.attachment.type === "note"
                ? (body.attachment.type as AttachmentType)
                : null,
            id: typeof body.attachment.id === "string" ? body.attachment.id : null,
            label: typeof body.attachment.label === "string" ? body.attachment.label : null,
            url: typeof body.attachment.url === "string" ? body.attachment.url : null,
          }
        : null;

    const replyToMessageId =
      profile.role === "SUPERADMIN" && typeof body.replyToMessageId === "string"
        ? body.replyToMessageId.trim()
        : "";

    let replyTarget: SupportMessageDoc | null = null;

    if (profile.role === "SUPERADMIN" && replyToMessageId) {
      const replyDoc = await adminDb.collection("support_messages").doc(replyToMessageId).get();
      if (!replyDoc.exists) {
        return NextResponse.json({ error: "Selected support message not found" }, { status: 404 });
      }

      const replyData = replyDoc.data() as SupportMessageDoc;
      if (replyData.tenantId !== tenantId) {
        return NextResponse.json({ error: "Reply target does not belong to this tenant" }, { status: 400 });
      }
      if (replyData.senderRole === "SUPERADMIN") {
        return NextResponse.json({ error: "Select a user/admin support message to reply" }, { status: 400 });
      }
      if (replyData.supportStatus === "replied") {
        return NextResponse.json({ error: "This support message is already replied" }, { status: 400 });
      }

      replyTarget = {
        id: replyDoc.id,
        ...replyData,
      };
    }

    const messageId = randomUUID();

    const messagePayload = {
      id: messageId,
      tenantId,
      senderId: profile.uid,
      senderName: profile.name || profile.email || "Unknown",
      senderEmail: profile.email || null,
      senderRole: profile.role,
      text: text || null,
      messageType: sendAsTask ? "task" : "message",
      attachment: attachment?.type ? attachment : null,
      supportStatus: profile.role === "SUPERADMIN" ? null : "pending",
      repliedAt: null,
      repliedBy: null,
      repliedByName: null,
      replyMessageId: null,
      replyToMessageId: profile.role === "SUPERADMIN" && replyToMessageId ? replyToMessageId : null,
      task: sendAsTask
        ? {
            title: taskTitle,
            completed: false,
            completedAt: null,
            completedBy: null,
          }
        : null,
      createdAt: new Date().toISOString(),
    };

    await adminDb.collection("support_messages").doc(messageId).set(messagePayload);

    if (profile.role === "SUPERADMIN" && replyTarget?.id) {
      await adminDb.collection("support_messages").doc(replyTarget.id).set(
        {
          supportStatus: "replied",
          repliedAt: new Date().toISOString(),
          repliedBy: profile.uid,
          repliedByName: profile.name || profile.email || "Support",
          replyMessageId: messageId,
        },
        { merge: true }
      );
    }

    const superAdmins = await getSuperAdmins();
    const tenantUsersSnapshot = await adminDb.collection("users").where("tenantId", "==", tenantId).get();
    const tenantUsers = tenantUsersSnapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) })) as UserDoc[];

    const recipientIds = new Set<string>();
    if (profile.role === "SUPERADMIN") {
      for (const user of tenantUsers) {
        if (user.id !== profile.uid && user.active !== false) {
          recipientIds.add(user.id);
        }
      }
    }
    for (const superAdmin of superAdmins) {
      if (superAdmin.id !== profile.uid && superAdmin.active !== false) {
        recipientIds.add(superAdmin.id);
      }
    }

    await Promise.all(
      Array.from(recipientIds).map((recipientId) =>
        createNotification(recipientId, tenantId, {
          title: sendAsTask ? "New support task" : "New support message",
          body: sendAsTask ? taskTitle : text || "New message",
          type: sendAsTask ? "support-task" : "support-message",
          referenceId: messageId,
        })
      )
    );

    const tenantDoc = await adminDb.collection("tenants").doc(tenantId).get();
    const tenantData = tenantDoc.data() || {};
    const tenantName =
      tenantDoc.exists && typeof tenantData.name === "string"
        ? (tenantData.name as string)
        : tenantId;
    const companyEmail =
      tenantDoc.exists && typeof tenantData.companyEmail === "string"
        ? (tenantData.companyEmail as string)
        : null;

    const outboundMessage = sendAsTask ? `${taskTitle}${text ? `\n\n${text}` : ""}` : text;

    if (profile.role !== "SUPERADMIN") {
      await sendSupportAlertEmail({
        tenantName,
        tenantId,
        senderName: profile.name || profile.email || "Unknown",
        senderEmail: profile.email || "unknown@unknown",
        message: outboundMessage,
        messageType: sendAsTask ? "task" : "message",
      }).catch((emailError) => {
        console.warn("Support email alert failed:", emailError);
      });

      if (companyEmail) {
        await sendCompanySupportEmail({
          companyEmail,
          tenantName,
          tenantId,
          senderName: profile.name || profile.email || "Unknown",
          senderEmail: profile.email || "unknown@unknown",
          message: outboundMessage,
          messageType: sendAsTask ? "task" : "message",
          direction: "support-raised",
        }).catch((emailError) => {
          console.warn("Company support confirmation email failed:", emailError);
        });
      }
    } else if (companyEmail) {
      await sendCompanySupportEmail({
        companyEmail,
        tenantName,
        tenantId,
        senderName: profile.name || profile.email || "Support",
        senderEmail: profile.email || "unknown@unknown",
        message: outboundMessage,
        messageType: sendAsTask ? "task" : "message",
        direction: "support-reply",
      }).catch((emailError) => {
        console.warn("Company support reply email failed:", emailError);
      });
    }

    return NextResponse.json({ message: "Sent", supportMessage: messagePayload });
  } catch (error) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Support chat send error:", error);
    return NextResponse.json({ error: "Failed to send support message" }, { status: 500 });
  }
}
