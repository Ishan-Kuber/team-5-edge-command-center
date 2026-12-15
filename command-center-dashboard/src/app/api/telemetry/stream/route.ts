import { verifySessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { subscribe } from "@/lib/telemetry/relay-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  // proxy.ts already checks this; re-check here as defence in depth.
  const cookie = request.headers.get("cookie") ?? "";
  const token = cookie.split(";").map((c) => c.trim())
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  if (!(await verifySessionToken(token))) {
    return new Response("Unauthenticated", { status: 401 });
  }

  let unsubscribe: (() => void) | null = null;
  let keepAlive: ReturnType<typeof setInterval> | null = null;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      try {
        unsubscribe = subscribe((line) => {
          controller.enqueue(encoder.encode(`data: ${line}\n\n`));
        });
      } catch (err) {
        controller.error(err);
        return;
      }
      keepAlive = setInterval(() => controller.enqueue(encoder.encode(": ping\n\n")), 15_000);
      request.signal.addEventListener("abort", () => {
        if (keepAlive) clearInterval(keepAlive);
        unsubscribe?.();
        try { controller.close(); } catch { /* already closed */ }
      });
    },
    cancel() {
      if (keepAlive) clearInterval(keepAlive);
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
