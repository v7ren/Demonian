export type ProxyFetchResult = {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  blob: Blob;
};

function joinProxy(proxyUrl: string, target: string): string {
  const base = proxyUrl.trim();
  const encoded = encodeURIComponent(target);
  if (base.includes("?")) {
    return `${base}&url=${encoded}`;
  }
  if (base.endsWith("/fetch") || base.endsWith("/fetch/")) {
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}url=${encoded}`;
  }
  const trimmed = base.endsWith("/") ? base.slice(0, -1) : base;
  return `${trimmed}?url=${encoded}`;
}

export async function proxyFetch(proxyUrl: string, target: string, init?: RequestInit): Promise<ProxyFetchResult> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await fetch(joinProxy(proxyUrl, target), {
      method: "GET",
      ...init,
    });
    if (res.status === 429) {
      await delay(400 * (attempt + 1) * (attempt + 1));
      lastError = new Error(`Proxy 429 for ${target}`);
      continue;
    }
    if (!res.ok) {
      let detail = "";
      try {
        detail = (await res.text()).slice(0, 200);
      } catch {
        detail = "";
      }
      throw new Error(`Proxy ${res.status} for ${target}${detail ? `: ${detail}` : ""}`);
    }
    const finalUrl = res.headers.get("x-final-url") || target;
    const contentType = res.headers.get("content-type") || "application/octet-stream";
    const blob = await res.blob();
    return { url: target, finalUrl, status: res.status, contentType, blob };
  }
  throw lastError ?? new Error(`Proxy failed for ${target}`);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
