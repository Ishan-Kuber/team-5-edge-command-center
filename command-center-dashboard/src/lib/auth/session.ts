export const SESSION_COOKIE = "cc_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

const enc = new TextEncoder();
const USERNAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function b64url(s: string): string {
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): string {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacKey(): Promise<CryptoKey> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set (>= 32 chars)");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

async function sign(body: string): Promise<string> {
  return toHex(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(body)));
}

/** Token format: base64url("<user>|<expiryEpochSeconds>") + "." + HMAC-SHA256 hex */
export async function createSessionToken(username: string, now = Date.now()): Promise<string> {
  if (!USERNAME_RE.test(username)) throw new Error("invalid username");
  const exp = Math.floor(now / 1000) + SESSION_TTL_SECONDS;
  const body = b64url(`${username}|${exp}`);
  return `${body}.${await sign(body)}`;
}

export async function verifySessionToken(
  token: string | undefined,
  now = Date.now(),
): Promise<{ username: string } | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = await sign(body);
  if (!timingSafeEqualStr(sig, expected)) return null;
  const [username, expStr] = fromB64url(body).split("|");
  const exp = Number(expStr);
  if (!USERNAME_RE.test(username ?? "") || !Number.isFinite(exp)) return null;
  if (Math.floor(now / 1000) >= exp) return null;
  return { username };
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
