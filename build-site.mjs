#!/usr/bin/env node
/**
 * Briefline static site generator — cloned from the WorldAtlas /news format.
 *
 * Reads news-archive.json (written by fetch-news.mjs) and writes a complete
 * static site into ./dist using the same layout, typography, components and
 * editorial structure as the WorldAtlas daily briefing:
 *
 *   /                             today's live briefing (latest)
 *   /briefing/YYYY-MM-DD/         each dated briefing, including today's
 *   /section/<category>/          all stories in one of the seven sections
 *   /archive/                     every available briefing
 *   /about/ /standards/ /privacy/ /terms/ /contact/
 *   /feed.xml /sitemap.xml /robots.txt /ads.txt /news-feed.json /404.html
 *   /assets/*                     CSS, JS, favicon, social card icons
 *
 * Dependency-free so it runs the same on a laptop or in CI.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SITE,
  CATEGORY_ORDER,
  CATEGORY_META,
  STATIC_PAGES,
} from './content/pages.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const ASSETS_SRC = path.join(ROOT, 'assets');
const ARCHIVE_FILE = path.join(ROOT, 'news-archive.json');
const SUMMARY_FILE = path.join(ROOT, 'build-summary.json');

const ORIGIN = SITE.origin;
const IST_OFFSET_MS = 330 * 60 * 1000;
const MAX_SECTION_STORIES = 60;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LEAD_CATEGORIES = new Set(['india', 'world', 'business']);

const LATEST_INTRO = {
  label: 'DAILY BRIEFING / LIVE NEWS',
  title: 'Today’s news, in context.',
  description:
    'A date-wise briefing of genuine news from trusted publishers — world, India, business, technology, science, health and sport. No war or conflict coverage, and no story is repeated on another day.',
};

/* ------------------------------------------------------------------ */
/* Icons (lucide-style inline SVG, same as /news)                      */
/* ------------------------------------------------------------------ */

const arrowUpRight = (size = 15) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-arrow-up-right" aria-hidden="true"><path d="M7 7h10v10"></path><path d="M7 17 17 7"></path></svg>`;

const newspaperIcon = (size = 29, strokeWidth = 1.4) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-newspaper" aria-hidden="true"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"></path><path d="M18 14h-8"></path><path d="M15 18h-5"></path><path d="M10 6h8v4h-8V6Z"></path></svg>`;

const menuIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-menu" data-icon-open aria-hidden="true"><line x1="4" x2="20" y1="12" y2="12"></line><line x1="4" x2="20" y1="6" y2="6"></line><line x1="4" x2="20" y1="18" y2="18"></line></svg>`;

const closeIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x" data-icon-close hidden aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>`;

const DESKTOP_NAV = [
  { href: '/', label: 'Latest' },
  { href: '/section/world/', label: 'World' },
  { href: '/section/india/', label: 'India' },
  { href: '/section/business/', label: 'Business' },
  { href: '/archive/', label: 'Archive' },
];

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const escapeXml = esc;

function clip(text, max = 158) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  const base = at > max * 0.55 ? cut.slice(0, at) : cut;
  return `${base.replace(/[.,;:!?\s]+$/, '')}…`;
}

function truncateText(text, max = 158) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.\-–—]+$/, '')}…`;
}

const pad2 = (n) => String(n).padStart(2, '0');

function istDate(ms) {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function istTime(ms) {
  const d = new Date(ms + IST_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

function formatIstTime(iso) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? istTime(ms) : '';
}

function timeOf(item) {
  if (item?.time) return item.time;
  return formatIstTime(item?.publishedAt) || '—';
}

function labelForDate(dateStr) {
  const d = new Date(`${dateStr}T12:00:00+05:30`);
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

/** "2026-12-21" → "21 Dec" (same as /news shortDateLabel). */
function shortDateLabel(date) {
  const [, month, day] = String(date || '').split('-').map(Number);
  if (!month || month < 1 || month > 12 || !day) return String(date || '');
  return `${day} ${MONTHS[month - 1]}`;
}

function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

const byPublishedDesc = (a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));

function categoryId(item) {
  return CATEGORY_META[item?.category] ? item.category : 'world';
}

function categoryName(item) {
  return CATEGORY_META[item?.category]?.name ?? item?.categoryName ?? 'News';
}

function countBy(list, keyFn) {
  const map = new Map();
  for (const item of list) {
    const key = keyFn(item);
    map.set(key, (map.get(key) || 0) + 1);
  }
  return map;
}

function cleanedItems(day) {
  return (Array.isArray(day?.items) ? day.items : [])
    .filter((i) => i && i.title && i.url && i.publishedAt)
    .slice()
    .sort(byPublishedDesc);
}

function readArchive() {
  const raw = JSON.parse(fs.readFileSync(ARCHIVE_FILE, 'utf8'));
  const days = raw && typeof raw.days === 'object' && raw.days ? raw.days : {};
  return { updatedAt: raw?.updatedAt || '', days };
}

function assetVersion() {
  const hash = crypto.createHash('sha1');
  for (const name of ['site.css', 'site.js', 'favicon.svg', 'og.png', 'apple-touch-icon.png']) {
    const file = path.join(ASSETS_SRC, name);
    if (fs.existsSync(file)) hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex').slice(0, 8);
}

/* ------------------------------------------------------------------ */
/* Daily briefing logic (mirrors /news)                                */
/* ------------------------------------------------------------------ */

/**
 * The lead story is the freshest substantial headline from India, world or
 * business news (preferring one with a usable summary). Falls back to the
 * newest story of the day.
 */
function pickLead(items) {
  if (!items.length) return null;
  const preferred = items.filter((item) => LEAD_CATEGORIES.has(categoryId(item)));
  const pool = preferred.length ? preferred : items;
  return pool.find((item) => String(item.excerpt || '').length >= 40) ?? pool[0];
}

/** 120–160 character meta description built from the day's lead headline. */
function newsDescription(day, isLatest) {
  if (!day || day.items.length === 0) {
    return truncateText(
      'A date-wise briefing of genuine news from trusted publishers — world, India, business, technology, science, health and sport. No war coverage, no repeated stories.',
      158,
    );
  }
  const lead = pickLead(day.items);
  const more = day.items.length - 1;
  const sections = new Set(day.items.map(categoryId)).size;
  const intro = isLatest ? `Today’s briefing, ${day.label}: ` : `News briefing for ${day.label}: `;
  return truncateText(`${intro}${lead?.title ?? 'Top stories'} and ${more} more stories across ${sections} sections. No war coverage.`, 158);
}

/** Schema.org CollectionPage + ItemList for a day's briefing. */
function newsJsonLd(day) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `Briefline Daily Briefing — ${day.label}`,
    description: `Genuine, non-war news briefing for ${day.label}, grouped by topic and linked to the original publishers.`,
    dateModified: day.updatedAt,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: day.items.length,
      itemListElement: day.items.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.title,
        url: item.url,
      })),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Output tracking                                                     */
/* ------------------------------------------------------------------ */

let filesWritten = 0;
let bytesWritten = 0;
let htmlPages = 0;
const sitemap = [];

function writeOut(rel, content) {
  const file = path.join(DIST, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  fs.writeFileSync(file, buf);
  filesWritten++;
  bytesWritten += buf.length;
}

function writeRoute(route, html) {
  const clean = route.replace(/^\/+|\/+$/g, '');
  writeOut(clean ? `${clean}/index.html` : 'index.html', html);
  htmlPages++;
}

function addSitemap(route, lastmod, changefreq = 'daily') {
  const date = (lastmod || '').slice(0, 10);
  sitemap.push({ loc: `${ORIGIN}${route}`, lastmod: date, changefreq });
}

/* ------------------------------------------------------------------ */
/* Shared chrome: head, header, footer                                 */
/* ------------------------------------------------------------------ */

function brandMarkup(ver) {
  return `<a class="brand" href="/">${newspaperIcon(29, 1.4)}<span>BRIEF<span class="brand-light">LINE</span><small>TODAY’S NEWS, CLEARLY.</small></span></a>`;
}

function headerMarkup(active, ver) {
  const desktop = DESKTOP_NAV.map((l) => {
    const on = active === l.href;
    return `<a${on ? ' aria-current="page"' : ''} class="${on ? 'active' : ''}" href="${l.href}">${esc(l.label)}</a>`;
  }).join('');
  const mobileLinks = [
    ...DESKTOP_NAV.slice(0, 1),
    ...CATEGORY_ORDER.map((id) => ({ href: `/section/${id}/`, label: CATEGORY_META[id].name })),
    ...DESKTOP_NAV.slice(4),
    { href: '/about/', label: 'About Briefline' },
    { href: '/standards/', label: 'Editorial standards' },
    { href: '/contact/', label: 'Contact' },
  ];
  const mobile = mobileLinks
    .map((l) => {
      const on = active === l.href;
      return `<a${on ? ' aria-current="page"' : ''} class="${on ? 'active' : ''}" href="${l.href}">${esc(l.label)}${arrowUpRight(20)}</a>`;
    })
    .join('');
  return `<header class="site-header"><div class="header-inner">
  ${brandMarkup(ver)}
  <nav class="desktop-nav" aria-label="Main navigation">${desktop}</nav>
  <a class="header-about${active === '/about/' ? ' active' : ''}" href="/about/">About Briefline ${arrowUpRight(15)}</a>
  <button class="mobile-toggle" type="button" data-menu-toggle aria-expanded="false" aria-controls="mobile-nav" aria-label="Open menu">${menuIcon}${closeIcon}</button>
