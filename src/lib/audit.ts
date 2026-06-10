import { adminDb } from "@/lib/firebase-admin";

interface AuditActor {
  id: string;
  email: string | null;
  name: string | null;
  role: "SUPERADMIN" | "ADMIN" | "USER";
}

interface AuditTarget {
  type: string;
  id?: string | null;
  label?: string | null;
}

interface AuditLogInput {
  action: string;
  actor: AuditActor;
  tenantId?: string | null;
  target?: AuditTarget | null;
  metadata?: Record<string, any> | null;
}

export async function writeAuditLog({
  action,
  actor,
  tenantId = null,
  target = null,
  metadata = null,
}: AuditLogInput) {
  await adminDb.collection("auditLogs").add({
    action,
    actor,
    tenantId,
    target,
    metadata,
    createdAt: new Date().toISOString(),
  });
}
