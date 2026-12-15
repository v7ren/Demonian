export const VENDOR_HOST_RE =
  /(^|\.)(editmysite\.com|weebly\.com|weeblycloud\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/i;

export function isVendorHost(hostname: string): boolean {
  return VENDOR_HOST_RE.test(hostname);
}

export function stripHash(url: string): string {
  const i = url.indexOf("#");
  return i === -1 ? url : url.slice(0, i);
}

export function canonicalizePageUrl(raw: string, base?: string): URL | null {
  try {
    const url = new URL(stripHash(raw), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

export function sameSite(url: URL, origin: URL): boolean {
  const a = url.hostname.replace(/^www\./, "");
  const b = origin.hostname.replace(/^www\./, "");
  return a === b;
}

export function pathnameOf(url: URL): string {
  if (!url.pathname || url.pathname === "/") return "/";
  return url.pathname;
}

export function stripTrailingSlash(pathname: string): string {
  if (!pathname || pathname === "/") return "/";
  return pathname.replace(/\/+$/, "") || "/";
}

/** Collapse www/protocol/trailing-slash/query so the same HTML page is fetched once. */
export function canonicalizeSameSitePage(url: URL, origin: URL): URL {
  const copy = new URL(url.href);
  if (sameSite(copy, origin)) {
    copy.protocol = origin.protocol;
    copy.host = origin.host;
  }
  copy.hash = "";
  copy.search = "";
  copy.pathname = stripTrailingSlash(copy.pathname);
  return copy;
}

export function pageQueueKey(url: URL, origin: URL): string {
  return canonicalizeSameSitePage(url, origin).href;
}

export function localPathForPage(url: URL, origin: URL): string {
  if (sameSite(url, origin)) {
    const p = stripTrailingSlash(pathnameOf(url));
    return p === "/" ? "/" : p;
  }
  return `/vendor/${url.hostname}${stripTrailingSlash(url.pathname === "" ? "/" : url.pathname)}`;
}

export function localPathForAsset(url: URL, origin: URL): string {
  if (sameSite(url, origin)) {
    const p = pathnameOf(url);
    if (p === "/") return "/index-asset";
    return p;
  }
  return `/vendor/${url.hostname}${url.pathname === "" ? "/" : url.pathname}`;
}

export function bodyFileForPath(path: string): string {
  if (path === "/") return "index.html";
  const trimmed = path.replace(/^\//, "").replace(/\/$/, "");
  if (trimmed.endsWith(".html") || trimmed.endsWith(".htm")) return trimmed;
  return `${trimmed}.html`;
}

export function publicAssetPath(path: string): string {
  return path.startsWith("/") ? path.slice(1) : path;
}

export function urlKey(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = "";
  return copy.href;
}

export function urlKeyNoQuery(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = "";
  copy.search = "";
  return copy.href;
}

export function resolveUrl(raw: string, base: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return null;
  if (/^(javascript|mailto|tel|about):/i.test(trimmed)) return null;
  return canonicalizePageUrl(trimmed, base);
}

export function parseSrcset(srcset: string): string[] {
  return srcset
    .split(",")
    .map((part) => part.trim().split(/\s+/)[0])
    .filter((u): u is string => Boolean(u));
}

export function isLikelyAssetPath(pathname: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|ico|css|js|mjs|woff2?|ttf|otf|eot|mp4|webm|mp3|pdf|zip|map)(\?|$)/i.test(pathname);
}

export function shouldSkipPath(pathname: string): boolean {
  const p = pathname.toLowerCase();
  if (p.startsWith("/ajax/") || p === "/ajax") return true;
  if (p.startsWith("/apps/") || p === "/apps") return true;
  if (p.includes("/weebly/apps/generateMap.php")) return false;
  return false;
}

export function guessExtension(contentType: string, pathname: string): string {
  const fromPath = pathname.split(".").pop()?.toLowerCase();
  if (fromPath && fromPath.length <= 5 && !fromPath.includes("/")) return fromPath;
  if (contentType.includes("html")) return "html";
  if (contentType.includes("css")) return "css";
  if (contentType.includes("javascript")) return "js";
  if (contentType.includes("png")) return "png";
  if (contentType.includes("jpeg")) return "jpg";
  if (contentType.includes("webp")) return "webp";
  if (contentType.includes("gif")) return "gif";
  if (contentType.includes("svg")) return "svg";
  if (contentType.includes("woff2")) return "woff2";
  if (contentType.includes("woff")) return "woff";
  if (contentType.includes("json")) return "json";
  return "bin";
}

export function isHtmlContentType(contentType: string, pathname: string): boolean {
  if (contentType.includes("text/html") || contentType.includes("application/xhtml")) return true;
  if (contentType.includes("text/plain") && pathname.endsWith(".html")) return true;
  return false;
}

export function isCssContentType(contentType: string, pathname: string): boolean {
  return contentType.includes("text/css") || pathname.endsWith(".css");
}
