import { strToU8, zip } from "fflate";
import type { VirtualFile } from "../types";

export async function filesToZip(files: VirtualFile[]): Promise<Uint8Array> {
  const tree: Record<string, Uint8Array> = {};
  for (const file of files) {
    const path = file.path.replace(/^\/+/, "").replace(/\\/g, "/");
    tree[path] = file.data;
  }
  return await new Promise((resolve, reject) => {
    zip(tree, { level: 6 }, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

export function textFile(path: string, contents: string): VirtualFile {
  return { path, data: strToU8(contents) };
}

export function downloadBlob(filename: string, bytes: Uint8Array, mime = "application/zip"): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function writeToDirectory(root: FileSystemDirectoryHandle, files: VirtualFile[]): Promise<void> {
  for (const file of files) {
    const parts = file.path.replace(/^\/+/, "").split("/").filter(Boolean);
    const name = parts.pop();
    if (!name) continue;
    let dir = root;
    for (const part of parts) {
      dir = await dir.getDirectoryHandle(part, { create: true });
    }
    const handle = await dir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    const copy = new Uint8Array(file.data.byteLength);
    copy.set(file.data);
    await writable.write(copy);
    await writable.close();
  }
}
