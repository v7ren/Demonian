"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_PAGES,
  buildPreviewHtml,
  crawlSite,
  downloadBlob,
  exportNextjs,
  exportWordpress,
  filesToZip,
  writeToDirectory,
  type BlobStore,
  type CrawlEvent,
  type ExportKind,
  type SiteManifest,
} from "@demonian/clone-core";

type Phase = "idle" | "crawling" | "ready" | "exporting";

type LogLine = {
  id: number;
  text: string;
  tone: "info" | "ok" | "warn" | "err";
};

function proxyUrl(): string {
  return process.env.NEXT_PUBLIC_PROXY_URL || "/api/fetch";
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function toneFor(event: CrawlEvent): LogLine["tone"] {
  switch (event.type) {
    case "error":
      return "err";
    case "skip":
    case "warn":
      return "warn";
    case "page":
    case "done":
      return "ok";
    case "asset":
    case "progress":
      return "info";
    default: {
      const _never: never = event;
      return _never;
    }
  }
}

function lineFor(event: CrawlEvent): string | null {
  switch (event.type) {
    case "page":
      return `page ${event.path} (${event.status})`;
    case "asset":
      return `asset ${event.path} ${formatBytes(event.bytes)}`;
    case "skip":
      return `skip ${event.url} — ${event.reason}`;
    case "error":
      return `error ${event.url} — ${event.message}`;
    case "warn":
      return event.message;
    case "progress":
      return null;
    case "done":
      return `done — ${event.manifest.pages.length} pages, ${formatBytes(event.manifest.totalBytes)}`;
    default: {
      const _never: never = event;
      return _never;
    }
  }
}

export function CopierApp() {
  const [url, setUrl] = useState("https://example.com/");
  const [maxPages, setMaxPages] = useState(DEFAULT_MAX_PAGES);
  const [maxMb, setMaxMb] = useState(Math.round(DEFAULT_MAX_BYTES / (1024 * 1024)));
  const [downloadVendor, setDownloadVendor] = useState(true);
  const [stripTrackers, setStripTrackers] = useState(true);
  const [formEndpoint, setFormEndpoint] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [pages, setPages] = useState(0);
  const [assets, setAssets] = useState(0);
  const [bytes, setBytes] = useState(0);
  const [queue, setQueue] = useState(0);
  const [manifest, setManifest] = useState<SiteManifest | null>(null);
  const [previewPath, setPreviewPath] = useState("/");
  const [previewHtml, setPreviewHtml] = useState("");
  const [exportKind, setExportKind] = useState<ExportKind>("both");
  const [exportNote, setExportNote] = useState("");
  const storeRef = useRef<BlobStore | null>(null);
  const revokeRef = useRef<(() => void) | null>(null);
  const logId = useRef(0);

  const pushLog = (text: string, tone: LogLine["tone"]) => {
    const id = ++logId.current;
    setLogs((prev) => {
      const next = [...prev, { id, text, tone }];
      return next.length > 400 ? next.slice(-400) : next;
    });
  };

  const onEvent = (event: CrawlEvent) => {
    if (event.type === "progress") {
      setPages(event.pages);
      setAssets(event.assets);
      setBytes(event.bytes);
      setQueue(event.queue);
      return;
    }
    const line = lineFor(event);
    if (line) pushLog(line, toneFor(event));
    if (event.type === "done") {
      setManifest(event.manifest);
    }
  };

  const startCrawl = async () => {
    setPhase("crawling");
    setLogs([]);
    setManifest(null);
    setPreviewHtml("");
    setPages(0);
    setAssets(0);
    setBytes(0);
    setQueue(0);
    setExportNote("");
    try {
      const result = await crawlSite(
        {
          startUrl: url,
          proxyUrl: proxyUrl(),
          maxPages,
          maxBytes: maxMb * 1024 * 1024,
          downloadVendor,
          stripTrackers,
          formEndpoint,
          concurrency: 4,
        },
        onEvent,
      );
      storeRef.current = result.store;
      setManifest(result.manifest);
      setPreviewPath(result.manifest.pages[0]?.path || "/");
      setPhase("ready");
    } catch (err) {
      pushLog(err instanceof Error ? err.message : String(err), "err");
      setPhase("idle");
    }
  };

  useEffect(() => {
    const store = storeRef.current;
    if (!manifest || !store) return;
    let cancelled = false;
    revokeRef.current?.();
    void buildPreviewHtml(manifest, store, previewPath).then((built) => {
      if (cancelled) {
        built.revoke();
        return;
      }
      revokeRef.current = built.revoke;
      setPreviewHtml(built.html);
    });
    return () => {
      cancelled = true;
    };
  }, [manifest, previewPath]);

  const busy = phase === "crawling" || phase === "exporting";

  const exportFiles = async (kind: ExportKind) => {
    if (!manifest || !storeRef.current) return [];
    if (kind === "nextjs") return exportNextjs(manifest, storeRef.current);
    if (kind === "wordpress") return exportWordpress(manifest, storeRef.current);
    if (kind === "both") {
      const next = await exportNextjs(manifest, storeRef.current);
      const wp = await exportWordpress(manifest, storeRef.current);
      return [
        ...next.map((f) => ({ ...f, path: `nextjs/${f.path}` })),
        ...wp.map((f) => ({ ...f, path: `wordpress/${f.path}` })),
      ];
    }
    const _never: never = kind;
    return _never;
  };

  const previewPages = useMemo(() => {
    const seen = new Set<string>();
    const unique: SiteManifest["pages"] = [];
    for (const page of manifest?.pages ?? []) {
      if (seen.has(page.path)) continue;
      seen.add(page.path);
      unique.push(page);
    }
    return unique;
  }, [manifest]);

  const zipName = useMemo(() => {
    try {
      const host = new URL(url).hostname.replace(/^www\./, "");
      if (exportKind === "nextjs") return `${host}-nextjs.zip`;
      if (exportKind === "wordpress") return `${host}-wordpress.zip`;
      return `${host}-demonian.zip`;
    } catch {
      return "demonian-export.zip";
    }
  }, [url, exportKind]);

  const runExportZip = async () => {
    if (!manifest) return;
    setPhase("exporting");
    setExportNote("Building zip…");
    try {
      const files = await exportFiles(exportKind);
      const zip = await filesToZip(files);
      downloadBlob(zipName, zip);
      setExportNote(`Downloaded ${zipName} (${files.length} files)`);
    } catch (err) {
      setExportNote(err instanceof Error ? err.message : String(err));
    } finally {
      setPhase("ready");
    }
  };

  const runExportFolder = async () => {
    if (!manifest || !window.showDirectoryPicker) {
      setExportNote("Folder save needs Chrome or Edge.");
      return;
    }
    setPhase("exporting");
    setExportNote("Writing folder…");
    try {
      const dir = await window.showDirectoryPicker({ mode: "readwrite" });
      const files = await exportFiles(exportKind);
      await writeToDirectory(dir, files);
      setExportNote(`Wrote ${files.length} files to the selected folder`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.toLowerCase().includes("abort")) setExportNote("Folder save cancelled");
      else setExportNote(message);
    } finally {
      setPhase("ready");
    }
  };

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 py-10">
      <header className="mb-10 flex flex-col gap-3 border-b border-white/10 pb-8">
        <p className="font-mono text-xs uppercase tracking-[0.25em] text-ember-400">Demonian</p>
        <h1 className="text-4xl font-normal tracking-tight text-[#f6efe6]">Website copier</h1>
        <p className="max-w-2xl text-base leading-relaxed text-[#cbbba8]">
          Crawl a Weebly or HTML site in this browser, localize assets (including{" "}
          <span className="font-mono text-sm">editmysite.com</span>), then download a pixel-perfect Next.js or
          WordPress project. No crawl backend — only a GET proxy.
        </p>
      </header>

      <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-6">
          <label className="block">
            <span className="font-mono text-xs uppercase tracking-wider text-[#9a8b7a]">Start URL</span>
            <input
              className="mt-2 w-full rounded-sm border border-white/10 bg-ink-800 px-3 py-2 font-mono text-sm text-[#f6efe6] outline-none ring-ember-500/40 focus:ring-2"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={busy}
            />
          </label>

          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <span className="font-mono text-xs uppercase tracking-wider text-[#9a8b7a]">Max pages</span>
              <input
                type="number"
                min={1}
                max={500}
                className="mt-2 w-full rounded-sm border border-white/10 bg-ink-800 px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ember-500/40"
                value={maxPages}
                onChange={(e) => setMaxPages(Number(e.target.value) || 1)}
                disabled={busy}
              />
            </label>
            <label className="block">
              <span className="font-mono text-xs uppercase tracking-wider text-[#9a8b7a]">Max MB</span>
              <input
                type="number"
                min={10}
                max={1024}
                className="mt-2 w-full rounded-sm border border-white/10 bg-ink-800 px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ember-500/40"
                value={maxMb}
                onChange={(e) => setMaxMb(Number(e.target.value) || 10)}
                disabled={busy}
              />
            </label>
          </div>

          <label className="block">
            <span className="font-mono text-xs uppercase tracking-wider text-[#9a8b7a]">Form endpoint (optional)</span>
            <input
              className="mt-2 w-full rounded-sm border border-white/10 bg-ink-800 px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ember-500/40"
              placeholder="https://formspree.io/f/… or mailto:hello@example.com"
              value={formEndpoint}
              onChange={(e) => setFormEndpoint(e.target.value)}
              disabled={busy}
            />
          </label>

          <div className="flex flex-col gap-2 text-sm text-[#cbbba8]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={downloadVendor}
                onChange={(e) => setDownloadVendor(e.target.checked)}
                disabled={busy}
              />
              Download Weebly / Google Fonts vendor files
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={stripTrackers}
                onChange={(e) => setStripTrackers(e.target.checked)}
                disabled={busy}
              />
              Strip analytics, Zotabox, Weebly account scripts
            </label>
          </div>

          <button
            type="button"
            onClick={() => void startCrawl()}
            disabled={busy || !url.trim()}
            className="w-full rounded-sm bg-ember-500 px-4 py-3 text-sm font-medium tracking-wide text-white disabled:opacity-40"
          >
            {phase === "crawling" ? "Crawling…" : "Copy site"}
          </button>

          <div className="grid grid-cols-4 gap-2 font-mono text-xs text-[#9a8b7a]">
            <Stat label="pages" value={String(pages)} />
            <Stat label="assets" value={String(assets)} />
            <Stat label="size" value={formatBytes(bytes)} />
            <Stat label="queue" value={String(queue)} />
          </div>

          <div className="h-56 overflow-auto rounded-sm border border-white/10 bg-black/30 p-3 font-mono text-[11px] leading-5">
            {logs.length === 0 ? (
              <p className="text-[#6f655c]">Logs show up as the crawl runs.</p>
            ) : (
              logs.map((log) => (
                <p
                  key={log.id}
                  className={
                    log.tone === "err"
                      ? "text-red-400"
                      : log.tone === "warn"
                        ? "text-amber-300"
                        : log.tone === "ok"
                          ? "text-emerald-400"
                          : "text-[#cbbba8]"
                  }
                >
                  {log.text}
                </p>
              ))
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-end justify-between gap-3">
            <label className="flex-1">
              <span className="font-mono text-xs uppercase tracking-wider text-[#9a8b7a]">Preview page</span>
              <select
                className="mt-2 w-full rounded-sm border border-white/10 bg-ink-800 px-3 py-2 font-mono text-sm outline-none"
                value={previewPath}
                onChange={(e) => setPreviewPath(e.target.value)}
                disabled={!manifest}
              >
                {previewPages.map((p) => (
                  <option key={p.path} value={p.path}>
                    {p.path === "/" ? "/ (home)" : p.path} — {p.title.slice(0, 40)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="overflow-hidden rounded-sm border border-white/10 bg-white">
            {previewHtml ? (
              <iframe title="Clone preview" className="h-[420px] w-full bg-white" srcDoc={previewHtml} />
            ) : (
              <div className="flex h-[420px] items-center justify-center bg-ink-900 text-sm text-[#9a8b7a]">
                Preview appears after a crawl.
              </div>
            )}
          </div>

          {manifest ? (
            <div className="space-y-3 rounded-sm border border-white/10 p-4">
              <p className="font-mono text-xs uppercase tracking-wider text-ember-400">
                {manifest.isWeebly ? "Weebly site" : "HTML site"}
                {manifest.spaWarning ? " · SPA warning" : ""}
              </p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-[#cbbba8]">
                {manifest.notes.slice(0, 8).map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                {(["nextjs", "wordpress", "both"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setExportKind(kind)}
                    className={`rounded-sm border px-3 py-1.5 font-mono text-xs uppercase tracking-wide ${
                      exportKind === kind ? "border-ember-400 text-ember-400" : "border-white/15 text-[#9a8b7a]"
                    }`}
                  >
                    {kind === "nextjs" ? "Next.js" : kind === "wordpress" ? "WordPress" : "Both"}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void runExportZip()}
                  disabled={busy}
                  className="rounded-sm bg-[#f6efe6] px-4 py-2 text-sm text-ink-950 disabled:opacity-40"
                >
                  Download zip
                </button>
                <button
                  type="button"
                  onClick={() => void runExportFolder()}
                  disabled={busy}
                  className="rounded-sm border border-white/20 px-4 py-2 text-sm text-[#f6efe6] disabled:opacity-40"
                >
                  Save folder
                </button>
              </div>
              {exportNote ? <p className="font-mono text-xs text-[#9a8b7a]">{exportNote}</p> : null}
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-sm border border-white/10 px-2 py-2">
      <div className="text-[10px] uppercase tracking-wider">{label}</div>
      <div className="text-[#f6efe6]">{value}</div>
    </div>
  );
}
