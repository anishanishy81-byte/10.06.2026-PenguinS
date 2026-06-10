import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth, sessionConflictResponse } from "@/lib/verify-auth";

const MAX_PAGE_SIZE = 200;
const DEFAULT_PAGE_SIZE = 50;
const MAX_NOTIFICATION_TITLE_LENGTH = 140;
const MAX_NOTIFICATION_BODY_LENGTH = 5000;
const MAX_TASK_TITLE_LENGTH = 200;

type NotificationDoc = {
  recipientId?: string;
  tenantId?: string;
  senderId?: string;
  read?: boolean;
  createdAt?: string;
  type?: string;
  task?: {
    title?: string;
    description?: string | null;
    status?: "pending" | "accepted" | "completed";
    acceptedAt?: string | null;
    acceptedBy?: string | null;
    acceptedByName?: string | null;
    completedAt?: string | null;
    completedBy?: string | null;
    completedByName?: string | null;
    attachment?: {
      type?: "transcription" | "recording" | "file" | "link" | "note";
      id?: string | null;
      label?: string | null;
      url?: string | null;
      note?: string | null;
    } | null;
  } | null;
};

type TenantUserDoc = {
  role?: string;
  active?: boolean;
};

const createTaskAcceptedNotification = async (
  recipientId: string,
  tenantId: string,
  message: string,
  referenceId: string
) => {
  await adminDb.collection("notifications").add({
    recipientId,
    tenantId,
    title: "Task accepted",
    body: message,
    type: "task-accepted",
    referenceId,
    read: false,
    createdAt: new Date().toISOString(),
  });
};

const createTaskCompletedNotification = async (
  recipientId: string,
  tenantId: string,
  message: string,
  referenceId: string
) => {
  await adminDb.collection("notifications").add({
    recipientId,
    tenantId,
    title: "Task completed",
    body: message,
    type: "task-completed",
    referenceId,
    read: false,
    createdAt: new Date().toISOString(),
  });
};

