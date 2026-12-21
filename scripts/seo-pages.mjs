// Runs after "vite build". Makes a ready-made copy of the page for /safety, /privacy and /terms
// with that page's own title, description and link preview already written in. Search engines and
// link previews (WhatsApp, X) read the HTML before any JavaScript runs, so this is what they see.
// If anything here fails, the build still succeeds and the normal app works exactly as before.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PUBLIC_PAGES, SITE, BRAND, seoFor } from "../src/utils/seoData.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const indexFile = path.join(dist, "index.html");

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function setTag(html, pattern, replacement, label) {
  if (!pattern.test(html)) {
    console.warn("seo-pages: could not find " + label + " in index.html (skipped)");
    return html;
  }
  return html.replace(pattern, () => replacement);
}

function build(route) {
  const s = seoFor(route);
  let html = fs.readFileSync(indexFile, "utf8");
  html = setTag(html, /<title>[\s\S]*?<\/title>/, `<title>${esc(s.title)}</title>`, "title");
  html = setTag(html, /<meta name="description"[^>]*>/, `<meta name="description" content="${esc(s.description)}" />`, "description");
  html = setTag(html, /<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(s.title)}" />`, "og:title");
  html = setTag(html, /<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(s.social)}" />`, "og:description");
  html = setTag(html, /<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${esc(s.canonical)}" />`, "og:url");
  html = setTag(html, /<meta name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${esc(s.title)}" />`, "twitter:title");
  html = setTag(html, /<meta name="twitter:description"[^>]*>/, `<meta name="twitter:description" content="${esc(s.social)}" />`, "twitter:description");
  if (/<link rel="canonical"[^>]*>/.test(html)) {
    html = html.replace(/<link rel="canonical"[^>]*>/, () => `<link rel="canonical" href="${esc(s.canonical)}" />`);
  } else {
    html = html.replace("</head>", () => `<link rel="canonical" href="${esc(s.canonical)}" />\n</head>`);
  }
  // Tells search engines and AI assistants what this page is and where it sits on the site
  const ld = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": s.canonical + "#webpage",
    url: s.canonical,
    name: s.title,
    description: s.description,
    inLanguage: "en",
    isPartOf: { "@id": SITE + "/#website" },
    about: { "@id": SITE + "/#app" },
    breadcrumb: {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: BRAND, item: SITE + "/" },
        { "@type": "ListItem", position: 2, name: s.about, item: s.canonical },
      ],
    },
  };
  html = html.replace("</head>", () => `<script type="application/ld+json">${JSON.stringify(ld)}</script>\n</head>`);
  return html;
}

try {
  if (!fs.existsSync(indexFile)) throw new Error("dist/index.html not found");
  let made = 0;
  for (const route of Object.keys(PUBLIC_PAGES)) {
    if (route === "/") continue; // the home page is index.html itself
    const dir = path.join(dist, route.replace(/^\//, ""));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), build(route));
    made++;
  }
  console.log("seo-pages: wrote " + made + " page copies");
} catch (err) {
  console.warn("seo-pages skipped:", err.message);
}