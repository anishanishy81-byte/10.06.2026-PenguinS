export interface FingerprintComponents {
  motherboardHash: string;
  cpuHash: string;
  diskHash: string;
}

export interface FingerprintMatchResult {
  accepted: boolean;
  reason: "exact" | "tolerated" | "mismatch";
  matchedComponents: number;
  comparedComponents: number;
}

const readComponent = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

export function normalizeFingerprintComponents(input: unknown): FingerprintComponents {
  const candidate = input && typeof input === "object"
    ? (input as Record<string, unknown>)
    : {};

  return {
    motherboardHash: readComponent(candidate.motherboardHash),
    cpuHash: readComponent(candidate.cpuHash),
    diskHash: readComponent(candidate.diskHash),
  };
}

export function hasAnyFingerprintComponents(components: FingerprintComponents) {
  return Boolean(
    components.motherboardHash || components.cpuHash || components.diskHash
  );
}

export function compareFingerprint(
  storedHash: string,
  incomingHash: string,
  storedComponents: FingerprintComponents,
  incomingComponents: FingerprintComponents
): FingerprintMatchResult {
  if (storedHash && incomingHash && storedHash === incomingHash) {
    return {
      accepted: true,
      reason: "exact",
      matchedComponents: 0,
      comparedComponents: 0,
    };
  }

  const pairs: Array<[string, string]> = [
    [storedComponents.motherboardHash, incomingComponents.motherboardHash],
    [storedComponents.cpuHash, incomingComponents.cpuHash],
    [storedComponents.diskHash, incomingComponents.diskHash],
  ];

  let compared = 0;
  let matched = 0;

  for (const [stored, incoming] of pairs) {
    if (!stored || !incoming) continue;
    compared += 1;
    if (stored === incoming) {
      matched += 1;
    }
  }

  const motherboardCompared =
    Boolean(storedComponents.motherboardHash) &&
    Boolean(incomingComponents.motherboardHash);

  const motherboardMatches =
    !motherboardCompared ||
    storedComponents.motherboardHash === incomingComponents.motherboardHash;

  const accepted = compared >= 2 && matched >= 2 && motherboardMatches;

  return {
    accepted,
    reason: accepted ? "tolerated" : "mismatch",
    matchedComponents: matched,
    comparedComponents: compared,
  };
}
