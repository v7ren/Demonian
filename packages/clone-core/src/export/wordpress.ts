import type { SiteManifest, VirtualFile } from "../types";
import type { BlobStore } from "../store";
import { wordpressTemplateFiles } from "@demonian/templates";

function toPosix(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

function capturedPath(path: string): string {
  if (path === "/") return "index.html";
  return toPosix(path);
}

export async function exportWordpress(manifest: SiteManifest, store: BlobStore): Promise<VirtualFile[]> {
  const files: VirtualFile[] = [];
  const templates = wordpressTemplateFiles(manifest);
  for (const [path, contents] of Object.entries(templates)) {
    files.push({ path, data: new TextEncoder().encode(contents) });
  }

  files.push({
    path: "captured/manifest.json",
    data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
  });

  const rows = await store.list();
  for (const row of rows) {
    if (row.url.endsWith("::__body")) continue;
    const page = manifest.pages.find((p) => p.url === row.url);
    if (page) {
      files.push({
        path: `captured/${capturedPath(page.path)}`,
        data: await blobToBytes(row.blob),
      });
      continue;
    }
    files.push({
      path: `captured/${toPosix(row.path)}`,
      data: await blobToBytes(row.blob),
    });
  }

  return files;
}
