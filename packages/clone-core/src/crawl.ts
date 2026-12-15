import { DEFAULT_CONCURRENCY, DEFAULT_MAX_BYTES, DEFAULT_MAX_PAGES, type CrawlEvent, type CrawlOptions, type PageRecord, type SiteManifest } from "./types";
import { BlobStore } from "./store";
import { proxyFetch } from "./proxy-fetch";
import { collectCssAssetUrls, rewriteCssText, rewriteHtmlDocument, type UrlMap } from "./rewrite";
import { extractHtmlRefs, isWeeblyDocument, looksLikeSpa } from "./extract";
import {
  bodyFileForPath,
  canonicalizePageUrl,
  canonicalizeSameSitePage,
  isCssContentType,
  isHtmlContentType,
  isLikelyAssetPath,
  isVendorHost,
  localPathForAsset,
  localPathForPage,
  pageQueueKey,
  sameSite,
  shouldSkipPath,
  urlKey,
} from "./url";
import { shouldSkipWeeblyUrl } from "./weebly";

export type CrawlHandle = {
  store: BlobStore;
  crawlId: string;
  abort: () => void;
};

function emit(onEvent: (e: CrawlEvent) => void, event: CrawlEvent): void {
  onEvent(event);
}

function defaultOptions(partial: Partial<CrawlOptions> & Pick<CrawlOptions, "startUrl" | "proxyUrl">): CrawlOptions {
  return {
    maxPages: DEFAULT_MAX_PAGES,
    maxBytes: DEFAULT_MAX_BYTES,
    downloadVendor: true,
    stripTrackers: true,
    formEndpoint: "",
    concurrency: DEFAULT_CONCURRENCY,
    ...partial,
  };
}

class Pool {
  private active = 0;
  private readonly q: Array<() => void> = [];
  constructor(private readonly size: number) {}
  get inflight(): number {
    return this.active;
  }
  run<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const start = () => {
        this.active += 1;
        fn().then(
          (value) => {
            this.active -= 1;
            const next = this.q.shift();
            if (next) next();
            resolve(value);
          },
          (err: unknown) => {
            this.active -= 1;
            const next = this.q.shift();
            if (next) next();
            reject(err);
          },
        );
      };
      if (this.active < this.size) start();
      else this.q.push(start);
    });
  }
}

