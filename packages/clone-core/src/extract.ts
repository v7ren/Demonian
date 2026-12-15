import { parseSrcset, resolveUrl } from "./url";

const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
const CSS_IMPORT_RE = /@import\s+(?:url\(\s*)?(['"]?)([^'"\s);]+)\1\s*\)?/gi;

export function extractCssUrls(css: string): string[] {
  const out: string[] = [];
  CSS_URL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CSS_URL_RE.exec(css))) {
    const u = match[2];
    if (u) out.push(u);
  }
  CSS_IMPORT_RE.lastIndex = 0;
  while ((match = CSS_IMPORT_RE.exec(css))) {
    const u = match[2];
    if (u) out.push(u);
  }
  return out;
}

export function rewriteCssUrls(css: string, replacer: (raw: string) => string): string {
  const rewrite = (raw: string) => replacer(raw);
  let out = css.replace(CSS_URL_RE, (full, quote: string, inner: string) => {
    const next = rewrite(inner);
    if (next === inner) return full;
    const q = quote || '"';
    return `url(${q}${next}${q})`;
  });
  out = out.replace(CSS_IMPORT_RE, (full, quote: string, inner: string) => {
    const next = rewrite(inner);
    if (next === inner) return full;
    const q = quote || '"';
    return `@import url(${q}${next}${q})`;
  });
  return out;
}

const ATTRS = ["src", "href", "poster", "data-src", "data-bg", "data-image", "data-background"] as const;

export type ExtractedRefs = {
  pageHrefs: string[];
  assetHrefs: string[];
};

export function extractHtmlRefs(doc: Document, pageUrl: string): ExtractedRefs {
  const pageHrefs: string[] = [];
  const assetHrefs: string[] = [];

  const pushAsset = (raw: string | null) => {
    if (!raw) return;
    const url = resolveUrl(raw, pageUrl);
    if (url) assetHrefs.push(url.href);
  };

  const pushPage = (raw: string | null) => {
    if (!raw) return;
    const url = resolveUrl(raw, pageUrl);
    if (url) pageHrefs.push(url.href);
  };

  for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
    pushPage(a.getAttribute("href"));
  }

  for (const el of Array.from(doc.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(",")))) {
    for (const attr of ATTRS) {
      if (el.hasAttribute(attr)) {
        if (el.tagName === "A" && attr === "href") continue;
        pushAsset(el.getAttribute(attr));
      }
    }
  }

  for (const el of Array.from(doc.querySelectorAll("[srcset], [data-srcset]"))) {
    const srcset = el.getAttribute("srcset") || el.getAttribute("data-srcset") || "";
    for (const u of parseSrcset(srcset)) pushAsset(u);
  }

  for (const el of Array.from(doc.querySelectorAll("[style]"))) {
    const style = el.getAttribute("style") || "";
    for (const u of extractCssUrls(style)) pushAsset(u);
  }

  for (const meta of Array.from(doc.querySelectorAll("meta[content]"))) {
    const name = (meta.getAttribute("property") || meta.getAttribute("name") || "").toLowerCase();
    if (name.includes("image") || name === "og:url") {
      pushAsset(meta.getAttribute("content"));
    }
  }

  for (const iframe of Array.from(doc.querySelectorAll("iframe[src]"))) {
    pushAsset(iframe.getAttribute("src"));
  }

  return { pageHrefs, assetHrefs };
}

export function looksLikeSpa(doc: Document): boolean {
  const text = (doc.body?.innerText || "").replace(/\s+/g, " ").trim();
  const roots = doc.querySelectorAll("#root, #__next, #app, [data-reactroot]");
  const wsite = doc.querySelectorAll("[class*='wsite'], [id*='wsite']").length;
  if (wsite > 5) return false;
  if (text.length < 180 && roots.length > 0) return true;
  if (text.length < 80 && doc.querySelectorAll("script[src]").length >= 4) return true;
  return false;
}

export function isWeeblyDocument(doc: Document, html: string): boolean {
  if (doc.querySelector("[class*='wsite'], [id*='wsite']")) return true;
  if (/editmysite\.com|weebly\.com|STYLE_PREFIX\s*=\s*'wsite'/.test(html)) return true;
  return false;
}
