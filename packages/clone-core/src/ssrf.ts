const BLOCKED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::",
  "::1",
  "metadata.google.internal",
  "metadata.goog",
]);

function ipv4ToInt(parts: number[]): number {
  return ((parts[0] ?? 0) << 24) | ((parts[1] ?? 0) << 16) | ((parts[2] ?? 0) << 8) | (parts[3] ?? 0);
}

function parseIpv4(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (parts.some((n) => n > 255)) return null;
  return parts;
}

function inCidr(ip: number, base: number, bits: number): boolean {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ip >>> 0 & mask) === (base >>> 0 & mask);
}

export function isPrivateIpv4(host: string): boolean {
  const parts = parseIpv4(host);
  if (!parts) return false;
  const ip = ipv4ToInt(parts) >>> 0;
  return (
    inCidr(ip, ipv4ToInt([127, 0, 0, 0]), 8) ||
    inCidr(ip, ipv4ToInt([10, 0, 0, 0]), 8) ||
    inCidr(ip, ipv4ToInt([172, 16, 0, 0]), 12) ||
    inCidr(ip, ipv4ToInt([192, 168, 0, 0]), 16) ||
    inCidr(ip, ipv4ToInt([169, 254, 0, 0]), 16) ||
    inCidr(ip, ipv4ToInt([100, 64, 0, 0]), 10) ||
    inCidr(ip, ipv4ToInt([0, 0, 0, 0]), 8) ||
    inCidr(ip, ipv4ToInt([192, 0, 2, 0]), 24)
  );
}

function isPrivateIpv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "::1" || h === "::") return true;
  if (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
  if (h.startsWith("::ffff:")) {
    const mapped = h.slice("::ffff:".length);
    return isPrivateIpv4(mapped);
  }
  return false;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, "").replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTS.has(host)) return true;
  if (host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host.endsWith(".arpa") || host.endsWith(".home") || host.endsWith(".lan")) return true;
  if (isPrivateIpv4(host) || isPrivateIpv6(host)) return true;
  return false;
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

export function assertSafeFetchUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError("Only http and https URLs are allowed");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("URLs with credentials are not allowed");
  }
  if (isBlockedHostname(url.hostname)) {
    throw new UnsafeUrlError("That host is not allowed");
  }
  return url;
}
