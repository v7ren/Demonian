import { handleProxyRequest } from "@demonian/clone-core/proxy-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function allowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS || process.env.NEXT_PUBLIC_ALLOWED_ORIGINS || "http://localhost:3000";
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

export function OPTIONS(req: Request): Promise<Response> {
  return handleProxyRequest(req, { allowedOrigins: allowedOrigins() });
}

export function GET(req: Request): Promise<Response> {
  return handleProxyRequest(req, { allowedOrigins: allowedOrigins() });
}
