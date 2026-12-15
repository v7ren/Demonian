import type { SiteManifest } from "./types";
import type { BlobStore } from "./store";
import { rewriteCssUrls } from "./extract";

function applyPathMap(text: string, pathToUrl: Map<string, string>): string {
  const paths = [...pathToUrl.keys()].filter((p) => p !== "/").sort((a, b) => b.length - a.length);
  let out = text;
  for (const p of paths) {
    const blob = pathToUrl.get(p);
    if (!blob) continue;
    out = out.split(p).join(blob);
  }
  return out;
}

export async function buildPreviewHtml(
  manifest: SiteManifest,
  store: BlobStore,
  pagePath: string,
): Promise<{ html: string; revoke: () => void }> {
  const created: string[] = [];
  const rows = await store.list();
  const pathToBlobUrl = new Map<string, string>();

  for (const row of rows) {
    if (row.url.endsWith("::__body")) continue;
    if (row.contentType.includes("text/css") || row.path.endsWith(".css")) continue;
    const url = URL.createObjectURL(row.blob);
    created.push(url);
    pathToBlobUrl.set(row.path, url);
  }

  for (const row of rows) {
    if (!(row.contentType.includes("text/css") || row.path.endsWith(".css"))) continue;
    const css = applyPathMap(await row.blob.text(), pathToBlobUrl);
    const rewritten = rewriteCssUrls(css, (raw) => {
      const hit = pathToBlobUrl.get(raw) || pathToBlobUrl.get(raw.split("?")[0] ?? raw);
      return hit || raw;
    });
    const url = URL.createObjectURL(new Blob([rewritten], { type: "text/css" }));
    created.push(url);
    pathToBlobUrl.set(row.path, url);
  }

  const page = manifest.pages.find((p) => p.path === pagePath) ?? manifest.pages[0];
  if (!page) {
    return {
      html: "<!DOCTYPE html><title>No pages</title><p>No pages captured.</p>",
      revoke: () => created.forEach((u) => URL.revokeObjectURL(u)),
    };
  }
  const row = rows.find((r) => r.url === page.url);
  const rawHtml = row ? await row.blob.text() : "<p>Missing page blob</p>";
  const html = applyPathMap(rawHtml, pathToBlobUrl);

  return {
    html,
    revoke: () => created.forEach((u) => URL.revokeObjectURL(u)),
  };
}
