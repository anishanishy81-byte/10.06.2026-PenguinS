import { getAdminStorage } from "@/lib/firebase-admin";
import { randomUUID } from "crypto";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;

const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

const parseDataUrl = (value: string) => {
  const match = value.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return null;
  return {
    mime: match[1],
    base64: match[2],
  };
};

const buildFirebaseDownloadUrl = (bucketName: string, path: string, token: string) => {
  const url = new URL(`https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(path)}`);
  url.searchParams.set("alt", "media");
  url.searchParams.set("token", token);
  return url.toString();
};

export const resolveTenantLogo = async (
  logo: unknown,
  tenantId: string
): Promise<string | null> => {
  if (logo === undefined) return null;

  if (typeof logo !== "string") {
    throw new Error("Invalid logo payload");
  }

  const trimmed = logo.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const parsed = parseDataUrl(trimmed);
  if (!parsed) {
    throw new Error("Invalid logo format. Use an image URL or base64 data URL.");
  }

  if (!Object.prototype.hasOwnProperty.call(MIME_TO_EXT, parsed.mime)) {
    throw new Error("Unsupported logo format. Use PNG, JPG, WEBP, or SVG.");
  }

  const logoBuffer = Buffer.from(parsed.base64, "base64");
  if (!logoBuffer.length || logoBuffer.length > MAX_LOGO_BYTES) {
    throw new Error("Logo must be between 1 byte and 2MB.");
  }

  const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (!bucketName) {
    throw new Error("Storage is not configured.");
  }

  const ext = MIME_TO_EXT[parsed.mime];
  const logoPath = `tenant-logos/${tenantId}/${randomUUID()}.${ext}`;
  const token = randomUUID();

  const storage = getAdminStorage();
  const file = storage.bucket(bucketName).file(logoPath);

  await file.save(logoBuffer, {
    metadata: {
      contentType: parsed.mime,
      cacheControl: "public, max-age=31536000, immutable",
      metadata: {
        firebaseStorageDownloadTokens: token,
      },
    },
  });

  return buildFirebaseDownloadUrl(bucketName, logoPath, token);
};
