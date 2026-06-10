import { adminDb } from "@/lib/firebase-admin";

export class UsernameConflictError extends Error {
  constructor(message = "Username is already in use") {
    super(message);
    this.name = "UsernameConflictError";
  }
}

export const normalizeUsername = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLowerCase();

const usernameIndexRef = (usernameKey: string) =>
  adminDb.collection("username_index").doc(usernameKey);

export const reserveUsername = async (username: string, userId: string) => {
  const usernameKey = normalizeUsername(username);
  if (!usernameKey) {
    throw new Error("Username cannot be empty");
  }

  await adminDb.runTransaction(async (tx) => {
    const indexRef = usernameIndexRef(usernameKey);
    const indexSnap = await tx.get(indexRef);

    if (indexSnap.exists) {
      const indexData = indexSnap.data();
      if (indexData?.userId !== userId) {
        throw new UsernameConflictError("Username is already in use");
      }
      return;
    }

    tx.set(indexRef, {
      userId,
      usernameKey,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });

  return usernameKey;
};

export const updateReservedUsername = async (
  previousUsername: string | null,
  nextUsername: string,
  userId: string
) => {
  const previousKey = previousUsername ? normalizeUsername(previousUsername) : null;
  const nextKey = normalizeUsername(nextUsername);

  if (!nextKey) {
    throw new Error("Username cannot be empty");
  }

  if (previousKey === nextKey) {
    return nextKey;
  }

  await adminDb.runTransaction(async (tx) => {
    const nextRef = usernameIndexRef(nextKey);
    const nextSnap = await tx.get(nextRef);

    if (nextSnap.exists) {
      const nextData = nextSnap.data();
      if (nextData?.userId !== userId) {
        throw new UsernameConflictError("Username is already in use");
      }
    } else {
      tx.set(nextRef, {
        userId,
        usernameKey: nextKey,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    if (previousKey && previousKey !== nextKey) {
      const previousRef = usernameIndexRef(previousKey);
      const previousSnap = await tx.get(previousRef);
      if (previousSnap.exists && previousSnap.data()?.userId === userId) {
        tx.delete(previousRef);
      }
    }
  });

  return nextKey;
};

export const releaseUsername = async (
  username: string | null | undefined,
  userId: string
) => {
  if (!username) return;
  const usernameKey = normalizeUsername(username);
  if (!usernameKey) return;

  await adminDb.runTransaction(async (tx) => {
    const ref = usernameIndexRef(usernameKey);
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    if (snap.data()?.userId === userId) {
      tx.delete(ref);
    }
  });
};
