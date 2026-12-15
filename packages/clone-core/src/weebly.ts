const TRACKER_SRC_RE =
  /google-analytics\.com|googletagmanager\.com|ssl\.google-analytics\.com|facebook\.net|connect\.facebook|zotabox\.com|snowday\d+\.js|hotjar\.com|doubleclick\.net|google\.com\/recaptcha/i;

const WEEBLY_FORM_ACTION_RE = /weebly\.com|editmysite\.com|\/ajax\/api\/|form_post\.php/i;

export function isWeeblyForm(form: HTMLFormElement): boolean {
  const cls = form.className || "";
  const id = form.id || "";
  if (/wsite-form|wsite-mail/i.test(cls) || /wsite-form/i.test(id)) return true;
  const action = form.getAttribute("action") || "";
  return WEEBLY_FORM_ACTION_RE.test(action);
}

function parseCoord(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return n;
}

function osmEmbed(lat: number, lon: number): string {
  const pad = 0.008;
  const bbox = `${lon - pad},${lat - pad},${lon + pad},${lat + pad}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${encodeURIComponent(`${lat},${lon}`)}`;
}

export function applyWeeblyAdapters(
  doc: Document,
  options: { formEndpoint: string; stripTrackers: boolean },
): string[] {
  const notes: string[] = [];

  for (const iframe of Array.from(doc.querySelectorAll("iframe[src]"))) {
    const src = iframe.getAttribute("src") || "";
    if (!/generateMap\.php|weebly\.com\/weebly\/apps\/generateMap/i.test(src)) continue;
    try {
      const u = new URL(src, "https://www.weebly.com");
      const lat = parseCoord(u.searchParams.get("lat") || src.match(/[?&]lat=([^&]+)/i)?.[1] || null);
      const lon = parseCoord(
        u.searchParams.get("long") ||
          u.searchParams.get("lng") ||
          src.match(/[?&]long=([^&]+)/i)?.[1] ||
          src.match(/[?&]lng=([^&]+)/i)?.[1] ||
          null,
      );
      if (lat != null && lon != null) {
        iframe.setAttribute("src", osmEmbed(lat, lon));
        iframe.setAttribute("loading", "lazy");
        notes.push(`Replaced Weebly map (${lat}, ${lon}) with OpenStreetMap`);
      } else {
        iframe.remove();
        notes.push("Removed Weebly map iframe without coordinates");
      }
    } catch {
      iframe.remove();
      notes.push("Removed Weebly map iframe");
    }
  }

  for (const form of Array.from(doc.querySelectorAll("form"))) {
    if (!isWeeblyForm(form)) continue;
    const endpoint = options.formEndpoint.trim();
    if (endpoint) {
      form.setAttribute("action", endpoint);
      form.setAttribute("method", "post");
      notes.push("Pointed Weebly form at the configured endpoint");
    } else {
      form.setAttribute("action", "#");
      form.setAttribute("method", "get");
      const warn = doc.createElement("p");
      warn.setAttribute("data-demonian-form-note", "true");
      warn.style.cssText = "font-size:14px;color:#a33;margin:8px 0";
      warn.textContent =
        "This contact form was hosted by Weebly and no longer submits. Set a form endpoint in Demonian and re-export, or wire Formspree / Web3Forms.";
      form.parentNode?.insertBefore(warn, form);
      notes.push("Stubbed Weebly form (no endpoint configured)");
    }
  }

  if (options.stripTrackers) {
    for (const el of Array.from(doc.querySelectorAll("script[src], link[href], iframe[src]"))) {
      const val = el.getAttribute("src") || el.getAttribute("href") || "";
      if (TRACKER_SRC_RE.test(val)) {
        el.remove();
      }
    }
    for (const script of Array.from(doc.querySelectorAll("script:not([src])"))) {
      const text = script.textContent || "";
      if (
        /google-analytics|_gaq|gtag\(|fbq\(|zotabox|CustomerAccounts|snowday/i.test(text) &&
        text.length < 8000
      ) {
        script.remove();
      }
    }
    notes.push("Stripped analytics / Zotabox / Weebly account scripts");
  }

  for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
    const href = a.getAttribute("href") || "";
    if (/\/ajax\/|\/apps\//i.test(href) && !/generateMap/i.test(href)) {
      a.setAttribute("href", "#");
    }
  }

  return unique(notes);
}

function unique(items: string[]): string[] {
  return [...new Set(items)];
}

export function shouldSkipWeeblyUrl(url: URL): boolean {
  const path = url.pathname.toLowerCase();
  if (path.startsWith("/ajax/") || path === "/ajax") return true;
  if (path.startsWith("/apps/") || path === "/apps") return true;
  if (url.hostname.includes("weebly.com") && path.includes("/weebly/apps/") && !path.includes("generatemap")) {
    return true;
  }
  return false;
}
