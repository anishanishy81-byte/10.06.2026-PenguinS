import {
  FULL_ACCESS_PERMISSIONS,
  hasPageAccess,
  intersectPermissions,
  normalizePermissions,
  normalizeTenantAccessPolicy,
  type UserRole,
} from "@/lib/permissions";

export interface DesktopFeatureAccess {
  sessions: boolean;
  aiAssistant: boolean;
}

const DEFAULT_DESKTOP_ACCESS: DesktopFeatureAccess = {
  sessions: true,
  aiAssistant: true,
};

export function normalizeMachineDesktopAccess(input: unknown): DesktopFeatureAccess {
  const source = (input || {}) as Partial<DesktopFeatureAccess>;

  return {
    sessions:
      typeof source.sessions === "boolean"
        ? source.sessions
        : DEFAULT_DESKTOP_ACCESS.sessions,
    aiAssistant:
      typeof source.aiAssistant === "boolean"
        ? source.aiAssistant
        : DEFAULT_DESKTOP_ACCESS.aiAssistant,
  };
}

export function resolveDesktopFeatureAccess(input: {
  role: UserRole;
  userPermissions: unknown;
  tenantAccessPolicy: unknown;
  machineDesktopAccess: unknown;
}): DesktopFeatureAccess {
  const machineAccess = normalizeMachineDesktopAccess(input.machineDesktopAccess);
  const tenantPolicy = normalizeTenantAccessPolicy(input.tenantAccessPolicy);

  const normalizedUserPermissions = normalizePermissions(
    input.userPermissions,
    input.role
  );

  const effectivePermissions =
    input.role === "SUPERADMIN"
      ? FULL_ACCESS_PERMISSIONS
      : intersectPermissions(normalizedUserPermissions, tenantPolicy);

  return {
    sessions:
      machineAccess.sessions &&
      hasPageAccess(input.role, effectivePermissions, "sessions"),
    aiAssistant:
      machineAccess.aiAssistant &&
      hasPageAccess(input.role, effectivePermissions, "transcriptions"),
  };
}
