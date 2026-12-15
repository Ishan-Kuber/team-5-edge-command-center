import { scryptSync, timingSafeEqual, randomBytes } from "node:crypto";

// Used when the username is unknown so response time doesn't reveal which accounts exist.
const DUMMY_HASH = "scrypt:16384:" + "00".repeat(16) + ":" + "00".repeat(64);

export function verifyPassword(password: string, stored: string | undefined): boolean {
  const [scheme, nStr, saltHex, hashHex] = (stored ?? DUMMY_HASH).split(":");
  if (scheme !== "scrypt" || !nStr || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length, {
    N: Number(nStr), r: 8, p: 1,
  });
  return stored !== undefined && expected.length === actual.length && timingSafeEqual(expected, actual);
}

export { randomBytes };
