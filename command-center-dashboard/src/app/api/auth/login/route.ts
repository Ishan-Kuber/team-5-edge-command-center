import { NextResponse } from "next/server";
import { verifyPassword } from "@/lib/auth/password";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { clearFailures, isLocked, registerFailure } from "@/lib/auth/rate-limit";

/**
 * Rate-limit key. x-forwarded-for is client-controlled, so it is only trusted when a reverse
 * proxy we run sets it (TRUST_PROXY=true). Otherwise all attempts share one bucket, which
 * cannot be bypassed by spoofing a header.
 */
function rateLimitKey(request: Request): string {
  if (process.env.TRUST_PROXY !== "true") return "global";
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
}

export async function POST(request: Request) {
  const ip = rateLimitKey(request);
  if (isLocked(ip)) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }

  let body: { username?: unknown; password?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length === 0 || password.length > 1024) {
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  const adminUser = process.env.ADMIN_USERNAME ?? "";
  const userOk = adminUser.length > 0 && username === adminUser;
  // Always run the hash check so timing doesn't reveal whether the username exists.
  const passOk = verifyPassword(password, userOk ? process.env.ADMIN_PASSWORD_HASH : undefined);
  console.log("[login-debug] userOk:", userOk, "| usernameLen:", username.length, "| hashLen:", (process.env.ADMIN_PASSWORD_HASH ?? "").length, "| passOk:", passOk);

  if (!userOk || !passOk) {
    registerFailure(ip);
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  clearFailures(ip);
  const token = await createSessionToken(username);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}
