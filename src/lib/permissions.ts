export type UserRole = "SUPERADMIN" | "ADMIN" | "USER";

export interface UserPermissions {
  pages: {
    dashboard: boolean;
    billing: boolean;
    sessions: boolean;
    record: boolean;
    recordings: boolean;
    transcriptions: boolean;
    formating: boolean;
    support: boolean;
    profile: boolean;
    notifications: boolean;
    users: boolean;
    audit: boolean;
  };
  features: {
    dashboardUploadAudio: boolean;
    dashboardSelectSavedAudio: boolean;
    dashboardTranscribe: boolean;
    dashboardEditTranscriptionHistory: boolean;
    formatingOpenSettings: boolean;
    formatingGenerateFinalFormat: boolean;
    usersEditAccess: boolean;
    usersDisable: boolean;
    usersDelete: boolean;
  };
}

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  pages: {
    dashboard: true,
    billing: false,
    sessions: false,
    record: true,
    recordings: true,
    transcriptions: true,
    formating: true,
    support: true,
    profile: true,
    notifications: true,
    users: false,
    audit: false,
  },
  features: {
    dashboardUploadAudio: true,
    dashboardSelectSavedAudio: true,
    dashboardTranscribe: true,
    dashboardEditTranscriptionHistory: false,
    formatingOpenSettings: true,
    formatingGenerateFinalFormat: true,
    usersEditAccess: false,
    usersDisable: false,
    usersDelete: false,
  },
};

export const FULL_ACCESS_PERMISSIONS: UserPermissions = {
  pages: {
    dashboard: true,
    billing: true,
    sessions: true,
    record: true,
    recordings: true,
    transcriptions: true,
    formating: true,
    support: true,
    profile: true,
    notifications: true,
    users: true,
    audit: true,
  },
  features: {
    dashboardUploadAudio: true,
    dashboardSelectSavedAudio: true,
    dashboardTranscribe: true,
    dashboardEditTranscriptionHistory: true,
    formatingOpenSettings: true,
    formatingGenerateFinalFormat: true,
    usersEditAccess: true,
    usersDisable: true,
    usersDelete: true,
  },
};

type LegacyPermissionsShape = {
  pages?: {
    dashboard?: boolean;
    sessions?: boolean;
    record?: boolean;
    recordings?: boolean;
    transcriptions?: boolean;
    audit?: boolean;
  };
  features?: {
    uploadTranscribe?: boolean;
    editTranscriptions?: boolean;
    viewAuditHistory?: boolean;
  };
};

export function normalizeTenantAccessPolicy(input: unknown): UserPermissions {
  const source = (input || {}) as Partial<UserPermissions>;
  const legacy = (input || {}) as LegacyPermissionsShape;

  return {
    pages: {
      dashboard:
        typeof source.pages?.dashboard === "boolean"
          ? source.pages.dashboard
          : FULL_ACCESS_PERMISSIONS.pages.dashboard,
      billing:
        typeof source.pages?.billing === "boolean"
          ? source.pages.billing
          : FULL_ACCESS_PERMISSIONS.pages.billing,
      sessions:
        typeof source.pages?.sessions === "boolean"
          ? source.pages.sessions
          : FULL_ACCESS_PERMISSIONS.pages.sessions,
      record:
        typeof source.pages?.record === "boolean"
          ? source.pages.record
          : FULL_ACCESS_PERMISSIONS.pages.record,
      recordings:
        typeof source.pages?.recordings === "boolean"
          ? source.pages.recordings
          : FULL_ACCESS_PERMISSIONS.pages.recordings,
      transcriptions:
        typeof source.pages?.transcriptions === "boolean"
          ? source.pages.transcriptions
          : FULL_ACCESS_PERMISSIONS.pages.transcriptions,
      formating:
        typeof source.pages?.formating === "boolean"
          ? source.pages.formating
          : FULL_ACCESS_PERMISSIONS.pages.formating,
      support:
        typeof source.pages?.support === "boolean"
          ? source.pages.support
          : FULL_ACCESS_PERMISSIONS.pages.support,
      profile:
        typeof source.pages?.profile === "boolean"
          ? source.pages.profile
          : FULL_ACCESS_PERMISSIONS.pages.profile,
      notifications:
        typeof source.pages?.notifications === "boolean"
          ? source.pages.notifications
          : FULL_ACCESS_PERMISSIONS.pages.notifications,
      users:
        typeof source.pages?.users === "boolean"
          ? source.pages.users
          : FULL_ACCESS_PERMISSIONS.pages.users,
      audit:
        typeof source.pages?.audit === "boolean"
          ? source.pages.audit
          : FULL_ACCESS_PERMISSIONS.pages.audit,
    },
    features: {
      dashboardUploadAudio:
        typeof source.features?.dashboardUploadAudio === "boolean"
          ? source.features.dashboardUploadAudio
          : typeof legacy.features?.uploadTranscribe === "boolean"
          ? legacy.features.uploadTranscribe
          : FULL_ACCESS_PERMISSIONS.features.dashboardUploadAudio,
      dashboardSelectSavedAudio:
        typeof source.features?.dashboardSelectSavedAudio === "boolean"
          ? source.features.dashboardSelectSavedAudio
          : FULL_ACCESS_PERMISSIONS.features.dashboardSelectSavedAudio,
      dashboardTranscribe:
        typeof source.features?.dashboardTranscribe === "boolean"
          ? source.features.dashboardTranscribe
          : typeof legacy.features?.uploadTranscribe === "boolean"
          ? legacy.features.uploadTranscribe
          : FULL_ACCESS_PERMISSIONS.features.dashboardTranscribe,
      dashboardEditTranscriptionHistory:
        typeof source.features?.dashboardEditTranscriptionHistory === "boolean"
          ? source.features.dashboardEditTranscriptionHistory
          : typeof legacy.features?.editTranscriptions === "boolean"
          ? legacy.features.editTranscriptions
          : typeof legacy.features?.viewAuditHistory === "boolean"
          ? legacy.features.viewAuditHistory
          : FULL_ACCESS_PERMISSIONS.features.dashboardEditTranscriptionHistory,
      formatingOpenSettings:
        typeof source.features?.formatingOpenSettings === "boolean"
          ? source.features.formatingOpenSettings
          : FULL_ACCESS_PERMISSIONS.features.formatingOpenSettings,
      formatingGenerateFinalFormat:
        typeof source.features?.formatingGenerateFinalFormat === "boolean"
          ? source.features.formatingGenerateFinalFormat
          : FULL_ACCESS_PERMISSIONS.features.formatingGenerateFinalFormat,
      usersEditAccess:
        typeof source.features?.usersEditAccess === "boolean"
          ? source.features.usersEditAccess
          : FULL_ACCESS_PERMISSIONS.features.usersEditAccess,
      usersDisable:
        typeof source.features?.usersDisable === "boolean"
          ? source.features.usersDisable
          : FULL_ACCESS_PERMISSIONS.features.usersDisable,
      usersDelete:
        typeof source.features?.usersDelete === "boolean"
          ? source.features.usersDelete
          : FULL_ACCESS_PERMISSIONS.features.usersDelete,
    },
  };
}

