export type TemplateManifest = {
  startUrl: string;
  htmlLang: string;
  pages: Array<{
    title: string;
    description: string;
    path: string;
    bodyFile: string;
    ogImage: string | null;
    bodyClass: string;
  }>;
  globalStyles: string[];
  globalScripts: string[];
  notes: string[];
};

function slugSiteName(manifest: TemplateManifest): string {
  try {
    return new URL(manifest.startUrl).hostname.replace(/^www\./, "").replace(/[^\w.-]+/g, "-");
  } catch {
    return "cloned-site";
  }
}

export function nextjsTemplateFiles(manifest: TemplateManifest): Record<string, string> {
  const name = slugSiteName(manifest);
  const notes = manifest.notes.map((n) => `- ${n}`).join("\n") || "- None";
  return {
    "package.json": JSON.stringify(
      {
        name,
        private: true,
        version: "1.0.0",
        scripts: {
          dev: "next dev",
          build: "next build",
          start: "next start",
        },
        dependencies: {
          next: "^15.5.2",
          react: "^19.1.0",
          "react-dom": "^19.1.0",
        },
        devDependencies: {
          typescript: "^5.8.2",
          "@types/node": "^22.13.10",
          "@types/react": "^19.0.12",
          "@types/react-dom": "^19.0.4",
        },
      },
      null,
      2,
    ),
    "tsconfig.json": JSON.stringify(
      {
        compilerOptions: {
          target: "ES2017",
          lib: ["dom", "dom.iterable", "esnext"],
          allowJs: true,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "preserve",
          incremental: true,
          plugins: [{ name: "next" }],
          paths: { "@/*": ["./*"] },
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
        exclude: ["node_modules"],
      },
      null,
      2,
    ),
    "next-env.d.ts": '/// <reference types="next" />\n/// <reference types="next/image-types/global" />\n',
    "next.config.ts": `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  trailingSlash: false,
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
`,
    "vercel.json": JSON.stringify({ framework: "nextjs" }, null, 2),
    "app/globals.css": `#captured-root {
  display: contents;
}
`,
    "app/layout.tsx": `import type { Metadata } from "next";
import Script from "next/script";
import manifest from "../content/manifest.json";
import "./globals.css";

export const metadata: Metadata = {
  title: manifest.pages[0]?.title ?? ${JSON.stringify(name)},
  description: manifest.pages[0]?.description ?? "",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={manifest.htmlLang || "en"}>
      <head>
        {manifest.globalStyles.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
      </head>
      <body>
        {children}
        {manifest.globalScripts.map((src) => (
          <Script key={src} src={src} strategy="afterInteractive" />
        ))}
      </body>
    </html>
  );
}
`,
    "app/page.tsx": `import type { Metadata } from "next";
import { CapturedBody } from "@/components/CapturedBody";
import { getPageByPath } from "@/lib/pages";

export async function generateMetadata(): Promise<Metadata> {
  const page = await getPageByPath("/");
  if (!page) return {};
  return {
    title: page.title,
    description: page.description,
    openGraph: page.ogImage ? { images: [page.ogImage] } : undefined,
  };
}

export default async function HomePage() {
  const page = await getPageByPath("/");
  if (!page) return <main>Page not found</main>;
  return <CapturedBody html={page.bodyHtml} bodyClass={page.bodyClass} />;
}
`,
    "app/view/page.tsx": `import type { Metadata } from "next";
import { CapturedBody } from "@/components/CapturedBody";
import { getPageByPath } from "@/lib/pages";

type Props = { searchParams: Promise<{ p?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { p } = await searchParams;
  const page = await getPageByPath(p || "/");
  if (!page) return {};
  return {
    title: page.title,
    description: page.description,
    openGraph: page.ogImage ? { images: [page.ogImage] } : undefined,
  };
}

export default async function ViewPage({ searchParams }: Props) {
  const { p } = await searchParams;
  const page = await getPageByPath(p || "/");
  if (!page) return <main>Page not found ({p || "/"})</main>;
  return <CapturedBody html={page.bodyHtml} bodyClass={page.bodyClass} />;
}
`,
    "middleware.ts": `import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function isStaticAsset(pathname: string): boolean {
  if (pathname.startsWith("/_next")) return true;
  if (pathname.startsWith("/vendor/")) return true;
  if (pathname.startsWith("/files/")) return true;
  if (pathname.startsWith("/uploads/")) return true;
  if (pathname === "/favicon.ico") return true;
  return false;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isStaticAsset(pathname) || pathname === "/view") {
    return NextResponse.next();
  }
  if (pathname === "/") {
    return NextResponse.next();
  }
  const url = request.nextUrl.clone();
  url.pathname = "/view";
  url.searchParams.set("p", pathname);
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
`,
    "components/CapturedBody.tsx": `"use client";

import { useEffect } from "react";

export function CapturedBody({ html, bodyClass }: { html: string; bodyClass: string }) {
  useEffect(() => {
    const prev = document.body.className;
    document.body.className = bodyClass;
    return () => {
      document.body.className = prev;
    };
  }, [bodyClass]);

  return <div id="captured-root" dangerouslySetInnerHTML={{ __html: html }} />;
}
`,
    "lib/pages.ts": `import { readFile } from "fs/promises";
import path from "path";
import manifest from "../content/manifest.json";

export type CapturedPage = {
  path: string;
  title: string;
  description: string;
  ogImage: string | null;
  bodyClass: string;
  bodyHtml: string;
};

export async function getPageByPath(route: string): Promise<CapturedPage | null> {
  const normalized = !route || route === "" ? "/" : route.startsWith("/") ? route : "/" + route;
  const page =
    manifest.pages.find((p) => p.path === normalized) ??
    (normalized === "/" ? manifest.pages.find((p) => p.path === "/") : undefined);
  if (!page) return null;
  const bodyHtml = await readFile(path.join(process.cwd(), "content/pages", page.bodyFile), "utf8");
  return {
    path: page.path,
    title: page.title,
    description: page.description,
    ogImage: page.ogImage,
    bodyClass: page.bodyClass,
    bodyHtml,
  };
}
`,
    "README.md": `# ${name}

Pixel-perfect clone generated by [Demonian](https://github.com/v7ren/Demonian). Source: ${manifest.startUrl}

## Run locally

\`\`\`bash
npm install
npm run dev
\`\`\`

## Deploy to Vercel

\`\`\`bash
npx vercel
\`\`\`

Point the site's DNS at Vercel. Keep the original Weebly paths (including \`.html\`) so search rankings survive.

If you unzip on Windows Explorer and \`content/pages\` is missing, extract with 7-Zip or Python (\`zipfile.extractall\`). Windows Explorer treats \`[\` in zip paths as wildcards and can skip most of the archive.

## Notes

${notes}

Forms that posted to Weebly will not submit until you wire an endpoint (Formspree, Web3Forms, or your own API).
Maps were replaced with OpenStreetMap embeds.
`,
  };
}

export function wordpressTemplateFiles(manifest: TemplateManifest): Record<string, string> {
  const name = slugSiteName(manifest);
  const themeName = name.replace(/[^\w]+/g, " ").trim() || "Demonian Clone";
  const notes = manifest.notes.map((n) => `- ${n}`).join("\n") || "- None";
  return {
    "style.css": `/*
Theme Name: ${themeName}
Theme URI: ${manifest.startUrl}
Description: Pixel-perfect Weebly/HTML clone generated by Demonian. Serves captured files at original paths.
Version: 1.0.0
*/
`,
    "index.php": `<?php
// Fallback if a path is not in captured/. The cloned pages are served from functions.php.
?><!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title><?php echo esc_html(wp_get_document_title()); ?></title>
  </head>
  <body>
    <p>No captured page for this URL. Open the site root or an original Weebly path.</p>
  </body>
</html>
`,
    "functions.php": `<?php
/**
 * Serve the captured static clone at original Weebly/HTML paths.
 * wp-admin, wp-login, and REST continue to work.
 */

function demonian_captured_file($request_path) {
  $rel = $request_path === '/' || $request_path === '' ? 'index.html' : ltrim($request_path, '/');
  $base = __DIR__ . '/captured';
  $file = $base . '/' . $rel;
  if (is_dir($file)) {
    $file = rtrim($file, '/\\') . '/index.html';
  }
  if (is_file($file)) {
    return $file;
  }
  if (is_file($file . '.html')) {
    return $file . '.html';
  }
  if (is_file($base . '/' . $rel . '/index.html')) {
    return $base . '/' . $rel . '/index.html';
  }
  return null;
}

function demonian_mime($file) {
  $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
  $map = array(
    'html' => 'text/html; charset=utf-8',
    'htm' => 'text/html; charset=utf-8',
    'css' => 'text/css; charset=utf-8',
    'js' => 'application/javascript; charset=utf-8',
    'json' => 'application/json',
    'png' => 'image/png',
    'jpg' => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'gif' => 'image/gif',
    'webp' => 'image/webp',
    'svg' => 'image/svg+xml',
    'woff' => 'font/woff',
    'woff2' => 'font/woff2',
    'ttf' => 'font/ttf',
    'ico' => 'image/x-icon',
    'xml' => 'application/xml',
  );
  if (isset($map[$ext])) {
    return $map[$ext];
  }
  if (function_exists('mime_content_type')) {
    $detected = mime_content_type($file);
    if (is_string($detected) && $detected !== '') {
      return $detected;
    }
  }
  return 'application/octet-stream';
}

add_action('template_redirect', function () {
  if (is_admin()) {
    return;
  }
  $uri = isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '/';
  $path = parse_url($uri, PHP_URL_PATH);
  if (!is_string($path)) {
    $path = '/';
  }
  if (strpos($path, '/wp-admin') === 0 || strpos($path, '/wp-login') === 0 || strpos($path, '/wp-json') === 0) {
    return;
  }
  $file = demonian_captured_file($path);
  if ($file === null) {
    return;
  }
  status_header(200);
  header('Content-Type: ' . demonian_mime($file));
  header('X-Demonian-Captured: 1');
  readfile($file);
  exit;
});
`,
    "README.md": `# ${themeName} (WordPress)

Pixel-perfect clone generated by Demonian. Source: ${manifest.startUrl}

## Install

1. Zip this folder (already a theme root: \`style.css\`, \`functions.php\`, \`captured/\`).
2. WordPress admin → Appearance → Themes → Add New → Upload Theme.
3. Activate.
4. Visit the site. Original paths such as \`/page.html\` are served from \`captured/\`. \`/wp-admin\` still works.

This is a static HTML wrap, not Gutenberg blocks. Host on any PHP WordPress host (not Vercel).

## Notes

${notes}

Wire contact forms to Formspree / Web3Forms or they will not submit.
`,
  };
}