export async function crawlSite(
  partial: Partial<CrawlOptions> & Pick<CrawlOptions, "startUrl" | "proxyUrl">,
  onEvent: (e: CrawlEvent) => void,
): Promise<{ manifest: SiteManifest; store: BlobStore; crawlId: string }> {
  const options = defaultOptions(partial);
  const start = canonicalizePageUrl(options.startUrl);
  if (!start) throw new Error("Invalid start URL");
  const origin = new URL(start.origin);
  const crawlId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = new BlobStore(crawlId);
  await store.clear();

  const controller = new AbortController();
  const pageQueue: string[] = [];
  const queued = new Set<string>();
  const fetched = new Set<string>();
  const assetQueue: string[] = [];
  const pageKeys = new Set<string>();
  const seenPagePaths = new Set<string>();
  const urlMap: UrlMap = new Map();
  let bytes = 0;
  let spaWarning = false;
  let isWeebly = false;
  const notes: string[] = [];

  const enqueuePage = (href: string) => {
    const url = canonicalizePageUrl(href, start.href);
    if (!url) return;
    if (isLikelyAssetPath(url.pathname)) {
      enqueueAsset(href, start.href);
      return;
    }
    if (!sameSite(url, origin)) return;
    if (shouldSkipPath(url.pathname) || shouldSkipWeeblyUrl(url)) {
      emit(onEvent, { type: "skip", url: url.href, reason: "weebly-internal" });
      return;
    }
    const canonical = canonicalizeSameSitePage(url, origin);
    const key = canonical.href;
    const path = localPathForPage(canonical, origin);
    if (seenPagePaths.has(path)) return;
    if (queued.has(key) || fetched.has(key)) return;
    queued.add(key);
    queued.add(urlKey(url));
    pageQueue.push(key);
  };

  const enqueueAsset = (href: string, from: string) => {
    const url = canonicalizePageUrl(href, from);
    if (!url) return;
    if (shouldSkipPath(url.pathname) && !url.pathname.toLowerCase().includes("generatemap")) {
      emit(onEvent, { type: "skip", url: url.href, reason: "blocked-path" });
      return;
    }
    if (shouldSkipWeeblyUrl(url) && !url.pathname.toLowerCase().includes("generatemap")) {
      emit(onEvent, { type: "skip", url: url.href, reason: "weebly-rpc" });
      return;
    }
    const vendor = isVendorHost(url.hostname);
    const site = sameSite(url, origin);
    if (!site && !vendor) return;
    if (vendor && !options.downloadVendor) return;
    if (vendor && url.hostname.includes("weebly.com") && url.pathname.toLowerCase().includes("generatemap")) {
      return;
    }
    if (vendor && url.hostname.includes("weebly.com") && url.pathname.includes("/weebly/apps/") && !url.pathname.includes("generateMap")) {
      return;
    }
    const key = urlKey(url);
    if (queued.has(key) || fetched.has(key)) return;
    queued.add(key);
    assetQueue.push(key);
  };

  enqueuePage(start.href);

  const pool = new Pool(Math.max(1, options.concurrency));
  const concurrency = Math.max(1, options.concurrency);

  const progress = () => {
    emit(onEvent, {
      type: "progress",
      pages: pageKeys.size,
      assets: Math.max(0, fetched.size - pageKeys.size),
      bytes,
      queue: pageQueue.length + assetQueue.length,
    });
  };

  const takeWork = (): { kind: "page" | "asset"; url: string } | null => {
    if (pageKeys.size >= options.maxPages && pageQueue.length > 0) {
      while (pageQueue.length > 0) {
        const skipped = pageQueue.shift();
        if (skipped) emit(onEvent, { type: "skip", url: skipped, reason: "max-pages" });
      }
    }
    if (pageKeys.size < options.maxPages && pageQueue.length > 0) {
      const url = pageQueue.shift();
      if (url) return { kind: "page", url };
    }
    const asset = assetQueue.shift();
    if (asset) return { kind: "asset", url: asset };
    return null;
  };

  await new Promise<void>((resolve) => {
    let stopped = false;
    const finish = () => {
      if (stopped) return;
      stopped = true;
      resolve();
    };

    const process = async (work: { kind: "page" | "asset"; url: string }): Promise<void> => {
      const target = work.url;
      if (fetched.has(target)) return;
      try {
        const result = await proxyFetch(options.proxyUrl, target, { signal: controller.signal });
        fetched.add(target);
        queued.add(target);
        const size = result.blob.size;
        if (bytes + size > options.maxBytes) {
          emit(onEvent, { type: "skip", url: target, reason: "max-bytes" });
          emit(onEvent, { type: "warn", message: "Reached max download size" });
          return;
        }
        bytes += size;
        const finalUrl = canonicalizePageUrl(result.finalUrl) ?? new URL(target);
        const html = isHtmlContentType(result.contentType, finalUrl.pathname);
        const treatAsPage = work.kind === "page" && html;

        const path = treatAsPage ? localPathForPage(finalUrl, origin) : localPathForAsset(finalUrl, origin);
        urlMap.set(target, path);
        urlMap.set(urlKey(finalUrl), path);
        const noQuery = new URL(finalUrl.href);
        noQuery.search = "";
        urlMap.set(noQuery.href, path);
        if (treatAsPage) {
          urlMap.set(pageQueueKey(finalUrl, origin), path);
        }

        const duplicatePage = treatAsPage && seenPagePaths.has(path);
        if (treatAsPage && !duplicatePage) seenPagePaths.add(path);

        if (duplicatePage) {
          emit(onEvent, { type: "skip", url: target, reason: "duplicate-path" });
          progress();
          return;
        }

        await store.put({
          url: target,
          path,
          contentType: result.contentType,
          blob: result.blob,
        });

        if (treatAsPage) {
          pageKeys.add(target);
          const text = await result.blob.text();
          const doc = new DOMParser().parseFromString(text, "text/html");
          if (isWeeblyDocument(doc, text)) isWeebly = true;
          if (looksLikeSpa(doc)) spaWarning = true;
          const refs = extractHtmlRefs(doc, finalUrl.href);
          for (const href of refs.pageHrefs) enqueuePage(href);
          for (const href of refs.assetHrefs) enqueueAsset(href, finalUrl.href);
          emit(onEvent, { type: "page", url: target, status: result.status, path });
        } else {
          if (isCssContentType(result.contentType, finalUrl.pathname)) {
            const text = await result.blob.text();
            for (const href of collectCssAssetUrls(text, finalUrl.href)) {
              enqueueAsset(href, finalUrl.href);
            }
          }
          emit(onEvent, { type: "asset", url: target, bytes: size, path });
        }
        progress();
      } catch (err) {
        fetched.add(target);
        const message = err instanceof Error ? err.message : String(err);
        emit(onEvent, { type: "error", url: target, message });
      }
    };

    const pump = () => {
      if (stopped) return;
      if (bytes >= options.maxBytes) {
        if (pool.inflight === 0) finish();
        return;
      }
      while (pool.inflight < concurrency) {
        const work = takeWork();
        if (!work) break;
        void pool.run(() => process(work)).then(() => {
          pump();
          if (pool.inflight === 0 && pageQueue.length === 0 && assetQueue.length === 0) {
            finish();
          }
        });
      }
      if (pool.inflight === 0 && pageQueue.length === 0 && assetQueue.length === 0) {
        finish();
      }
    };

    pump();
  });

  const rows = await store.list();
  const pageRows = rows.filter((r) => pageKeys.has(r.url));

  for (const row of rows) {
    if (!isCssContentType(row.contentType, row.path)) continue;
    const text = await row.blob.text();
    const rewritten = rewriteCssText(text, row.url, urlMap, origin);
    if (rewritten !== text) {
      await store.put({
        url: row.url,
        path: row.path,
        contentType: "text/css; charset=utf-8",
        blob: new Blob([rewritten], { type: "text/css; charset=utf-8" }),
      });
    }
  }

  const pages: PageRecord[] = [];
  const allNotes = [...notes];
  const styleSet = new Set<string>();
  const scriptSet = new Set<string>();
  let htmlLang = "en";

  for (const row of pageRows) {
    if (pages.some((p) => p.path === row.path)) continue;
    const text = await row.blob.text();
    const rewritten = rewriteHtmlDocument(text, row.url, urlMap, origin, {
      formEndpoint: options.formEndpoint,
      stripTrackers: options.stripTrackers,
      isWeebly,
    });
    allNotes.push(...rewritten.notes);
    const bodyFile = bodyFileForPath(row.path);
    const blob = new Blob([rewritten.html], { type: "text/html; charset=utf-8" });
    await store.put({
      url: row.url,
      path: row.path,
      contentType: "text/html; charset=utf-8",
      blob,
    });
    await store.put({
      url: `${row.url}::__body`,
      path: `/__body/${bodyFile}`,
      contentType: "text/html; charset=utf-8",
      blob: new Blob([rewritten.bodyHtml], { type: "text/html; charset=utf-8" }),
    });
    for (const href of rewritten.styleHrefs) styleSet.add(href);
    for (const src of rewritten.scriptSrcs) scriptSet.add(src);
    htmlLang = rewritten.htmlLang || htmlLang;
    pages.push({
      url: row.url,
      path: row.path,
      title: rewritten.title,
      description: rewritten.description,
      ogImage: rewritten.ogImage,
      bodyClass: rewritten.bodyClass,
      htmlLang: rewritten.htmlLang,
      bodyFile,
      styleHrefs: rewritten.styleHrefs,
      scriptSrcs: rewritten.scriptSrcs,
    });
  }

  if (spaWarning) {
    allNotes.push(
      "This site looks JavaScript-rendered. Fetch-only cloning may miss content. Weebly HTML sites are fine; Wix/SPA sites need a later headless renderer.",
    );
  }
  if (isWeebly) {
    allNotes.push("Detected Weebly. Vendor CSS/JS were localized so the clone survives editmysite.com going away.");
  }

  const latest = await store.list();
  const manifest: SiteManifest = {
    startUrl: start.href,
    origin: origin.origin,
    crawledAt: new Date().toISOString(),
    isWeebly,
    spaWarning,
    htmlLang,
    pages: pages.sort((a, b) => a.path.localeCompare(b.path)),
    assets: latest
      .filter((r) => !r.url.endsWith("::__body"))
      .map((r) => ({
        url: r.url,
        path: r.path,
        contentType: r.contentType,
        bytes: r.blob.size,
        kind: pageKeys.has(r.url) ? "page" : "asset",
      })),
    globalStyles: [...styleSet],
    globalScripts: [...scriptSet].filter((s) => !/google-analytics|zotabox|snowday/i.test(s)),
    notes: [...new Set(allNotes)],
    totalBytes: bytes,
  };

  emit(onEvent, { type: "done", manifest });
  return { manifest, store, crawlId };
}

export { defaultOptions };
