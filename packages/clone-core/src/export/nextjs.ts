import type { SiteManifest, VirtualFile } from "../types";
import type { BlobStore } from "../store";
import { nextjsTemplateFiles } from "@demonian/templates";

function toPosix(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

export async function exportNextjs(manifest: SiteManifest, store: BlobStore): Promise<VirtualFile[]> {
  const files: VirtualFile[] = [];
  const templates = nextjsTemplateFiles(manifest);

  for (const [path, contents] of Object.entries(templates)) {
    files.push({ path, data: new TextEncoder().encode(contents) });
  }

  files.push({
    path: "content/manifest.json",
    data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
  });

  const rows = await store.list();
  for (const row of rows) {
    if (row.url.endsWith("::__body")) {
      files.push({
        path: `content/pages/${toPosix(row.path.replace(/^\/__body\//, ""))}`,
        data: await blobToBytes(row.blob),
      });
      continue;
    }
    const page = manifest.pages.find((p) => p.url === row.url);
    if (page) {
      files.push({
        path: `content/full/${toPosix(page.bodyFile)}`,
        data: await blobToBytes(row.blob),
      });
      continue;
    }
    files.push({
      path: `public/${toPosix(row.path)}`,
      data: await blobToBytes(row.blob),
    });
  }

  return files;
}