</div>
<nav class="mobile-nav" id="mobile-nav" aria-label="Mobile navigation" hidden>${mobile}</nav>
</header>`;
}

function footerMarkup(year) {
  const links = [
    { href: '/', label: 'Latest briefing' },
    { href: '/archive/', label: 'News archive' },
    { href: '/about/', label: 'About Briefline' },
    { href: '/standards/', label: 'Editorial standards' },
    { href: '/contact/', label: 'Contact us' },
    { href: '/privacy/', label: 'Privacy policy' },
    { href: '/terms/', label: 'Terms of use' },
  ]
    .map((l) => `<a href="${l.href}">${esc(l.label)} ${arrowUpRight(14)}</a>`)
    .join('');
  return `<footer class="site-footer"><div class="footer-top">
  <a class="footer-brand" href="/">${newspaperIcon(27, 1.3)} BRIEFLINE</a>
  <p>Today’s news, clearly.<br/>One day at a time.</p>
  <nav aria-label="Footer navigation">${links}</nav>
  <a class="footer-source" href="/feed.xml">Follow via RSS.<br/><span>Get new stories in your feed reader ${arrowUpRight(14)}</span></a>
</div>
<div class="footer-bottom"><span>© ${year} Briefline</span><span>An independent news digest. Headlines and excerpts belong to their credited publishers.</span><a href="#top">Back to top ↑</a></div>
</footer>`;
}

function layout(ctx, opts) {
  const { title, description, route, body, active = '', type = 'website', jsonLd = [], noindex = false, isLatest = false } = opts;
  const ver = ctx.assetVer;
  const desc = clip(description, 158);
  if (title.length > 66) console.warn(`[build] long title (${title.length}) for ${route}: ${title}`);
  if (desc.length > 160) console.warn(`[build] long description (${desc.length}) for ${route}`);
  const canonical = `${ORIGIN}${route}`;
  const robots = noindex
    ? '<meta name="robots" content="noindex, follow">'
    : '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">';
  const ld = jsonLd
    .filter(Boolean)
    .map((obj) => `<script type="application/ld+json">${jsonForScript(obj)}</script>`)
    .join('\n    ');
  const state = { updatedAt: ctx.stateUpdatedAt, today: ctx.today, isLatest };
  const year = ctx.today.slice(0, 4);
  const ogImage = `${ORIGIN}/assets/og.png`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}">
    ${robots}
    ${noindex ? '' : `<link rel="canonical" href="${esc(canonical)}">`}
    <meta name="theme-color" content="#fcfcfc">
    <meta name="google-adsense-account" content="ca-pub-2705278692493149">
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2705278692493149"
     crossorigin="anonymous"></script>
    <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=${ver}">
    <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=${ver}">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&amp;family=Manrope:wght@400;500;600;700;800&amp;family=IBM+Plex+Mono:wght@400;500&amp;display=swap">
    <link rel="stylesheet" href="/assets/site.css?v=${ver}">
    ${noindex ? '' : `<meta property="og:site_name" content="${esc(SITE.name)}">
    <meta property="og:locale" content="en_IN">
    <meta property="og:type" content="${esc(type)}">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(desc)}">
    <meta property="og:url" content="${esc(canonical)}">
    <meta property="og:image" content="${esc(ogImage)}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="Briefline — Today’s news, clearly.">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(desc)}">
    <meta name="twitter:image" content="${esc(ogImage)}">
    ${ld}`}
</head>
<body>
  <div id="top">
    <a class="skip-link" href="#main-content">Skip to content</a>
    ${headerMarkup(active, ver)}
    <main id="main-content">
${body}
    </main>
    ${footerMarkup(year)}
  </div>
  <script>window.__BRIEFLINE__=${jsonForScript(state)};</script>
  <script src="/assets/site.js?v=${ver}" defer></script>
</body>
</html>
`;
}

function pageIntro({ label, title, description }) {
  return `<section class="page-intro section-rail"><span class="mono eyebrow">${esc(label)}</span><h1>${esc(title)}</h1><p>${esc(description)}</p></section>`;
}

function externalAttrs(item) {
  return `href="${esc(item.url)}" target="_blank" rel="noopener noreferrer"`;
}

function sourcesCount(items) {
  return new Set(items.map((i) => i.sourceName).filter(Boolean)).size;
}