export function intersectPermissions(
  base: UserPermissions,
  restriction: UserPermissions
): UserPermissions {
  return {
    pages: {
      dashboard: base.pages.dashboard && restriction.pages.dashboard,
      billing: base.pages.billing && restriction.pages.billing,
      sessions: base.pages.sessions && restriction.pages.sessions,
      record: base.pages.record && restriction.pages.record,
      recordings: base.pages.recordings && restriction.pages.recordings,
      transcriptions: base.pages.transcriptions && restriction.pages.transcriptions,
      formating: base.pages.formating && restriction.pages.formating,
      support: base.pages.support && restriction.pages.support,
      profile: base.pages.profile && restriction.pages.profile,
      notifications: base.pages.notifications && restriction.pages.notifications,
      users: base.pages.users && restriction.pages.users,
      audit: base.pages.audit && restriction.pages.audit,
    },
    features: {
      dashboardUploadAudio:
        base.features.dashboardUploadAudio && restriction.features.dashboardUploadAudio,
      dashboardSelectSavedAudio:
        base.features.dashboardSelectSavedAudio && restriction.features.dashboardSelectSavedAudio,
      dashboardTranscribe:
        base.features.dashboardTranscribe && restriction.features.dashboardTranscribe,
      dashboardEditTranscriptionHistory:
        base.features.dashboardEditTranscriptionHistory &&
        restriction.features.dashboardEditTranscriptionHistory,
      formatingOpenSettings:
        base.features.formatingOpenSettings && restriction.features.formatingOpenSettings,
      formatingGenerateFinalFormat:
        base.features.formatingGenerateFinalFormat &&
        restriction.features.formatingGenerateFinalFormat,
      usersEditAccess:
        base.features.usersEditAccess && restriction.features.usersEditAccess,
      usersDisable: base.features.usersDisable && restriction.features.usersDisable,
      usersDelete: base.features.usersDelete && restriction.features.usersDelete,
    },
  };
}

