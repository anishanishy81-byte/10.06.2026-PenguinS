type ServiceAccountShape = {
  project_id?: string;
  client_email?: string;
  private_key?: string;
  [key: string]: unknown;
};

const SERVICE_ACCOUNT_KEY_NAME = "FIREBASE_SERVICE_ACCOUNT_KEY";

const ALLOWED_SECRET_BACKENDS = new Set([
  "gcp-secret-manager",
  "aws-secrets-manager",
  "azure-key-vault",
  "hashicorp-vault",
  "doppler",
  "1password-connect",
]);

let policyChecked = false;

const redactValue = (value: string | undefined) => {
  if (!value) return "<empty>";
  if (value.length <= 8) return "<redacted>";
  return `${value.slice(0, 4)}...${value.slice(-2)} (len=${value.length})`;
};

export function assertProductionSecretPolicy() {
  if (policyChecked) return;
  policyChecked = true;

  if (process.env.NODE_ENV !== "production") {
    return;
  }

  const backend = (process.env.SECRETS_BACKEND || "").trim().toLowerCase();
  if (!ALLOWED_SECRET_BACKENDS.has(backend)) {
    console.error("[security] Invalid or missing SECRETS_BACKEND", {
      backend: redactValue(backend),
      allowed: Array.from(ALLOWED_SECRET_BACKENDS),
    });
    throw new Error("Security policy violation: invalid secret backend configuration.");
  }

  if (process.env.ALLOW_PLAINTEXT_ENV_SECRETS === "true") {
    console.error("[security] ALLOW_PLAINTEXT_ENV_SECRETS must not be true in production");
    throw new Error("Security policy violation: plaintext env secrets are disabled in production.");
  }
}

export function parseFirebaseServiceAccountOrThrow() {
  assertProductionSecretPolicy();

  const raw = (process.env[SERVICE_ACCOUNT_KEY_NAME] || "").trim();
  if (!raw) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY missing");
  }

  let parsed: ServiceAccountShape;
  try {
    parsed = JSON.parse(raw) as ServiceAccountShape;
  } catch {
    const fromDotEnv = tryReadServiceAccountFromDotEnv();
    if (!fromDotEnv) {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY invalid JSON");
    }
    parsed = fromDotEnv;
  }

  const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email : "";
  const privateKey =
    typeof parsed.private_key === "string"
      ? parsed.private_key.replace(/\\n/g, "\n")
      : "";
  const projectId = typeof parsed.project_id === "string" ? parsed.project_id : "";

  if (!clientEmail || !privateKey || !projectId) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY incomplete credentials");
  }

  return {
    ...parsed,
    client_email: clientEmail,
    private_key: privateKey,
    project_id: projectId,
  };
}

function tryReadServiceAccountFromDotEnv(): ServiceAccountShape | null {
  if (process.env.NODE_ENV === "production") {
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require("fs") as typeof import("fs");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require("path") as typeof import("path");

    const envPath = path.join(process.cwd(), ".env.local");
    if (!fs.existsSync(envPath)) {
      return null;
    }

    const content = fs.readFileSync(envPath, "utf8");
    const marker = `${SERVICE_ACCOUNT_KEY_NAME}=`;
    const markerIndex = content.indexOf(marker);
    if (markerIndex < 0) {
      return null;
    }

    const objectStart = content.indexOf("{", markerIndex + marker.length);
    if (objectStart < 0) {
      return null;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = objectStart; i < content.length; i += 1) {
      const ch = content[i];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        continue;
      }

      if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          const rawJson = content.slice(objectStart, i + 1);
          return JSON.parse(rawJson) as ServiceAccountShape;
        }
      }
    }

    return null;
  } catch {
    return null;
  }
}
