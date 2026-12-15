export const DEFAULT_MAX_PAGES = 80;
export const DEFAULT_MAX_BYTES = 250 * 1024 * 1024;
export const DEFAULT_CONCURRENCY = 4;
export const DEFAULT_MAX_BODY_BYTES = 20 * 1024 * 1024;

export type CrawlOptions = {
  startUrl: string;
  proxyUrl: string;
  maxPages: number;
  maxBytes: number;
  downloadVendor: boolean;
  stripTrackers: boolean;
  formEndpoint: string;
  concurrency: number;
};

export type CrawlEvent =
  | { type: "page"; url: string; status: number; path: string }
  | { type: "asset"; url: string; bytes: number; path: string }
  | { type: "skip"; url: string; reason: string }
  | { type: "error"; url: string; message: string }
  | { type: "warn"; message: string }
  | {
      type: "progress";
      pages: number;
      assets: number;
      bytes: number;
      queue: number;
    }
  | { type: "done"; manifest: SiteManifest };

export type PageRecord = {
  url: string;
  path: string;
  title: string;
  description: string;
  ogImage: string | null;
  bodyClass: string;
  htmlLang: string;
  bodyFile: string;
  styleHrefs: string[];
  scriptSrcs: string[];
};

export type AssetRecord = {
  url: string;
  path: string;
  contentType: string;
  bytes: number;
  kind: "page" | "asset";
};

export type SiteManifest = {
  startUrl: string;
  origin: string;
  crawledAt: string;
  isWeebly: boolean;
  spaWarning: boolean;
  htmlLang: string;
  pages: PageRecord[];
  assets: AssetRecord[];
  globalStyles: string[];
  globalScripts: string[];
  notes: string[];
  totalBytes: number;
};

export type StoredBlob = {
  url: string;
  path: string;
  contentType: string;
  blob: Blob;
};

export type VirtualFile = {
  path: string;
  data: Uint8Array;
};

export type ExportKind = "nextjs" | "wordpress" | "both";