export function normalizePermissions(
  input: unknown,
  role: UserRole
): UserPermissions {
  if (role === "SUPERADMIN" || role === "ADMIN") {
    return FULL_ACCESS_PERMISSIONS;
  }

  const source = (input || {}) as Partial<UserPermissions>;
  const legacy = (input || {}) as LegacyPermissionsShape;

  return {
    pages: {
      dashboard:
        typeof source.pages?.dashboard === "boolean"
          ? source.pages.dashboard
          : DEFAULT_USER_PERMISSIONS.pages.dashboard,
      billing:
        typeof source.pages?.billing === "boolean"
          ? source.pages.billing
          : DEFAULT_USER_PERMISSIONS.pages.billing,
      sessions:
        typeof source.pages?.sessions === "boolean"
          ? source.pages.sessions
          : DEFAULT_USER_PERMISSIONS.pages.sessions,
      record:
        typeof source.pages?.record === "boolean"
          ? source.pages.record
          : DEFAULT_USER_PERMISSIONS.pages.record,
      recordings:
        typeof source.pages?.recordings === "boolean"
          ? source.pages.recordings
          : DEFAULT_USER_PERMISSIONS.pages.recordings,
      transcriptions:
        typeof source.pages?.transcriptions === "boolean"
          ? source.pages.transcriptions
          : DEFAULT_USER_PERMISSIONS.pages.transcriptions,
      formating:
        typeof source.pages?.formating === "boolean"
          ? source.pages.formating
          : DEFAULT_USER_PERMISSIONS.pages.formating,
      support:
        typeof source.pages?.support === "boolean"
          ? source.pages.support
          : DEFAULT_USER_PERMISSIONS.pages.support,
      profile:
        typeof source.pages?.profile === "boolean"
          ? source.pages.profile
          : DEFAULT_USER_PERMISSIONS.pages.profile,
      notifications:
        typeof source.pages?.notifications === "boolean"
          ? source.pages.notifications
          : DEFAULT_USER_PERMISSIONS.pages.notifications,
      users:
        typeof source.pages?.users === "boolean"
          ? source.pages.users
          : DEFAULT_USER_PERMISSIONS.pages.users,
      audit:
        typeof source.pages?.audit === "boolean"
          ? source.pages.audit
          : DEFAULT_USER_PERMISSIONS.pages.audit,
    },
    features: {
      dashboardUploadAudio:
        typeof source.features?.dashboardUploadAudio === "boolean"
          ? source.features.dashboardUploadAudio
          : typeof legacy.features?.uploadTranscribe === "boolean"
          ? legacy.features.uploadTranscribe
          : DEFAULT_USER_PERMISSIONS.features.dashboardUploadAudio,
      dashboardSelectSavedAudio:
        typeof source.features?.dashboardSelectSavedAudio === "boolean"
          ? source.features.dashboardSelectSavedAudio
          : DEFAULT_USER_PERMISSIONS.features.dashboardSelectSavedAudio,
      dashboardTranscribe:
        typeof source.features?.dashboardTranscribe === "boolean"
          ? source.features.dashboardTranscribe
          : typeof legacy.features?.uploadTranscribe === "boolean"
          ? legacy.features.uploadTranscribe
          : DEFAULT_USER_PERMISSIONS.features.dashboardTranscribe,
      dashboardEditTranscriptionHistory:
        typeof source.features?.dashboardEditTranscriptionHistory === "boolean"
          ? source.features.dashboardEditTranscriptionHistory
          : typeof legacy.features?.editTranscriptions === "boolean"
          ? legacy.features.editTranscriptions
          : typeof legacy.features?.viewAuditHistory === "boolean"
          ? legacy.features.viewAuditHistory
          : DEFAULT_USER_PERMISSIONS.features.dashboardEditTranscriptionHistory,
      formatingOpenSettings:
        typeof source.features?.formatingOpenSettings === "boolean"
          ? source.features.formatingOpenSettings
          : DEFAULT_USER_PERMISSIONS.features.formatingOpenSettings,
      formatingGenerateFinalFormat:
        typeof source.features?.formatingGenerateFinalFormat === "boolean"
          ? source.features.formatingGenerateFinalFormat
          : DEFAULT_USER_PERMISSIONS.features.formatingGenerateFinalFormat,
      usersEditAccess:
        typeof source.features?.usersEditAccess === "boolean"
          ? source.features.usersEditAccess
          : DEFAULT_USER_PERMISSIONS.features.usersEditAccess,
      usersDisable:
        typeof source.features?.usersDisable === "boolean"
          ? source.features.usersDisable
          : DEFAULT_USER_PERMISSIONS.features.usersDisable,
      usersDelete:
        typeof source.features?.usersDelete === "boolean"
          ? source.features.usersDelete
          : DEFAULT_USER_PERMISSIONS.features.usersDelete,
    },
  };
}

export function hasPageAccess(
  role: UserRole,
  permissions: UserPermissions | null | undefined,
  page: keyof UserPermissions["pages"]
): boolean {
  if (page === "billing" && role === "USER") return false;
  if (role === "SUPERADMIN") return true;
  if (!permissions) {
    return role === "ADMIN"
      ? FULL_ACCESS_PERMISSIONS.pages[page]
      : DEFAULT_USER_PERMISSIONS.pages[page];
  }
  return permissions.pages[page] !== false;
}

export function hasFeatureAccess(
  role: UserRole,
  permissions: UserPermissions | null | undefined,
  feature: keyof UserPermissions["features"]
): boolean {
  if (role === "SUPERADMIN") return true;
  if (!permissions) {
    return role === "ADMIN"
      ? FULL_ACCESS_PERMISSIONS.features[feature]
      : DEFAULT_USER_PERMISSIONS.features[feature];
  }
  return permissions.features[feature] !== false;
}
