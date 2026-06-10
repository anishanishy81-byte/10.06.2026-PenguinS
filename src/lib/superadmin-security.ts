/**
 * Root superadmin email — reads from env var at runtime on the server.
 * Set ROOT_SUPERADMIN_EMAIL in your .env.local.
 * If not configured, root-controller checks fail closed.
 */
export const ROOT_SUPERADMIN_EMAIL =
  (process.env.ROOT_SUPERADMIN_EMAIL || "").trim().toLowerCase();

export const normalizeEmail = (value: string | null | undefined) =>
  (value || "").trim().toLowerCase();

export const isRootControllerEmail = (email: string | null | undefined) =>
  normalizeEmail(email) === ROOT_SUPERADMIN_EMAIL;
