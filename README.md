# Demonian

Browser-side copier for Weebly and other HTML sites. Crawl runs in the browser; a GET-only proxy exists only to bypass CORS. Exports pixel-perfect **Next.js** (Vercel) and **WordPress** theme zips.

Official Weebly data downloads are not a working website; this tool rebuilds one from the published pages. Only copy sites you own or have permission to copy.

## Packages

- `apps/web` — Next.js wizard UI (Vercel)
- `apps/proxy` — Cloudflare Worker GET proxy
- `packages/clone-core` — crawl, rewrite, Weebly adapters, exporters
- `packages/templates` — generated Next.js + WordPress file templates

## Local

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The UI uses `/api/fetch` (same Node proxy as the Worker) unless `NEXT_PUBLIC_PROXY_URL` points at a Worker.

```bash
npm run dev:proxy
```

Then set `NEXT_PUBLIC_PROXY_URL=http://127.0.0.1:8787/fetch` in `apps/web/.env.local`.

## Production

1. Deploy `apps/web` to Vercel.
2. Deploy `apps/proxy` with Wrangler (`npm run deploy -w @demonian/proxy`).
3. Set `ALLOWED_ORIGINS` on the Worker to your Vercel origin, and `NEXT_PUBLIC_PROXY_URL` on the web app to `https://<worker>/fetch`.

The proxy is GET-only, blocks private hosts, caps body size, and rate-limits. Keep `ALLOWED_ORIGINS` set to your own origin (the default is `http://localhost:3000`). The private-host check is by hostname only and does not resolve DNS, so on a Node host (the Vercel route) a public name pointing at a private IP is not blocked; run the proxy on the Worker or behind an egress firewall.

## Exports

- **Next.js** — App Router catch-all, captured HTML in `content/pages`, assets in `public/`, original `.html` paths kept for SEO.
- **WordPress** — theme with `captured/` and `template_redirect` so original paths still work; `/wp-admin` is untouched.

Forms that posted to Weebly need Formspree/Web3Forms (or a mailto) after export. Weebly maps become OpenStreetMap embeds. Vendor CSS/JS is copied off `editmysite.com` so the clone survives the CDN.

## Out of scope (v1)

JavaScript SPAs (Wix, client-only React), commerce checkout, membership login, rebuilding pages as Gutenberg/React sections.
