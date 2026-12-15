import { randomBytes, scryptSync } from "node:crypto";

const password = process.argv[2];
if (!password || password.length < 12) {
  console.error("Usage: node scripts/hash-password.mjs '<password of at least 12 chars>'");
  process.exit(1);
}
const N = 16384, r = 8, p = 1, keylen = 64;
const salt = randomBytes(16);
const hash = scryptSync(password, salt, keylen, { N, r, p });
console.log(`scrypt:${N}:${salt.toString("hex")}:${hash.toString("hex")}`);
