import { handleProxyRequest } from "@demonian/clone-core/proxy-handler";

export interface Env {
  ALLOWED_ORIGINS?: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const allowedOrigins = (env.ALLOWED_ORIGINS || "http://localhost:3000")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const url = new URL(req.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response("demonian-proxy", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    if (url.pathname !== "/fetch" && url.pathname !== "/fetch/") {
      return new Response(JSON.stringify({ error: "Not found. Use GET /fetch?url=" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return handleProxyRequest(req, { allowedOrigins });
  },
};