export async function GET(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const requestedLimit = Number(url.searchParams.get("limit"));
    const limit = Math.min(
      Math.max(Number.isFinite(requestedLimit) ? requestedLimit : DEFAULT_PAGE_SIZE, 1),
      MAX_PAGE_SIZE
    );
    const cursor = (url.searchParams.get("cursor") || "").trim();

    const query = adminDb
      .collection("notifications")
      .where("recipientId", "==", profile.uid);

    const isIndexError = (error: unknown) => {
      const details = String((error as { details?: string })?.details || "").toLowerCase();
      const message = String((error as { message?: string })?.message || "").toLowerCase();
      const code = (error as { code?: number })?.code;
      return code === 9 || details.includes("requires an index") || message.includes("requires an index");
    };

    let docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    let hasMore = false;

    try {
      let pagedQuery: FirebaseFirestore.Query = query.orderBy("createdAt", "desc").limit(limit + 1);
      if (cursor) {
        pagedQuery = pagedQuery.startAfter(cursor);
      }
      const snapshot = await pagedQuery.get();
      hasMore = snapshot.docs.length > limit;
      docs = hasMore ? snapshot.docs.slice(0, limit) : snapshot.docs;
    } catch (error) {
      if (!isIndexError(error)) {
        throw error;
      }

      // Fallback path when composite index isn't available yet.
      // We still scope to recipientId and paginate by createdAt in memory.
      const fallbackSnapshot = await query.limit(500).get();
      const sortedDocs = fallbackSnapshot.docs.sort((a, b) => {
        const aCreatedAt = String(a.get("createdAt") || "");
        const bCreatedAt = String(b.get("createdAt") || "");
        return bCreatedAt.localeCompare(aCreatedAt);
      });

      const cursorFiltered = cursor
        ? sortedDocs.filter((doc) => String(doc.get("createdAt") || "") < cursor)
        : sortedDocs;

      hasMore = cursorFiltered.length > limit;
      docs = hasMore ? cursorFiltered.slice(0, limit) : cursorFiltered;
    }

    const notifications = docs
      .map((doc) => ({ id: doc.id, ...(doc.data() as NotificationDoc) }))
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

    const nextCursor =
      hasMore && notifications.length > 0
        ? String(notifications[notifications.length - 1].createdAt || "")
        : null;

    const unreadCount = notifications.filter((item) => item.read !== true).length;

    return NextResponse.json({ notifications, unreadCount, nextCursor, hasMore });
  } catch (error) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Notifications fetch error:", error);
    return NextResponse.json({ error: "Failed to fetch notifications" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const acceptTaskId = typeof body.acceptTaskId === "string" ? body.acceptTaskId : null;
    const completeTaskId = typeof body.completeTaskId === "string" ? body.completeTaskId : null;
    const ids = Array.isArray(body.ids)
      ? body.ids.filter((id: unknown): id is string => typeof id === "string")
      : [];

    if (acceptTaskId) {
      const notificationRef = adminDb.collection("notifications").doc(acceptTaskId);
      const notificationDoc = await notificationRef.get();

      if (!notificationDoc.exists) {
        return NextResponse.json({ error: "Notification not found" }, { status: 404 });
      }

      const notification = (notificationDoc.data() as NotificationDoc) || {};
      if (notification.recipientId !== profile.uid) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      if (notification.type !== "task-assignment" || !notification.task) {
        return NextResponse.json({ error: "Notification is not a task" }, { status: 400 });
      }

      if (notification.task.status === "accepted") {
        return NextResponse.json({ message: "Task already accepted" });
      }

      await notificationRef.set(
        {
          task: {
            ...notification.task,
            status: "accepted",
            acceptedAt: new Date().toISOString(),
            acceptedBy: profile.uid,
            acceptedByName: profile.name || profile.email || "User",
          },
          read: true,
          readAt: new Date().toISOString(),
        },
        { merge: true }
      );

      if (typeof notification.senderId === "string" && notification.senderId !== profile.uid) {
        const tenantId =
          typeof notification.tenantId === "string"
            ? notification.tenantId
            : profile.tenantId || "";
        await createTaskAcceptedNotification(
          notification.senderId,
          tenantId,
          `${profile.name || profile.email || "A user"} accepted task: ${notification.task.title || "Task"}`,
          acceptTaskId
        );
      }

      return NextResponse.json({ message: "Task accepted" });
    }

    if (completeTaskId) {
      const notificationRef = adminDb.collection("notifications").doc(completeTaskId);
      const notificationDoc = await notificationRef.get();

      if (!notificationDoc.exists) {
        return NextResponse.json({ error: "Notification not found" }, { status: 404 });
      }

      const notification = (notificationDoc.data() as NotificationDoc) || {};
      if (notification.recipientId !== profile.uid) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      if (notification.type !== "task-assignment" || !notification.task) {
        return NextResponse.json({ error: "Notification is not a task" }, { status: 400 });
      }

      if (notification.task.status === "completed") {
        return NextResponse.json({ message: "Task already completed" });
      }

      if (notification.task.status !== "accepted") {
        return NextResponse.json({ error: "Accept task before marking complete" }, { status: 400 });
      }

      await notificationRef.set(
        {
          task: {
            ...notification.task,
            status: "completed",
            completedAt: new Date().toISOString(),
            completedBy: profile.uid,
            completedByName: profile.name || profile.email || "User",
          },
          read: true,
          readAt: new Date().toISOString(),
        },
        { merge: true }
      );

      if (typeof notification.senderId === "string" && notification.senderId !== profile.uid) {
        const tenantId =
          typeof notification.tenantId === "string"
            ? notification.tenantId
            : profile.tenantId || "";
        await createTaskCompletedNotification(
          notification.senderId,
          tenantId,
          `${profile.name || profile.email || "A user"} completed task: ${notification.task.title || "Task"}`,
          completeTaskId
        );
      }

      return NextResponse.json({ message: "Task completed" });
    }

    if (body.markAll === true) {
      const snapshot = await adminDb
        .collection("notifications")
        .where("recipientId", "==", profile.uid)
        .where("read", "==", false)
        .get();

      const now = new Date().toISOString();
      const chunks: FirebaseFirestore.QueryDocumentSnapshot[] = [];
      for (const doc of snapshot.docs) {
        chunks.push(doc);
        if (chunks.length === 450) {
          const batch = adminDb.batch();
          chunks.forEach((chunkDoc) => {
            batch.set(chunkDoc.ref, { read: true, readAt: now }, { merge: true });
          });
          await batch.commit();
          chunks.length = 0;
        }
      }
      if (chunks.length > 0) {
        const batch = adminDb.batch();
        chunks.forEach((chunkDoc) => {
          batch.set(chunkDoc.ref, { read: true, readAt: now }, { merge: true });
        });
        await batch.commit();
      }

      return NextResponse.json({ message: "All notifications marked as read" });
    }

    if (ids.length === 0) {
      return NextResponse.json({ error: "No notifications selected" }, { status: 400 });
    }

    const uniqueIds: string[] = Array.from(new Set<string>(ids)).slice(0, 500);
    const refs = uniqueIds.map((id) => adminDb.collection("notifications").doc(id));
    const docs = await adminDb.getAll(...refs);
    const now = new Date().toISOString();
    const batch = adminDb.batch();
    for (const doc of docs) {
      if (!doc.exists) continue;
      const data = (doc.data() as NotificationDoc) || {};
      if (data.recipientId !== profile.uid) continue;
      batch.set(doc.ref, { read: true, readAt: now }, { merge: true });
    }
    await batch.commit();

    return NextResponse.json({ message: "Notifications updated" });
  } catch (error) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Notifications update error:", error);
    return NextResponse.json({ error: "Failed to update notifications" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await verifyAuth(request);
    if (!profile || (profile.role !== "ADMIN" && profile.role !== "SUPERADMIN")) {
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

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const text = typeof body.body === "string" ? body.body.trim() : "";
    const sendAsTask = body.sendAsTask === true;
    const taskTitle = typeof body.taskTitle === "string" ? body.taskTitle.trim() : "";
    const recipientUserIds = Array.isArray(body.recipientUserIds)
      ? body.recipientUserIds.filter((id: unknown): id is string => typeof id === "string")
      : [];

    const attachment =
      body.attachment && typeof body.attachment === "object"
        ? {
            type:
              body.attachment.type === "transcription" ||
              body.attachment.type === "recording" ||
              body.attachment.type === "file" ||
              body.attachment.type === "link" ||
              body.attachment.type === "note"
                ? (body.attachment.type as "transcription" | "recording" | "file" | "link" | "note")
                : null,
            id: typeof body.attachment.id === "string" ? body.attachment.id : null,
            label: typeof body.attachment.label === "string" ? body.attachment.label : null,
            url: typeof body.attachment.url === "string" ? body.attachment.url : null,
            note: typeof body.attachment.note === "string" ? body.attachment.note : null,
          }
        : null;

    if (!title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    if (title.length > MAX_NOTIFICATION_TITLE_LENGTH) {
      return NextResponse.json(
        { error: `Title exceeds ${MAX_NOTIFICATION_TITLE_LENGTH} characters` },
        { status: 400 }
      );
    }

    if (!text && !sendAsTask) {
      return NextResponse.json({ error: "Body is required" }, { status: 400 });
    }

    if (text.length > MAX_NOTIFICATION_BODY_LENGTH) {
      return NextResponse.json(
        { error: `Body exceeds ${MAX_NOTIFICATION_BODY_LENGTH} characters` },
        { status: 400 }
      );
    }

    if (sendAsTask && !taskTitle) {
      return NextResponse.json({ error: "Task title is required" }, { status: 400 });
    }

    if (taskTitle.length > MAX_TASK_TITLE_LENGTH) {
      return NextResponse.json(
        { error: `Task title exceeds ${MAX_TASK_TITLE_LENGTH} characters` },
        { status: 400 }
      );
    }

    const usersSnapshot = await adminDb
      .collection("users")
      .where("tenantId", "==", tenantId)
      .get();

    const recipients = usersSnapshot.docs
      .map((doc) => ({ id: doc.id, ...(doc.data() as TenantUserDoc) }))
      .filter(
        (user) =>
          user.active !== false &&
          user.id !== profile.uid &&
          (user.role === "USER" || user.role === "ADMIN")
      );

    const filteredRecipients =
      recipientUserIds.length > 0
        ? recipients.filter((recipient) => recipientUserIds.includes(recipient.id))
        : recipients;

    if (filteredRecipients.length === 0) {
      return NextResponse.json({ error: "No active users found to notify" }, { status: 400 });
    }

    const createdAt = new Date().toISOString();

    await Promise.all(
      filteredRecipients.map((recipient) =>
        adminDb.collection("notifications").add({
          recipientId: recipient.id,
          tenantId,
          senderId: profile.uid,
          senderName: profile.name || profile.email || "Admin",
          senderRole: profile.role,
          title,
          body: sendAsTask ? taskTitle : text,
          type: sendAsTask ? "task-assignment" : "admin-announcement",
          task: sendAsTask
            ? {
                title: taskTitle,
                description: text || null,
                status: "pending",
                acceptedAt: null,
                acceptedBy: null,
                acceptedByName: null,
                completedAt: null,
                completedBy: null,
                completedByName: null,
                attachment: attachment?.type ? attachment : null,
              }
            : null,
          read: false,
          createdAt,
        })
      )
    );

    return NextResponse.json({
      message: sendAsTask ? "Task notification sent" : "Notification sent",
      recipients: filteredRecipients.length,
    });
  } catch (error) {
    const sc = sessionConflictResponse(error); if (sc) return sc;
    console.error("Notifications send error:", error);
    return NextResponse.json({ error: "Failed to send notifications" }, { status: 500 });
  }
}
