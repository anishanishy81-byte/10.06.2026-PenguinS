import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";

const createNotification = async (
  recipientId: string,
  tenantId: string,
  title: string,
  body: string,
  referenceId: string
) => {
  await adminDb.collection("notifications").add({
    recipientId,
    tenantId,
    title,
    body,
    type: "support-task-completed",
    referenceId,
    read: false,
    createdAt: new Date().toISOString(),
  });
};

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ messageId: string }> }
) {
  try {
    const profile = await verifyAuth(request);
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { messageId } = await params;
    if (!messageId) {
      return NextResponse.json({ error: "Missing message id" }, { status: 400 });
    }

    const messageRef = adminDb.collection("support_messages").doc(messageId);
    const messageDoc = await messageRef.get();

    if (!messageDoc.exists) {
      return NextResponse.json({ error: "Message not found" }, { status: 404 });
    }

    const messageData = messageDoc.data() || {};

    const sameTenant =
      profile.role === "SUPERADMIN" ||
      (profile.tenantId && profile.tenantId === messageData.tenantId);

    if (!sameTenant) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (messageData.messageType !== "task" || !messageData.task) {
      return NextResponse.json({ error: "Message is not a task" }, { status: 400 });
    }

    if (messageData.task.completed === true) {
      return NextResponse.json({ message: "Task already completed" });
    }

    await messageRef.set(
      {
        task: {
          ...messageData.task,
          completed: true,
          completedAt: new Date().toISOString(),
          completedBy: profile.uid,
          completedByName: profile.name || profile.email || "Unknown",
        },
      },
      { merge: true }
    );

    if (typeof messageData.senderId === "string" && messageData.senderId !== profile.uid) {
      await createNotification(
        messageData.senderId,
        messageData.tenantId,
        "Task completed",
        `${profile.name || profile.email || "A user"} completed: ${messageData.task.title || "Task"}`,
        messageId
      );
    }

    return NextResponse.json({ message: "Task completed" });
  } catch (error) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Support task update error:", error);
    return NextResponse.json({ error: "Failed to update task" }, { status: 500 });
  }
}
