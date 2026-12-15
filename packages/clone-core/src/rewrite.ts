import { extractCssUrls, rewriteCssUrls } from "./extract";
import { resolveUrl, sameSite } from "./url";
import { applyWeeblyAdapters } from "./weebly";

export type UrlMap = Map<string, string>;

function lookup(map: UrlMap, url: URL): string | undefined {
  const href = url.href;
  const noQuery = new URL(url.href);
  noQuery.search = "";
  const noHash = new URL(url.href);
  noHash.hash = "";
  return map.get(href) || map.get(noHash.href) || map.get(noQuery.href);
}

function rewriteRawUrl(raw: string, base: string, map: UrlMap, origin: URL): string {
  const url = resolveUrl(raw, base);
  if (!url) return raw;
  const local = lookup(map, url);
  if (local) return local;
  if (sameSite(url, origin)) {
    return `${url.pathname}${url.search}`;
  }
  return raw;
}

const HTML_URL_ATTRS = ["src", "href", "poster", "data-src", "data-bg", "data-image", "data-background"] as const;

export function rewriteHtmlDocument(
  html: string,
  pageUrl: string,
  map: UrlMap,
  origin: URL,
  adapters: { formEndpoint: string; stripTrackers: boolean; isWeebly: boolean },
): {
  html: string;
  bodyHtml: string;
  bodyClass: string;
  title: string;
  description: string;
  ogImage: string | null;
  htmlLang: string;
  styleHrefs: string[];
  scriptSrcs: string[];
  notes: string[];
} {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const notes = adapters.isWeebly
    ? applyWeeblyAdapters(doc, { formEndpoint: adapters.formEndpoint, stripTrackers: adapters.stripTrackers })
    : adapters.stripTrackers
      ? applyWeeblyAdapters(doc, { formEndpoint: adapters.formEndpoint, stripTrackers: true })
      : [];

  for (const el of Array.from(doc.querySelectorAll(HTML_URL_ATTRS.map((a) => `[${a}]`).join(",")))) {
    for (const attr of HTML_URL_ATTRS) {
      const raw = el.getAttribute(attr);
      if (!raw) continue;
      el.setAttribute(attr, rewriteRawUrl(raw, pageUrl, map, origin));
    }
  }
  for (const el of Array.from(doc.querySelectorAll("[srcset], [data-srcset]"))) {
    for (const attr of ["srcset", "data-srcset"] as const) {
      const raw = el.getAttribute(attr);
      if (!raw) continue;
      const rewritten = raw
        .split(",")
        .map((chunk) => {
          const bits = chunk.trim().split(/\s+/);
          const u = bits[0];
          if (!u) return chunk;
          bits[0] = rewriteRawUrl(u, pageUrl, map, origin);
          return bits.join(" ");
        })
        .join(", ");
      el.setAttribute(attr, rewritten);
    }
  }
  for (const el of Array.from(doc.querySelectorAll("[style]"))) {
    const style = el.getAttribute("style");
    if (!style) continue;
    el.setAttribute("style", rewriteCssUrls(style, (raw) => rewriteRawUrl(raw, pageUrl, map, origin)));
  }
  for (const meta of Array.from(doc.querySelectorAll("meta[content]"))) {
    const name = (meta.getAttribute("property") || meta.getAttribute("name") || "").toLowerCase();
    if (name.includes("image") || name === "og:url") {
      const content = meta.getAttribute("content");
      if (content) meta.setAttribute("content", rewriteRawUrl(content, pageUrl, map, origin));
    }
  }
  for (const option of Array.from(doc.querySelectorAll("option[value]"))) {
    const value = option.getAttribute("value");
    if (value) option.setAttribute("value", rewriteRawUrl(value, pageUrl, map, origin));
  }

  const styleHrefs = Array.from(doc.querySelectorAll('link[rel="stylesheet"]'))
    .map((l) => l.getAttribute("href"))
    .filter((h): h is string => Boolean(h));
  const scriptSrcs = Array.from(doc.querySelectorAll("script[src]"))
    .map((s) => s.getAttribute("src"))
    .filter((s): s is string => Boolean(s));

  const title = doc.querySelector("title")?.textContent?.trim() || "";
  const description =
    doc.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() ||
    doc.querySelector('meta[property="og:description"]')?.getAttribute("content")?.trim() ||
    "";
  const ogImage =
    doc.querySelector('meta[property="og:image"]')?.getAttribute("content") ||
    doc.querySelector('meta[name="og:image"]')?.getAttribute("content") ||
    null;
  const bodyClass = doc.body?.className || "";
  const htmlLang = doc.documentElement.getAttribute("lang") || "en";
  const bodyHtml = doc.body?.innerHTML || "";
  const serialized = "<!DOCTYPE html>\n" + (doc.documentElement.outerHTML || html);

  return {
    html: serialized,
    bodyHtml,
    bodyClass,
    title,
    description,
    ogImage,
    htmlLang,
    styleHrefs,
    scriptSrcs,
    notes,
  };
}

export function rewriteCssText(css: string, cssUrl: string, map: UrlMap, origin: URL): string {
  return rewriteCssUrls(css, (raw) => rewriteRawUrl(raw, cssUrl, map, origin));
}

export function collectCssAssetUrls(css: string, cssUrl: string): string[] {
  const urls: string[] = [];
  for (const raw of extractCssUrls(css)) {
    const url = resolveUrl(raw, cssUrl);
    if (url) urls.push(url.href);
  }
  return urls;
}
