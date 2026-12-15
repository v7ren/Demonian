import { assertSafeFetchUrl, isBlockedHostname, UnsafeUrlError } from "./ssrf";

export const PROXY_MAX_BODY_BYTES = 20 * 1024 * 1024;
export const PROXY_TIMEOUT_MS = 25_000;
export const PROXY_RATE_LIMIT = 480;
export const PROXY_RATE_WINDOW_MS = 60_000;

const hits = new Map<string, number[]>();

function clientIp(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const windowStart = now - PROXY_RATE_WINDOW_MS;
  const prev = (hits.get(ip) ?? []).filter((t) => t > windowStart);
  if (prev.length >= PROXY_RATE_LIMIT) {
    hits.set(ip, prev);
    return true;
  }
  prev.push(now);
  hits.set(ip, prev);
  return false;
}

function allowOrigin(req: Request, allowedOrigins: string[]): string | null {
  const origin = req.headers.get("origin");
  if (!origin) return allowedOrigins[0] ?? "*";
  if (allowedOrigins.includes("*")) return origin;
  if (allowedOrigins.includes(origin)) return origin;
  return null;
}

function corsHeaders(allow: string | null): HeadersInit {
  return {
    "access-control-allow-origin": allow ?? "null",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-expose-headers": "x-final-url, content-type, content-length",
    vary: "origin",
  };
}

function json(body: unknown, status: number, allow: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...corsHeaders(allow),
    },
  });
}

export async function handleProxyRequest(
  req: Request,
  env: { allowedOrigins: string[] },
): Promise<Response> {
  const allow = allowOrigin(req, env.allowedOrigins);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(allow) });
  }

  if (allow === null) {
    return json({ error: "Origin not allowed" }, 403, "null");
  }

  if (req.method !== "GET") {
    return json({ error: "GET only" }, 405, allow);
  }

  if (rateLimited(clientIp(req))) {
    return json({ error: "Rate limited" }, 429, allow);
  }

  const incoming = new URL(req.url);
  const targetRaw = incoming.searchParams.get("url");
  if (!targetRaw) {
    return json({ error: "Missing url query parameter" }, 400, allow);
  }

  let target: URL;
  try {
    target = assertSafeFetchUrl(targetRaw);
  } catch (err) {
    const message = err instanceof UnsafeUrlError ? err.message : "Unsafe URL";
    return json({ error: message }, 400, allow);
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), PROXY_TIMEOUT_MS);

  try {
    const upstream = await fetch(target.href, {
      method: "GET",
      redirect: "follow",
      signal: ac.signal,
      headers: {
        accept: req.headers.get("accept") || "*/*",
        "user-agent":
          req.headers.get("user-agent") ||
          "DemonianClone/0.1 (+https://github.com/demonian)",
      },
    });

    const finalUrl = new URL(upstream.url);
    if (isBlockedHostname(finalUrl.hostname)) {
      return json({ error: "Redirected to a blocked host" }, 400, allow);
    }

    const lengthHeader = upstream.headers.get("content-length");
    if (lengthHeader && Number(lengthHeader) > PROXY_MAX_BODY_BYTES) {
      return json({ error: "Response too large" }, 413, allow);
    }

    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > PROXY_MAX_BODY_BYTES) {
      return json({ error: "Response too large" }, 413, allow);
    }

    const headers = new Headers();
    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    headers.set("content-type", contentType);
    headers.set("x-final-url", finalUrl.href);
    headers.set("cache-control", "no-store");
    const cors = corsHeaders(allow);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);

    return new Response(buf, {
      status: upstream.ok ? 200 : upstream.status,
      headers,
    });
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    return json({ error: aborted ? "Upstream timeout" : "Upstream fetch failed" }, aborted ? 504 : 502, allow);
  } finally {
    clearTimeout(timer);
  }
}