function sortedSources(items) {
  return [...new Set(items.map((i) => i.sourceName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/* ------------------------------------------------------------------ */
/* Original illustrations (self-contained SVG, no publisher photos)    */
/* ------------------------------------------------------------------ */

const ART_PALETTES = {
  world: { accent: '#3f668c', tint: '#e7eef6', darkAccent: '#8fb9df' },
  india: { accent: '#bf672a', tint: '#f7ebe1', darkAccent: '#e8a36d' },
  business: { accent: '#9c7520', tint: '#f6efdb', darkAccent: '#d9b65f' },
  technology: { accent: '#5866a6', tint: '#e9ebf7', darkAccent: '#9eaaeb' },
  science: { accent: '#3d7f67', tint: '#e5f0ea', darkAccent: '#83c7ad' },
  health: { accent: '#a9485b', tint: '#f7e7eb', darkAccent: '#e99aaa' },
  sports: { accent: '#6b873c', tint: '#ebf0dd', darkAccent: '#b0cb7c' },
};

function hashString(value) {
  let h = 2166136261;
  const s = String(value ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function artColors(cat, tone) {
  const base = ART_PALETTES[cat] ?? ART_PALETTES.world;
  if (tone === 'dark') {
    return { bg: '#202020', fg: '#fcfcfc', accent: base.darkAccent, signal: '#ff6b55', card: '#2b2b2a' };
  }
  return { bg: base.tint, fg: '#202020', accent: base.accent, signal: '#d83928', card: '#fcfcfc' };
}

function artBackdrop(variant, p) {
  const rings = `<circle cx="334" cy="46" r="92" fill="none" stroke="${p.fg}" stroke-width="1.2" opacity=".16"/><circle cx="334" cy="46" r="58" fill="none" stroke="${p.fg}" stroke-width="1.2" opacity=".2"/>`;
  const dots = [[46, 164], [64, 164], [82, 164], [46, 182], [64, 182], [82, 182], [46, 200], [64, 200], [82, 200]]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="${p.fg}" opacity=".28"/>`)
    .join('');
  if (variant === 0) return `${rings}${dots}`;
  if (variant === 1) {
    return `<path d="M-30 225 90 22h34L4 225Z" fill="${p.accent}" opacity=".13"/><path d="M44 225 164 22h14L68 225Z" fill="${p.fg}" opacity=".07"/><circle cx="68" cy="48" r="17" fill="${p.signal}"/><circle cx="68" cy="48" r="5" fill="${p.bg}"/>`;
  }
  if (variant === 2) {
    return `<path d="M366 225a127 127 0 0 1-127-127" fill="none" stroke="${p.fg}" stroke-width="1.4" opacity=".18"/><path d="M400 225a161 161 0 0 1-161-161" fill="none" stroke="${p.fg}" stroke-width="1.4" opacity=".12"/><rect x="34" y="30" width="30" height="30" fill="none" stroke="${p.fg}" stroke-width="1.3" opacity=".22"/><rect x="44" y="40" width="30" height="30" fill="none" stroke="${p.fg}" stroke-width="1.3" opacity=".14"/>`;
  }
  return `<g stroke="${p.fg}" stroke-width="1" opacity=".14"><path d="M0 28h400M0 38h400M0 194h400M0 204h400"/></g><rect x="0" y="0" width="12" height="225" fill="${p.accent}"/><circle cx="356" cy="178" r="48" fill="${p.accent}" opacity=".15"/>`;
}

function artWorld(p) {
  return `<g stroke-linecap="round" stroke-linejoin="round">
    <ellipse cx="200" cy="112" rx="118" ry="60" transform="rotate(-16 200 112)" fill="none" stroke="${p.fg}" stroke-width="1.4" stroke-dasharray="5 7" opacity=".45"/>
    <circle cx="200" cy="112" r="66" fill="${p.card}" stroke="${p.fg}" stroke-width="2.5"/>
    <path d="M160 82c11-14 30-19 46-14 9 3 8 12 0 16-10 5-9 15-19 20-9 4-20 0-24-7-3-5-7-9-3-15Z" fill="${p.accent}"/>
    <path d="M223 123c12-5 25 2 27 12 2 11-7 23-19 25-9 2-13-5-12-12 1-8-5-19 4-25Z" fill="${p.accent}" opacity=".88"/>
    <path d="M170 142c7-2 13 5 10 11-3 5-10 4-13-1-2-5 0-9 3-10Z" fill="${p.accent}" opacity=".7"/>
    <ellipse cx="200" cy="112" rx="28" ry="66" fill="none" stroke="${p.fg}" stroke-width="1.4" opacity=".4"/>
    <path d="M136 94c40-13 88-13 128 0M136 130c40 13 88 13 128 0" fill="none" stroke="${p.fg}" stroke-width="1.3" opacity=".35"/>
    <path d="M258 44c-11 0-19 8-19 19 0 13 19 29 19 29s19-16 19-29c0-11-8-19-19-19Z" fill="${p.signal}" stroke="${p.card}" stroke-width="2"/>
    <circle cx="258" cy="63" r="5" fill="${p.card}"/>
  </g>`;
}

function artIndia(p) {
  return `<g stroke-linecap="round" stroke-linejoin="round">
    <circle cx="272" cy="78" r="42" fill="${p.accent}" opacity=".9"/>
    <g stroke="${p.accent}" stroke-width="2" opacity=".55">
      <path d="M272 18v14M272 124v14M212 78h14M318 78h14M230 36l10 10M304 110l10 10M314 36l-10 10M240 110l-10 10"/>
    </g>
    <path d="M52 188V150h22v16h14v22M84 188v-58h24v34h10v24" fill="${p.card}" stroke="${p.fg}" stroke-width="2"/>
    <path d="M306 188v-42h18v14h20v28M334 188v-64h16v40" fill="${p.card}" stroke="${p.fg}" stroke-width="2"/>
    <path d="M110 188v-72c0-7 5-12 12-12h156c7 0 12 5 12 12v72h-32v-38c0-25-17-43-39-43h-38c-22 0-39 18-39 43v38Z" fill="${p.card}" stroke="${p.fg}" stroke-width="2.5"/>
    <path d="M162 188v-38c0-19 14-31 33-31h10c19 0 33 12 33 31v38Z" fill="${p.bg}" stroke="${p.fg}" stroke-width="2"/>
    <rect x="102" y="96" width="196" height="11" rx="2" fill="${p.accent}" stroke="${p.fg}" stroke-width="2"/>
    <g stroke="${p.fg}" stroke-width="1.2" opacity=".35">
      <path d="M128 114v52M141 114v52M259 114v52M272 114v52"/>
      <path d="M66 151v16M76 147v19M96 136v28M106 137v27M320 147v27M340 151v22"/>
    </g>
    <path d="M36 194h328" stroke="${p.fg}" stroke-width="1.6" opacity=".4"/>
    <path d="M112 48c5-5 10-5 15 0M132 40c4-4 8-4 12 0" fill="none" stroke="${p.fg}" stroke-width="1.8" opacity=".5"/>
    <circle cx="272" cy="78" r="24" fill="none" stroke="${p.card}" stroke-width="1.5" opacity=".55"/>
  </g>`;
}

function artBusiness(p) {
  const bars = [
    [76, 147, 30, 37, p.card, true],
    [116, 122, 30, 62, p.accent, false],
    [156, 135, 30, 49, p.card, true],
    [196, 99, 30, 85, p.accent, false],
    [236, 78, 30, 106, p.card, true],
  ]
    .map(
      ([x, y, w, h, fill, outline]) =>
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${fill}"${outline ? ` stroke="${p.fg}" stroke-width="2"` : ''}/>`,
    )
    .join('');
  return `<g stroke-linecap="round" stroke-linejoin="round">
    <path d="M56 188V48M56 188h290" fill="none" stroke="${p.fg}" stroke-width="1.8" opacity=".45"/>
    <path d="M56 68h290M56 108h290M56 148h290" fill="none" stroke="${p.fg}" stroke-width="1" opacity=".12"/>
    ${bars}
    <path d="M84 126 124 104 164 115 204 76 244 56 306 40" fill="none" stroke="${p.signal}" stroke-width="3.4"/>
    <path d="M306 40l-17 2 7 12Z" fill="${p.signal}"/>
    <g fill="${p.card}" stroke="${p.signal}" stroke-width="2"><circle cx="124" cy="104" r="4"/><circle cx="204" cy="76" r="4"/></g>
    <g transform="rotate(-8 314 156)">
      <ellipse cx="314" cy="176" rx="27" ry="9" fill="${p.card}" stroke="${p.fg}" stroke-width="2"/>
      <ellipse cx="314" cy="166" rx="27" ry="9" fill="${p.accent}" stroke="${p.fg}" stroke-width="2"/>
      <ellipse cx="314" cy="156" rx="27" ry="9" fill="${p.card}" stroke="${p.fg}" stroke-width="2"/>
      <text x="314" y="161" text-anchor="middle" font-family="Manrope, Arial, sans-serif" font-size="15" font-weight="700" fill="${p.fg}">₹</text>
    </g>
  </g>`;
}

function artTechnology(p) {
  const pins = [];
  for (const y of [90, 102, 114, 126, 138]) pins.push(`<path d="M134 ${y}h12M254 ${y}h12"/>`);
  for (const x of [166, 182, 200, 218, 234]) pins.push(`<path d="M${x} 66v12M${x} 146v12"/>`);
  return `<g stroke-linecap="round" stroke-linejoin="round">
    <path d="M38 56h58v34h38M56 172h64v-34h14M362 62h-58v28h-36M346 174h-52v-36h-26" fill="none" stroke="${p.fg}" stroke-width="2" opacity=".5"/>
    <g fill="${p.signal}"><circle cx="38" cy="56" r="5"/><circle cx="346" cy="174" r="5"/></g>
    <g fill="${p.accent}"><circle cx="56" cy="172" r="5"/><circle cx="362" cy="62" r="5"/></g>
    <circle cx="200" cy="112" r="88" fill="none" stroke="${p.fg}" stroke-width="1.2" stroke-dasharray="3 7" opacity=".28"/>
    <g stroke="${p.fg}" stroke-width="2.2" fill="none">${pins.join('')}</g>
    <rect x="144" y="76" width="112" height="72" rx="10" fill="${p.card}" stroke="${p.fg}" stroke-width="2.5"/>
    <rect x="168" y="93" width="64" height="38" rx="5" fill="${p.accent}"/>
    <path d="M180 104h26M180 112h38M180 120h20" fill="none" stroke="${p.card}" stroke-width="2.6"/>
    <circle cx="216" cy="104" r="3" fill="${p.signal}"/>
    <g fill="${p.accent}"><circle cx="114" cy="86" r="4"/><circle cx="286" cy="136" r="4"/></g>
    <g fill="none" stroke="${p.fg}" stroke-width="1.6" opacity=".4"><path d="M86 68h22M86 78h14M312 148h22M312 138h14"/></g>
  </g>`;
}

function artScience(p, uid) {
  const flask = 'M184 90h32l38 66c9 16-2 34-21 34h-66c-19 0-30-18-21-34l38-66Z';
  return `<g stroke-linecap="round" stroke-linejoin="round">
    <circle cx="124" cy="88" r="20" fill="none" stroke="${p.accent}" stroke-width="2" opacity=".6"/>
    <path d="M124 68v40M104 88h40" stroke="${p.accent}" stroke-width="1.5" opacity=".45"/>
    <circle cx="292" cy="74" r="7" fill="${p.signal}"/>
    <circle cx="120" cy="146" r="6" fill="${p.accent}" opacity=".85"/>
    <circle cx="286" cy="128" r="4" fill="${p.accent}" opacity=".85"/>
    <g fill="none" stroke="${p.fg}" stroke-width="1.6" opacity=".4"><circle cx="120" cy="146" r="14"/><circle cx="286" cy="128" r="11"/></g>
    <path d="M200 54c0-12 0-18 0-24" fill="none" stroke="${p.fg}" stroke-width="2.4"/>
    <path d="M200 38c-14-2-24-10-27-23 15 0 25 9 27 23Z" fill="${p.accent}" stroke="${p.fg}" stroke-width="1.8"/>
    <path d="M200 45c12-2 21-8 24-19-12 1-21 7-24 19Z" fill="${p.signal}" stroke="${p.fg}" stroke-width="1.8"/>
    <path d="${flask}" fill="${p.card}"/>
    <clipPath id="flask-clip-${uid}"><path d="${flask}"/></clipPath>
    <g clip-path="url(#flask-clip-${uid})">
      <path d="M130 148c16-9 32 7 48 0s32 8 48 0 32 8 44 0v60H130Z" fill="${p.accent}"/>
      <g fill="${p.card}" opacity=".75"><circle cx="184" cy="166" r="5"/><circle cx="214" cy="176" r="3.5"/><circle cx="198" cy="154" r="3"/></g>
    </g>
    <path d="${flask}" fill="none" stroke="${p.fg}" stroke-width="2.5"/>
    <rect x="178" y="82" width="44" height="9" rx="3" fill="${p.card}" stroke="${p.fg}" stroke-width="2.2"/>
    <g fill="none" stroke="${p.accent}" stroke-width="1.5" opacity=".5"><path d="M78 62c0-10 8-18 18-18M96 86c-10 0-18-8-18-18"/><path d="M306 178c10 0 18-8 18-18M332 154c0 10-8 18-18 18"/></g>
  </g>`;
}

function artHealth(p) {
  return `<g stroke-linecap="round" stroke-linejoin="round">
    <path d="M200 182c-12-9-66-42-66-86 0-24 18-40 39-40 13 0 22 6 27 16 5-10 14-16 27-16 21 0 39 16 39 40 0 44-54 77-66 86Z" fill="${p.accent}" stroke="${p.fg}" stroke-width="2.5"/>
    <path d="M146 110h28l9-20 14 40 11-27 8 7h28" fill="none" stroke="${p.card}" stroke-width="4"/>
    <circle cx="278" cy="154" r="25" fill="${p.card}" stroke="${p.fg}" stroke-width="2.5"/>
    <path d="M278 143v22M267 154h22" stroke="${p.signal}" stroke-width="5"/>
    <g transform="rotate(-28 104 84)">
      <rect x="76" y="73" width="56" height="22" rx="11" fill="${p.card}" stroke="${p.fg}" stroke-width="2.2"/>
      <path d="M104 73h17a11 11 0 0 1 0 22h-17Z" fill="${p.accent}" stroke="${p.fg}" stroke-width="2.2"/>
      <path d="M104 73v22" stroke="${p.fg}" stroke-width="1.8"/>
    </g>
    <g fill="${p.signal}"><circle cx="96" cy="150" r="5"/><circle cx="316" cy="86" r="4"/></g>
    <path d="M72 118h18M80 110v16M318 154h16M326 146v16" stroke="${p.fg}" stroke-width="1.8" opacity=".35"/>
  </g>`;
}

function artSports(p) {
  return `<g stroke-linecap="round" stroke-linejoin="round">
    <g fill="${p.signal}"><circle cx="92" cy="58" r="5"/><circle cx="304" cy="48" r="4"/><circle cx="330" cy="74" r="3"/></g>
    <path d="M112 48c8-4 16-4 24 0M286 196c8 4 16 4 24 0" fill="none" stroke="${p.fg}" stroke-width="1.6" opacity=".35"/>
    <path d="M160 56h80v36c0 32-18 54-40 54s-40-22-40-54V56Z" fill="${p.accent}" stroke="${p.fg}" stroke-width="2.5"/>
    <path d="M160 66h-22c0 26 8 42 30 46M240 66h22c0 26-8 42-30 46" fill="none" stroke="${p.fg}" stroke-width="2.5"/>
    <path d="M200 146v20" stroke="${p.fg}" stroke-width="2.5"/>
    <rect x="170" y="166" width="60" height="11" rx="2" fill="${p.fg}"/>
    <rect x="158" y="177" width="84" height="12" rx="2" fill="${p.card}" stroke="${p.fg}" stroke-width="2.5"/>
    <path d="M200 72l6 13 14 2-10 10 2 14-12-7-12 7 2-14-10-10 14-2Z" fill="${p.card}"/>
    <circle cx="294" cy="148" r="30" fill="${p.card}" stroke="${p.fg}" stroke-width="2.5"/>
    <path d="M294 132l13 10-5 15h-16l-5-15Z" fill="${p.accent}" stroke="${p.fg}" stroke-width="1.8"/>
    <g fill="none" stroke="${p.fg}" stroke-width="1.8"><path d="M281 142l-6-6M307 142l6-6M294 157v9M286 132l2-8M302 132l-2-8"/></g>
    <path d="M116 170c8 14 22 24 38 28M88 186c9 11 20 19 33 24" fill="none" stroke="${p.fg}" stroke-width="1.6" opacity=".35"/>
  </g>`;
}

function newsThumb(item, { lead = false, index = 0 } = {}) {
  const cat = categoryId(item);
  const seed = hashString(`${item.id || ''}|${item.url || ''}|${item.title || ''}`);
  const catIndex = Math.max(0, CATEGORY_ORDER.indexOf(cat));
  const tone = lead ? 'light' : (index + catIndex) % 3 === 1 ? 'dark' : 'light';
  const variant = lead ? 0 : (index + catIndex) % 4;
  const p = artColors(cat, tone);
  const uid = `${cat}-${seed.toString(36)}`;
  let motif;
  if (cat === 'india') motif = artIndia(p);
  else if (cat === 'business') motif = artBusiness(p);
  else if (cat === 'technology') motif = artTechnology(p);
  else if (cat === 'science') motif = artScience(p, uid);
  else if (cat === 'health') motif = artHealth(p);
  else if (cat === 'sports') motif = artSports(p);
  else motif = artWorld(p);
  // Publisher photo from the RSS feed when available; the original Briefline
  // SVG sits underneath as the no-image / failed-load fallback.
  const photo = typeof item.image === 'string' && /^https?:\/\//i.test(item.image.trim()) ? item.image.trim() : '';
  const credit = `Photo: ${item.sourceName || 'source'}`;
  const imgAttrs = lead
    ? 'loading="eager" fetchpriority="high" decoding="async"'
    : 'loading="lazy" decoding="async"';
  return `<div class="news-thumb${lead ? ' news-lead-thumb' : ''}${photo ? ' news-thumb-photo' : ''}" data-cat="${cat}" data-tone="${tone}" aria-hidden="true">
    <svg class="news-thumb-art" viewBox="0 0 400 225" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="400" height="225" fill="${p.bg}"/>
      ${artBackdrop(variant, p)}
      ${motif}
    </svg>
    ${photo ? `<img class="news-thumb-img" src="${esc(photo)}" alt="" ${imgAttrs} referrerpolicy="no-referrer" onerror="this.closest('.news-thumb').classList.add('news-thumb-fallback')">` : ''}
    <span class="news-thumb-tag mono">${photo ? esc(credit) : 'Illustration'}</span>
    ${photo ? '<span class="news-thumb-tag news-thumb-fallback-tag mono">Illustration</span>' : ''}
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Briefing components (same markup as /news)                          */
/* ------------------------------------------------------------------ */

function newsCard(item, { showDate = false, index = 0 } = {}) {
  const stamp = `${showDate ? `${shortDateLabel(item.date)} · ` : ''}${timeOf(item)} IST`;
  return `<article class="news-card">
  <div class="news-card-top mono">
    <span class="news-source">${esc(item.sourceName)}</span>
    <span class="sep"></span>
    <span>${esc(stamp)}</span>
  </div>
  ${newsThumb(item, { index })}
  <h3><a ${externalAttrs(item)}>${esc(item.title)}</a></h3>
  ${item.excerpt ? `<p>${esc(item.excerpt)}</p>` : ''}
  <a class="news-card-link" ${externalAttrs(item)} aria-label="Read at ${esc(item.sourceName)} — ${esc(item.title)}">Read at ${esc(item.sourceName)} ${arrowUpRight(13)}</a>
</article>`;
}

function briefingRail(ctx, { isLatest, activeDate }) {
  const latestCount = ctx.todayItems.length;
  const chips = [
    `<a class="news-chip${isLatest ? ' active' : ''}" href="/"><strong><span class="red-dot"></span> Latest</strong><span>${latestCount} ${latestCount === 1 ? 'story' : 'stories'}</span></a>`,
    ...ctx.railDays.map((d) => {
      const active = !isLatest && activeDate === d.date;
      return `<a class="news-chip${active ? ' active' : ''}" href="/briefing/${d.date}/"><strong>${esc(shortDateLabel(d.date))}</strong><span>${d.count} ${d.count === 1 ? 'story' : 'stories'}</span></a>`;
    }),
  ].join('');
  return `<nav class="news-rail" aria-label="Briefing dates">${chips}</nav>`;
}

function buildBriefingPage(ctx, day, { isLatest, route, activeDate }) {
  if (!day || day.items.length === 0) {
    const body = `${pageIntro(LATEST_INTRO)}
<section class="methodology section-rail">
  <article>
    <span class="mono eyebrow">BRIEFING IN PROGRESS</span>
    <h2>The next briefing is being compiled.</h2>
    <p>Fresh headlines are collected continuously through the day from trusted publishers. This page checks for new stories automatically — or browse earlier briefings in the meantime.</p>
    <a class="button primary" href="/archive/">Browse past briefings ${arrowUpRight(16)}</a>
  </article>
</section>`;
    const html = layout(ctx, {
      title: 'Daily News Briefing — Genuine Headlines, No War | Briefline',
      description: newsDescription(day, true),
      route,
      body,
      active: '/',
      isLatest: true,
      jsonLd: [],
    });
    writeRoute(route, html);
    addSitemap(route, ctx.stateUpdatedAt, 'hourly');
    return;
  }

  const items = day.items;
  const lead = pickLead(items) ?? items[0];
  const rest = items.filter((item) => item.id !== lead.id);
  const sections = CATEGORY_ORDER.map((id) => {
    const list = rest.filter((item) => categoryId(item) === id);
    return { id, name: CATEGORY_META[id].name, items: list };
  }).filter((section) => section.items.length > 0);
  const sources = sortedSources(items);
  const updated = formatIstTime(day.updatedAt || ctx.stateUpdatedAt) || formatIstTime(ctx.stateUpdatedAt);

  const intro = isLatest
    ? LATEST_INTRO
    : {
        label: `DAILY BRIEFING / ${day.label.toUpperCase()}`,
        title: `${day.label}.`,
        description: 'The stories that shaped the day, grouped by topic. Every headline links to the original report at its publisher.',
      };

  const sectionsHtml = sections
    .map(
      (section, index) => `<section class="news-section" id="cat-${section.id}" aria-labelledby="cat-${section.id}-title">
  <div class="news-section-head">
    <div>
      <span class="mono eyebrow">${pad2(index + 1)} / SECTION</span>
      <h2 id="cat-${section.id}-title">${esc(section.name)}</h2>
    </div>
    <span class="mono news-count">${section.items.length} ${section.items.length === 1 ? 'STORY' : 'STORIES'}</span>
  </div>
  <div class="news-grid">
    ${section.items.map((item, i) => newsCard(item, { index: i })).join('\n    ')}
  </div>
</section>`,
    )
    .join('\n');

  const body = `${pageIntro(intro)}
<section class="section-rail news-page" aria-label="Daily news briefing">
  ${briefingRail(ctx, { isLatest, activeDate })}
  <div class="news-meta mono">
    <span><span class="red-dot live-dot" aria-hidden="true"></span> ${esc(day.label.toUpperCase())}</span>
    <span${isLatest ? ' title="This page refreshes automatically every 2 minutes"' : ''}>UPDATED ${esc(updated)} IST · ${items.length} ${items.length === 1 ? 'STORY' : 'STORIES'} · ${sources.length} SOURCES</span>
  </div>

  <article class="news-lead">
    <div class="news-lead-main">
      ${newsThumb(lead, { lead: true })}
      <div class="news-lead-kicker mono">
        <span class="news-cat">${esc(categoryName(lead).toUpperCase())}</span>
        <span class="sep"></span>
        <span>${esc(String(lead.sourceName || '').toUpperCase())}</span>
        <span class="sep"></span>
        <span>${esc(timeOf(lead))} IST</span>
      </div>
      <h2><a ${externalAttrs(lead)}>${esc(lead.title)}</a></h2>
      ${lead.excerpt ? `<p>${esc(lead.excerpt)}</p>` : ''}
      <a class="text-action" ${externalAttrs(lead)}>Read the full report at ${esc(lead.sourceName)} ${arrowUpRight(15)}</a>
    </div>
    <aside class="news-index" aria-label="In this briefing">
      <h3>IN THIS BRIEFING</h3>
      <ol>
        ${sections
          .map(
            (section) =>
              `<li><a href="#cat-${section.id}">${esc(section.name)}<span>${section.items.length}</span></a></li>`,
          )
          .join('\n        ')}
      </ol>
      <p class="news-index-note">No war or conflict coverage. No story repeated on another day.</p>
    </aside>
  </article>

${sectionsHtml}

  <section class="news-note" aria-label="About this briefing">
    <div class="news-note-inner">
      <div>
        <span class="mono eyebrow">ABOUT THIS BRIEFING</span>
        <h2>Genuine news. One day each.</h2>
      </div>
      <p>Headlines link straight to the original reports at their publishers — ${esc(sources.join(', '))}. Excerpts are short summaries, never the full article. Stories are dated in Indian Standard Time and appear on one date only; later briefings never repeat them. War and armed-conflict coverage is filtered out by design. <a href="/about/">How Briefline works</a> · <a href="/contact/">Report an issue</a></p>
    </div>
  </section>
</section>`;

  const title = isLatest
    ? 'Daily News Briefing — Genuine Headlines, No War | Briefline'
    : `Daily News Briefing — ${day.label.replace(/^[A-Za-z]+, /, '')} | Briefline`;
  const html = layout(ctx, {
    title,
    description: newsDescription(day, isLatest),
    route,
    body,
    active: isLatest ? '/' : activeDate && ctx.today === activeDate ? '/' : '/archive/',
    isLatest,
    jsonLd: [newsJsonLd(day)],
  });
  writeRoute(route, html);
  addSitemap(route, day.updatedAt || ctx.stateUpdatedAt, isLatest ? 'hourly' : 'daily');
}

/* ------------------------------------------------------------------ */
/* Section pages                                                       */
/* ------------------------------------------------------------------ */

function buildSectionPage(ctx, catId) {
  const meta = CATEGORY_META[catId];
  const route = `/section/${catId}/`;
  const allDays = [{ date: ctx.today, items: ctx.todayItems }, ...ctx.pastDays];
  const allItems = allDays
    .flatMap((d) => d.items.map((it) => ({ ...it, date: it.date || d.date })))
    .filter((i) => categoryId(i) === catId)
    .sort(byPublishedDesc);
  const shown = allItems.slice(0, MAX_SECTION_STORIES);
  const daysWith = new Set(allItems.map((i) => i.date)).size;
  const latestIso = allItems[0]?.publishedAt || ctx.stateUpdatedAt;

  const title = `${meta.name} News — Latest Headlines | Briefline`;
  const description = `${meta.name} news from Briefline: ${allItems.length} ${allItems.length === 1 ? 'story' : 'stories'} across ${daysWith} ${daysWith === 1 ? 'day' : 'days'} from established publishers, linked to the original reports. No war coverage.`;

  const countsAll = countBy(
    allDays.flatMap((d) => d.items),
    categoryId,
  );
  const railChips = [
    `<a class="news-chip${ctx.todayItems.length ? '' : ' active'}" href="/"><strong><span class="red-dot"></span> Latest</strong><span>${ctx.todayItems.length} ${ctx.todayItems.length === 1 ? 'story' : 'stories'}</span></a>`,
    ...CATEGORY_ORDER.map((id) => {
      const count = countsAll.get(id) || 0;
      return `<a class="news-chip${id === catId ? ' active' : ''}" href="/section/${id}/"><strong>${esc(CATEGORY_META[id].name)}</strong><span>${count} ${count === 1 ? 'story' : 'stories'}</span></a>`;
    }),
  ].join('');

  const grid = shown.length
    ? `<section class="news-section no-border" aria-labelledby="latest-section-title">
    <div class="news-section-head">
      <div>
        <span class="mono eyebrow">LATEST / ${esc(meta.name.toUpperCase())}</span>
        <h2 id="latest-section-title">Latest in ${esc(meta.name)}</h2>
      </div>
      <span class="mono news-count">${allItems.length > MAX_SECTION_STORIES ? `SHOWING ${shown.length} OF ${allItems.length}` : `${shown.length} ${shown.length === 1 ? 'STORY' : 'STORIES'}`}</span>
    </div>
    <div class="news-grid">
      ${shown.map((it, i) => newsCard(it, { showDate: true, index: i })).join('\n      ')}
    </div>
    ${allItems.length > MAX_SECTION_STORIES ? `<p class="news-empty-note">Showing the latest ${MAX_SECTION_STORIES} of ${allItems.length} ${esc(meta.name)} stories in the archive.</p>` : ''}
  </section>`
    : `<section class="news-section no-border" aria-labelledby="latest-section-title">
    <div class="news-section-head">
      <div>
        <span class="mono eyebrow">LATEST / ${esc(meta.name.toUpperCase())}</span>
        <h2 id="latest-section-title">No ${esc(meta.name)} stories yet.</h2>
      </div>
    </div>
    <p class="news-empty-note">Stories from this section will appear here as soon as they pass the filter. Try today’s briefing or the archive in the meantime. <a href="/">Today’s briefing</a> · <a href="/archive/">Past briefings</a></p>
  </section>`;

  const body = `${pageIntro({ label: `SECTION / ${meta.name.toUpperCase()}`, title: `${meta.name}.`, description: meta.short })}
<section class="section-rail news-page section-page" aria-label="${esc(meta.name)} news">
  <nav class="news-rail" aria-label="Sections">${railChips}</nav>
  <div class="news-meta mono">
    <span><span class="red-dot live-dot" aria-hidden="true"></span> ${esc(meta.name.toUpperCase())}</span>
    <span>${allItems.length} ${allItems.length === 1 ? 'STORY' : 'STORIES'} · ${daysWith} ${daysWith === 1 ? 'DAY' : 'DAYS'} · ${sourcesCount(allItems)} SOURCES</span>
  </div>
  <p class="news-intro">${esc(meta.intro)}</p>
  ${grid}
</section>`;

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      url: `${ORIGIN}${route}`,
      description: clip(description, 220),
      inLanguage: 'en-IN',
      isPartOf: { '@type': 'WebSite', name: SITE.name, url: ORIGIN },
    },
  ];

  const html = layout(ctx, { title, description, route, body, active: route, jsonLd });
  writeRoute(route, html);
  addSitemap(route, latestIso, 'daily');
}

/* ------------------------------------------------------------------ */
/* Archive page                                                        */
/* ------------------------------------------------------------------ */

function buildArchivePage(ctx) {
  const { todayDay, todayItems, pastDays } = ctx;
  const updatedTime = formatIstTime(ctx.stateUpdatedAt);
  const totalStories = todayItems.length + pastDays.reduce((a, d) => a + d.items.length, 0);
  const editions = pastDays.length + (todayItems.length ? 1 : 0);
  const route = '/archive/';
  const title = 'News Archive — Every Briefline Edition | Briefline';
  const description = `Browse every edition of Briefline by date. ${editions} ${editions === 1 ? 'edition' : 'editions'} and ${totalStories} linked stories from established publishers, frozen by India Standard Time.`;

  const topList = (items) =>
    items
      .slice(0, 3)
      .map((it) => `<li><a ${externalAttrs(it)}>${esc(it.title)}</a></li>`)
      .join('\n          ');

  const rows = [];
  if (todayItems.length) {
    rows.push(`<article class="archive-row">
        <div>
          <span class="mono eyebrow">LIVE TODAY · ${esc(todayDay.date)}</span>
          <h2><a href="/">${esc(todayDay.label)}</a></h2>
          <span class="archive-meta mono">${updatedTime ? `UPDATED ${esc(updatedTime)} IST · ` : ''}${todayItems.length} ${todayItems.length === 1 ? 'STORY' : 'STORIES'} · ${sourcesCount(todayItems)} SOURCES</span>
        </div>
        <ol class="archive-headlines">${topList(todayItems)}</ol>
        <a class="button outline" href="/">Open latest ${arrowUpRight(13)}</a>
      </article>`);
  }
  for (const day of pastDays) {
    const items = day.items;
    rows.push(`<article class="archive-row">
        <div>
          <span class="mono eyebrow">ARCHIVED · ${esc(day.date)}</span>
          <h2><a href="/briefing/${day.date}/">${esc(day.label)}</a></h2>
          <span class="archive-meta mono">${items.length} ${items.length === 1 ? 'STORY' : 'STORIES'} · ${sourcesCount(items)} SOURCES</span>
        </div>
        <ol class="archive-headlines">${topList(items)}</ol>
        <a class="button outline" href="/briefing/${day.date}/">Open briefing ${arrowUpRight(13)}</a>
      </article>`);
  }

  const chips = [
    `<a class="news-chip" href="/"><strong><span class="red-dot"></span> Latest</strong><span>${todayItems.length} ${todayItems.length === 1 ? 'story' : 'stories'}</span></a>`,
    ...ctx.railDays.map(
      (d) =>
        `<a class="news-chip" href="/briefing/${d.date}/"><strong>${esc(shortDateLabel(d.date))}</strong><span>${d.count} ${d.count === 1 ? 'story' : 'stories'}</span></a>`,
    ),
  ].join('');

  const body = `${pageIntro({
    label: 'ARCHIVE / EVERY BRIEFING',
    title: 'Past briefings.',
    description: 'Every edition of Briefline, date by date. Today’s briefing stays live on the home page; once a date ends in India Standard Time it is kept here in the archive.',
  })}
<section class="section-rail news-page section-page" aria-label="Briefing archive">
  <nav class="news-rail" aria-label="Briefing dates">${chips}</nav>
  <div class="news-meta mono">
    <span><span class="red-dot" aria-hidden="true"></span> ARCHIVE</span>
    <span>${editions} ${editions === 1 ? 'EDITION' : 'EDITIONS'} · ${totalStories} STORIES</span>
  </div>
  ${
    rows.length
      ? `<div class="archive-list">${rows.join('\n      ')}</div>`
      : `<section class="news-section no-border"><div class="news-section-head"><div><span class="mono eyebrow">ARCHIVE</span><h2>No editions yet.</h2></div></div><p class="news-empty-note">The first briefing is on its way. <a href="/">Today’s briefing</a></p></section>`
  }
</section>`;

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      url: `${ORIGIN}${route}`,
      description: clip(description, 220),
      inLanguage: 'en-IN',
      isPartOf: { '@type': 'WebSite', name: SITE.name, url: ORIGIN },
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: editions,
        itemListElement: [
          ...(todayItems.length
            ? [{ '@type': 'ListItem', position: 1, name: `Latest — ${todayDay.label}`, url: `${ORIGIN}/` }]
            : []),
          ...pastDays.map((d, i) => ({
            '@type': 'ListItem',
            position: (todayItems.length ? 2 : 1) + i,
            name: d.label,
            url: `${ORIGIN}/briefing/${d.date}/`,
          })),
        ],
      },
    },
  ];

  const html = layout(ctx, { title, description, route, body, active: route, jsonLd });
  writeRoute(route, html);
  addSitemap(route, ctx.stateUpdatedAt, 'daily');
}

/* ------------------------------------------------------------------ */
/* Static pages                                                        */
/* ------------------------------------------------------------------ */

function buildStaticPage(ctx, key) {
  const page = STATIC_PAGES[key];
  const route = page.path;
  const type = key === 'about' ? 'AboutPage' : key === 'contact' ? 'ContactPage' : 'WebPage';
  const body = `${pageIntro({ label: page.eyebrow, title: page.title, description: page.dek })}
<section class="methodology section-rail">
${page.body.trim()}
</section>`;

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': type,
      name: page.pageTitle,
      url: `${ORIGIN}${route}`,
      description: clip(page.description, 220),
      inLanguage: 'en-IN',
      isPartOf: { '@type': 'WebSite', name: SITE.name, url: ORIGIN },
    },
  ];

  const html = layout(ctx, {
    title: page.pageTitle,
    description: page.description,
    route,
    body,
    active: route,
    jsonLd,
  });
  writeRoute(route, html);
  addSitemap(route, ctx.stateUpdatedAt, 'monthly');
}

/* ------------------------------------------------------------------ */
/* 404 page (matches the /news error boundary: no header or footer)    */
/* ------------------------------------------------------------------ */

function buildNotFound(ctx) {
  const ver = ctx.assetVer;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Page not found — Briefline</title>
  <meta name="description" content="This page could not be found on Briefline. Return to today’s briefing or browse past editions.">
  <meta name="robots" content="noindex, follow">
  <meta name="theme-color" content="#fcfcfc">
  <meta name="google-adsense-account" content="ca-pub-2705278692493149">
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2705278692493149"
     crossorigin="anonymous"></script>
  <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=${ver}">
  <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=${ver}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&amp;family=Manrope:wght@400;500;600;700;800&amp;family=IBM+Plex+Mono:wght@400;500&amp;display=swap">
  <link rel="stylesheet" href="/assets/site.css?v=${ver}">
</head>
<body>
  <div id="root"><main id="main-content" class="not-found-page"><div class="not-found-inner">
    <span class="mono eyebrow">ERROR / 404 — PAGE NOT FOUND</span>
    <h1>This page isn’t in today’s briefing.</h1>
    <p>The link may be old, mistyped, or a briefing date that is not in the archive. Try the live briefing or look through past editions.</p>
    <p class="not-found-actions"><a class="button primary" href="/">Today’s briefing ${arrowUpRight(16)}</a></p>
    <p class="not-found-links">Or browse <a href="/archive/">past briefings</a>, <a href="/section/world/">World</a>, <a href="/section/india/">India</a>, <a href="/about/">how Briefline works</a>, or the <a href="/standards/">editorial standards</a>.</p>
  </div></main></div>
</body>
</html>
`;
  writeOut('404.html', html);
}

/* ------------------------------------------------------------------ */
/* Feeds + machine files                                               */
/* ------------------------------------------------------------------ */

function buildRss(ctx) {
  const { todayItems, pastDays } = ctx;
  const items = [
    ...todayItems,
    ...pastDays.flatMap((d) => d.items.map((it) => ({ ...it, date: it.date || d.date }))),
  ]
    .filter((i) => i && i.title && i.url && i.publishedAt)
    .sort(byPublishedDesc)
    .slice(0, 100);

  const rssItems = items
    .map((item) => {
      const pubDate = new Date(item.publishedAt);
      const desc = `${item.excerpt ? `${item.excerpt} ` : ''}Reported by ${item.sourceName}. Read the full story at the original publisher.`;
      return `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.url)}</link>
      <guid isPermaLink="false">briefline-${escapeXml(item.id || item.url)}</guid>
      <pubDate>${Number.isFinite(pubDate.getTime()) ? pubDate.toUTCString() : new Date().toUTCString()}</pubDate>
      <category>${escapeXml(categoryName(item))}</category>
      <description>${escapeXml(desc)}</description>
    </item>`;
    })
    .join('\n');

  const lastBuild = Number.isFinite(Date.parse(ctx.stateUpdatedAt)) ? new Date(ctx.stateUpdatedAt).toUTCString() : new Date().toUTCString();
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Briefline — ${escapeXml(SITE.tagline)}</title>
    <link>${ORIGIN}/</link>
    <atom:link href="${ORIGIN}/feed.xml" rel="self" type="application/rss+xml"/>
    <description>${escapeXml(SITE.shortDescription)}</description>
    <language>en-in</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
    <ttl>5</ttl>
    <generator>Briefline static generator</generator>
    <copyright>© ${ctx.today.slice(0, 4)} Briefline. Headlines and excerpts belong to their publishers.</copyright>
    <image>
      <url>${ORIGIN}/assets/og.png</url>
      <title>Briefline</title>
      <link>${ORIGIN}/</link>
    </image>
${rssItems}
  </channel>
</rss>
`;
  writeOut('feed.xml', feed);
}

function buildSitemap() {
  const urls = sitemap
    .map(
      (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
    ${entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ''}
    <changefreq>${entry.changefreq}</changefreq>
  </url>`,
    )
    .join('\n');
  writeOut(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`,
  );
}

function buildMachineFiles(ctx) {
  writeOut('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  writeOut('ads.txt', `google.com, ${SITE.adsensePub}, DIRECT, f08c47fec0942fa0\n`);
  const feed = {
    name: SITE.name,
    updatedAt: ctx.stateUpdatedAt,
    today: ctx.today,
    todayLabel: ctx.todayDay.label,
    counts: {
      todayStories: ctx.todayItems.length,
      archiveDays: ctx.pastDays.length,
      sections: CATEGORY_ORDER.filter((id) => ctx.todayItems.some((i) => categoryId(i) === id)).length,
    },
    days: [
      { date: ctx.today, label: ctx.todayDay.label, count: ctx.todayItems.length, live: true },
      ...ctx.pastDays.map((d) => ({ date: d.date, label: d.label, count: d.items.length, live: false })),
    ],
  };
  writeOut('news-feed.json', `${JSON.stringify(feed, null, 2)}\n`);
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

function main() {
  const started = Date.now();
  const now = new Date();
  const today = istDate(now.getTime());
  const raw = readArchive();

  const todayRaw = raw.days[today];
  const todayDay = {
    date: today,
    label: todayRaw?.label || labelForDate(today),
    updatedAt: todayRaw?.updatedAt || '',
    items: cleanedItems(todayRaw),
  };
  const todayItems = todayDay.items;
  const pastDays = Object.values(raw.days)
    .filter((d) => d && typeof d.date === 'string' && d.date < today)
    .map((d) => ({ date: d.date, label: d.label || labelForDate(d.date), updatedAt: d.updatedAt || '', items: cleanedItems(d) }))
    .filter((d) => d.items.length > 0)
    .sort((a, b) => b.date.localeCompare(a.date));

  const railDays = [
    ...(todayItems.length ? [{ date: today, label: todayDay.label, count: todayItems.length }] : []),
    ...pastDays.map((d) => ({ date: d.date, label: d.label, count: d.items.length })),
  ];

  const stateUpdatedAt = raw.updatedAt || todayDay.updatedAt || now.toISOString();

  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  filesWritten = 0;
  bytesWritten = 0;
  htmlPages = 0;
  sitemap.length = 0;

  for (const name of fs.readdirSync(ASSETS_SRC)) {
    const file = path.join(ASSETS_SRC, name);
    if (fs.statSync(file).isFile()) writeOut(`assets/${name}`, fs.readFileSync(file));
  }

  const ctx = {
    now,
    today,
    todayLabel: todayDay.label,
    todayDay,
    todayItems,
    pastDays,
    railDays,
    stateUpdatedAt,
    assetVer: assetVersion(),
  };

  // Latest briefing at /, plus the dated briefing for today (as /news/<today> does).
  buildBriefingPage(ctx, todayDay, { isLatest: true, route: '/', activeDate: today });
  if (todayItems.length) {
    buildBriefingPage(ctx, todayDay, { isLatest: false, route: `/briefing/${today}/`, activeDate: today });
  }
  for (const day of pastDays) {
    buildBriefingPage(ctx, day, { isLatest: false, route: `/briefing/${day.date}/`, activeDate: day.date });
  }
  for (const id of CATEGORY_ORDER) buildSectionPage(ctx, id);
  buildArchivePage(ctx);
  for (const key of Object.keys(STATIC_PAGES)) buildStaticPage(ctx, key);
  buildNotFound(ctx);
  buildRss(ctx);
  buildSitemap();
  buildMachineFiles(ctx);

  const summary = {
    builtAt: now.toISOString(),
    today,
    todayLabel: todayDay.label,
    stateUpdatedAt,
    todayStories: todayItems.length,
    pastDays: pastDays.length,
    pages: htmlPages,
    files: filesWritten,
    bytes: bytesWritten,
    sections: Object.fromEntries(CATEGORY_ORDER.map((id) => [id, todayItems.filter((i) => categoryId(i) === id).length])),
  };
  fs.writeFileSync(SUMMARY_FILE, `${JSON.stringify(summary, null, 2)}\n`);

  console.log(`[build] ${today} (${todayDay.label}) — today: ${todayItems.length} stories, archive: ${pastDays.length} past day(s)`);
  console.log(`[build] wrote ${htmlPages} HTML pages, ${filesWritten} files, ${(bytesWritten / 1024).toFixed(1)} KB in ${Date.now() - started}ms`);
  console.log(`[build] summary: ${SUMMARY_FILE}`);
  console.log(`SITE_BUILD=${JSON.stringify({ pages: htmlPages, files: filesWritten, today: todayItems.length, pastDays: pastDays.length })}`);
}

main();
