import { hash, verify } from "@node-rs/argon2";

// Argon2id mit OWASP-empfohlenen Parametern
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string) => hash(password, OPTIONS);

export async function verifyPassword(hashValue: string | null | undefined, password: string) {
  if (!hashValue) return false;
  try {
    return await verify(hashValue, password);
  } catch {
    return false;
  }
}

/** Dummy-Hash für konstante Antwortzeiten bei unbekannten Benutzern (verhindert User-Enumeration). */
let dummy: string | null = null;
export async function burnPasswordCheck(password: string) {
  dummy ??= await hashPassword("studio9-dummy-password");
  await verifyPassword(dummy, password);
}
