#!/usr/bin/env node
/**
 * Briefline daily briefing builder.
 *
 * Pulls headlines straight from publisher RSS feeds (no aggregators), drops
 * war / armed-conflict coverage and non-news filler, assigns every story to
 * its India Standard Time (IST) calendar date, and guarantees that a story is
 * never repeated on another day.
 *
 * Files it reads / writes:
 *   news-archive.json        accepted stories per IST date (source of truth)
 *   news-seen.json           every story ever accepted (URL + title tokens) so
 *                            repeats and near-duplicates are rejected later
 *   news-feed-cache.json     last XML + ETag/Last-Modified per feed so
 *                            unchanged feeds answer 304 (conditional GET)
 *   news-update-status.json  summary for the update orchestrator / logs
 *
 * Run: node fetch-news.mjs
 * Prints a final `NEW_ITEMS=<n>` line (n = stories newly added to the site).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVE_FILE = path.join(ROOT, 'news-archive.json');
const SEEN_FILE = path.join(ROOT, 'news-seen.json');
const STATUS_FILE = path.join(ROOT, 'news-update-status.json');
const CACHE_FILE = path.join(ROOT, 'news-feed-cache.json');

const IST_OFFSET_MS = 330 * 60 * 1000; // +05:30
const MAX_PER_CATEGORY = 7;
const MAX_PER_SOURCE_PER_CATEGORY = 3;
const KEEP_ARCHIVE_DAYS = 60;
const KEEP_SEEN_DAYS = 240;
const FETCH_TIMEOUT_MS = 15000;
const USER_AGENT =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CATEGORIES = [
	{ id: 'world', name: 'World' },
	{ id: 'india', name: 'India' },
	{ id: 'business', name: 'Business & Economy' },
	{ id: 'technology', name: 'Technology' },
	{ id: 'science', name: 'Science & Environment' },
	{ id: 'health', name: 'Health' },
	{ id: 'sports', name: 'Sports' },
];
const CATEGORY_NAMES = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.name]));

const SOURCE_NAMES = {
	bbc: 'BBC News',
	thehindu: 'The Hindu',
	indianexpress: 'The Indian Express',
	hindustantimes: 'Hindustan Times',
	ndtv: 'NDTV',
	betterindia: 'The Better India',
	livemint: 'Mint',
	economictimes: 'The Economic Times',
	sciencedaily: 'ScienceDaily',
	nasa: 'NASA',
	physorg: 'Phys.org',
	medicalxpress: 'Medical Xpress',
};

/**
 * Feed order matters: specific-section feeds come before general "top
 * stories" feeds, so a story that appears in several feeds keeps the most
 * specific section. The first accepted version also wins deduplication.
 */
const SOURCES = [
	// India
	{ id: 'thehindu-national', source: 'thehindu', category: 'india', url: 'https://www.thehindu.com/news/national/feeder/default.rss' },
	{ id: 'ie-india', source: 'indianexpress', category: 'india', url: 'https://indianexpress.com/section/india/feed/' },
	{ id: 'ht-india', source: 'hindustantimes', category: 'india', url: 'https://www.hindustantimes.com/feeds/rss/india-news/rssfeed.xml' },
	{ id: 'betterindia', source: 'betterindia', category: 'india', url: 'https://www.thebetterindia.com/feed/' },
	// Business
	{ id: 'bbc-business', source: 'bbc', category: 'business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
	{ id: 'thehindu-business', source: 'thehindu', category: 'business', url: 'https://www.thehindu.com/business/feeder/default.rss' },
	{ id: 'ie-business', source: 'indianexpress', category: 'business', url: 'https://indianexpress.com/section/business/feed/' },
	{ id: 'livemint', source: 'livemint', category: 'business', url: 'https://www.livemint.com/rss/news' },
	// Technology
	{ id: 'bbc-tech', source: 'bbc', category: 'technology', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml' },
	{ id: 'ie-tech', source: 'indianexpress', category: 'technology', url: 'https://indianexpress.com/section/technology/feed/' },
	{ id: 'et-tech', source: 'economictimes', category: 'technology', url: 'https://economictimes.indiatimes.com/tech/rssfeeds/13357270.cms' },
	{ id: 'thehindu-scitech', source: 'thehindu', category: 'science', refine: true, url: 'https://www.thehindu.com/sci-tech/feeder/default.rss' },
	// Science & Environment
	{ id: 'bbc-science', source: 'bbc', category: 'science', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml' },
	{ id: 'sciencedaily', source: 'sciencedaily', category: 'science', url: 'https://www.sciencedaily.com/rss/top/science.xml' },
	{ id: 'physorg', source: 'physorg', category: 'science', url: 'https://phys.org/rss-feed/' },
	{ id: 'nasa', source: 'nasa', category: 'science', url: 'https://www.nasa.gov/feed/' },
	// Health
	{ id: 'bbc-health', source: 'bbc', category: 'health', url: 'https://feeds.bbci.co.uk/news/health/rss.xml' },
	{ id: 'medicalxpress', source: 'medicalxpress', category: 'health', url: 'https://medicalxpress.com/rss-feed/' },
	// Sports
	{ id: 'bbc-sport', source: 'bbc', category: 'sports', url: 'https://feeds.bbci.co.uk/sport/rss.xml' },
	{ id: 'thehindu-sport', source: 'thehindu', category: 'sports', url: 'https://www.thehindu.com/sport/feeder/default.rss' },
	{ id: 'ie-sports', source: 'indianexpress', category: 'sports', url: 'https://indianexpress.com/section/sports/feed/' },
	// World & international (after specific sections so topic sections win overlaps)
	{ id: 'thehindu-international', source: 'thehindu', category: 'world', url: 'https://www.thehindu.com/news/international/feeder/default.rss' },
	{ id: 'bbc-world', source: 'bbc', category: 'world', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
	// General / top-stories feeds last
	{ id: 'bbc-top', source: 'bbc', category: 'world', url: 'https://feeds.bbci.co.uk/news/rss.xml' },
	{ id: 'ndtv-top', source: 'ndtv', category: 'india', url: 'https://feeds.feedburner.com/ndtvnews-top-stories' },
	{ id: 'ndtv-india', source: 'ndtv', category: 'india', url: 'https://feeds.feedburner.com/ndtvnews-india-news' },
	{ id: 'et-top', source: 'economictimes', category: 'business', url: 'https://economictimes.indiatimes.com/rssfeedstopstories.cms' },
];

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES = {
	amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
	rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d',
	ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', middot: '\u00b7', bull: '\u2022',
	copy: '\u00a9', reg: '\u00ae', trade: '\u2122', deg: '\u00b0',
	laquo: '\u00ab', raquo: '\u00bb', pound: '\u00a3', euro: '\u20ac', yen: '\u00a5', cent: '\u00a2',
	frac12: '\u00bd', frac14: '\u00bc', frac34: '\u00be', times: '\u00d7', divide: '\u00f7',
	eacute: '\u00e9', egrave: '\u00e8', agrave: '\u00e0', ccedil: '\u00e7',
	uuml: '\u00fc', ouml: '\u00f6', auml: '\u00e4', ntilde: '\u00f1', szlig: '\u00df',
	rarr: '\u2192', larr: '\u2190', uarr: '\u2191', darr: '\u2193', harr: '\u2194',
	prime: '\u2032', Prime: '\u2033', shy: '', zwj: '', zwnj: '', ensp: ' ', emsp: ' ', thinsp: ' ',
};

function decodeEntities(input) {
	return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, code) => {
		if (code[0] === '#') {
			const hex = code[1].toLowerCase() === 'x';
			const n = hex ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
			if (!Number.isFinite(n) || n < 9 || n > 0x10ffff) return match;
			try {
				return String.fromCodePoint(n);
			} catch {
				return match;
			}
		}
		const value = NAMED_ENTITIES[code] ?? NAMED_ENTITIES[code.toLowerCase()];
		return value !== undefined ? value : match;
	});
}

/** Strip CDATA, tags and entities, collapse whitespace. */
function cleanText(raw) {
	if (!raw) return '';
	let s = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
	s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
	s = s.replace(/<[^>]*>/g, ' ');
	s = decodeEntities(s);
	s = s.replace(/<[^>]*>/g, ' '); // entities that decoded into markup
	s = decodeEntities(s); // streams frequently double-encode (&amp;nbsp;)
	return s.replace(/\s+/g, ' ').trim();
}

/** Return the inner XML of the first matching tag (CDATA intact). */
function tagRaw(block, ...names) {
	for (const name of names) {
		const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i');
		const m = block.match(re);
		if (m && m[1].trim()) return m[1].trim();
	}
	return '';
}

function truncate(text, max) {
	if (text.length <= max) return text;
	const cut = text.slice(0, max);
	const lastSpace = cut.lastIndexOf(' ');
	return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.\-–—]+$/, '')}\u2026`;
}

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

// Phrases that contain "war" but are not about armed conflict.
const NON_WAR_PHRASES =
	/\b(?:trade|price|bidding|culture|turf|gang|tariff|subsidy|discount)\s+wars?\b|\bwar (?:on|against) (?:inflation|poverty|cancer|drugs|corruption|malnutrition|hunger|obesity|pollution|plastic|diabetes|traffic)\b/gi;

// War / armed-conflict / defence-force coverage, deliberately broad.
const WAR_PATTERN = new RegExp(
	'\\b(?:' +
		[
			'wars?', 'warfare', 'wartime', 'warmonger\\w*',
			'cease[- ]?fires?', 'truces?', 'armistice',
			'air[- ]?strikes?', 'air[- ]?raids?', 'missile strikes?', 'drone strikes?', 'rocket attacks?', 'missile attacks?',
			'terror(?:ist)? attacks?', 'suicide (?:bombings?|attacks?|blasts?)', 'bomb (?:blasts?|attacks?)', 'car bombs?', 'bombings?',
			'strikes? on', 'shelling', 'bombardments?', 'bombarded',
			'invasions?', 'invade[sd]?', 'invading', 'military occupations?', 'annexation', 'annexed',
			'missiles?', 'artillery', 'ammunition', 'weapons?', 'arms (?:deals?|sales?|race|suppl(?:y|ies)|embargo|smuggl\\w*|seiz\\w*|traffick\\w*)',
			'warplanes?', 'warships?', 'fighter jets?', 'combat (?:aircraft|jets?|troops?|drones?)', 'attack (?:aircraft|helicopters?|drones?)',
			'troops?', 'soldiers?', 'arm(?:y|ies)', 'nav(?:y|ies)', 'air forces?', 'armed forces', 'paramilitary', 'militar(?:y|ies)',
			'terror\\w*', 'counter-?terror\\w*',
			'gunmen', 'hostages?', 'grenades?', 'landmines?', 'explosives', 'suicide bomb\\w*',
			'(?:ship|vessel|tanker|freighter|cargo ship)s? (?:targeted|attacked|hit|seized|struck)',
			'(?:attacks?|strikes?) (?:on|against) (?:ships?|vessels?|tankers?)',
			'frontlines?', 'front lines?', 'battlefields?', 'clashes', 'armed conflicts?', 'military conflicts?', 'war zones?', 'conflict zones?', 'combat zones?',
			'(?:military|ground|air|major|new|summer|winter|spring|autumn|final|full-scale|taliban|army|troops?)\\s+offensives?',
			'offensives? (?:on|against|in)', 'counter-?offensives?', 'counterinsurgency', 'insurgenc(?:y|ies)',
			'peace (?:talks?|deals?|process|agreement|accord|treaty|summit|corridor|keepers?|plan)',
			'genocide', 'massacres?', 'atrocit(?:y|ies)', 'war crimes?', 'crimes against humanity', 'ethnic cleansing',
			'coups?', 'juntas?', 'conscription', 'mobilisation', 'mobilization',
			'military (?:drills?|exercises?|aid|assistance|support|spending|budget|bases?|operations?|offensives?|strikes?|action|presence|equipment|hardware|vehicles?|aircraft|helicopters?|drones?)',
			'defen[cs]e (?:ministry|ministries|forces?|department|secretary|minister|chiefs?|officials?|budget|spending)',
			'ministry of defen[cs]e', 'pentagon',
			'border (?:clash(?:es)?|tensions?|firing|violations?|standoff|dispute)', 'line of control',
			'nuclear (?:weapons?|warheads?|tests?|testing|arsenal|programme|program|proliferation|deterrence|submarines?|missiles?)',
			'hezbollah', 'hamas', 'taliban', 'isis', 'islamic state', 'al-qaeda', 'al qaeda', 'boko haram', 'houthis?', 'jihad', 'intifada', 'holy war',
			'ukraine', 'ukrainian', 'kyiv', 'kiev', 'crimea', 'crimean', 'donbas', 'zaporizhzhia', 'kherson', 'kharkiv', 'odesa', 'odessa', 'bakhmut', 'kursk',
			'gaza', 'west bank', 'rafah', 'khan younis', 'idf', 'iron dome',
			'israeli (?:strikes?|military|troops|forces|airstrikes?|army|offensive|raids?|attacks?|shelling|bombardment|hostages?|settlers?|settlements?)',
			'putin', 'kremlin', 'zelensk\\w+', 'nato (?:troops?|forces?|jets?|warplanes?)',
			'myanmar (?:military|junta|army|forces)', 'tatmadaw', 'junta',
			'kashmir (?:militants?|militancy|insurgents?|terror|encounter|forces)', 'military coup', 'coup attempt',
		].join('|') +
		')\\b',
	'i'
);

function isWarRelated(text) {
	return WAR_PATTERN.test(text.replace(NON_WAR_PHRASES, ' '));
}

// Filler that is not genuine news: puzzles, horoscopes, tips, box office etc.
const NON_NEWS =
	/\b(?:horoscopes?|astrology|astrological|numerology|rashifal|wordle|quordle|dordle|crossword|sudoku|jumble|spelling bee|scrabble|puzzle (?:answers?|solutions?)|quiz (?:answers?|solutions?)|trivia quiz|live score|live scores|scorecard|match preview|match prediction|predicted (?:xi|playing)|playing xi|dream11|fantasy (?:cricket|football|kabaddi|league|sports)|betting (?:tips?|odds|sites?)|casino|lottery (?:results?|sambad)|satta|matka|gold (?:rates?|prices?) today|silver (?:rates?|prices?) today|petrol,? diesel (?:prices?|rates?) today|weather (?:forecast|update today)|movie review|box office (?:collections?|predictions?|day \d+)|bigg boss|whatsapp status|good morning|good night|shayari|viral video|trending video|photo gallery|web stories?)\b/i;

// Sports fixtures / live blogs that are not news stories.
const SPORTS_JUNK =
	/\b(?:live (?:updates?|score|blog|streaming|telecast)|scorecard|match preview|match prediction|predicted (?:xi|playing)|playing xi|how to watch|where to watch|live streaming|dream11|fantasy (?:cricket|football|kabaddi|league|sports)|betting (?:tips?|odds|sites?)|odds|transfer (?:rumours?|talk|gossip)|rumour mill|points table|full squad|squads? announced|probable)\b/i;

function refineCategory(feedId, category, title) {
	if (feedId !== 'thehindu-scitech') return category;
	if (/\b(?:ai|artificial intelligence|smartphones?|phones?|gadgets?|laptops?|chips?|semiconductors?|software|apps?|cyber|internet|robots?|robotics|startups?|tech|technology|digital|social media|google|apple|microsoft|meta|openai|chatgpt|5g|6g|evs?|electric vehicles?)\b/i.test(title)) return 'technology';
	if (/\b(?:health|disease|virus|cancer|vaccines?|hospitals?|patients?|medical|medicine|flu|covid|mers|outbreak|infection)\b/i.test(title)) return 'health';
	return category;
}

/* ------------------------------------------------------------------ */
/* URLs                                                                */
/* ------------------------------------------------------------------ */

const TRACKING_PARAMS = new Set([
	'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name', 'utm_reader',
	'at_medium', 'at_campaign', 'at_custom1', 'at_custom2', 'at_custom3', 'at_custom4',
	'ocid', 'ref', 'ref_src', 'fbclid', 'gclid', 'igshid', 'cmpid', 'smid', 'ncid', 'sr_share',
	'cx_testid', 'from', 'publisher', 'partner', 'outputtype', 'mkt_tok', '_ga', 'mc_cid', 'mc_eid',
	's_cid', 'wt.mc_id', 'taid', 'trk', 'tracking_id', 'story_source', 'src',
]);

/**
 * Clean an article URL for display (drops hash + tracking params) and return
 * the canonical key used for deduplication.
 */
function inspectUrl(rawUrl) {
	if (!rawUrl) return null;
	let u;
	try {
		u = new URL(rawUrl.trim());
	} catch {
		return null;
	}
	if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
	u.hash = '';
	u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
	for (const key of [...u.searchParams.keys()]) {
		const lower = key.toLowerCase();
		if (TRACKING_PARAMS.has(lower) || lower.startsWith('utm_')) u.searchParams.delete(key);
	}
	u.pathname = u.pathname.replace(/\/+$/, '') || '/';
	if (u.pathname === '/') return null; // section / home page, not an article
	u.searchParams.sort();
	const url = u.toString();
	const key = `${u.hostname}${u.pathname}${u.search}`.toLowerCase();
	return { url, key };
}

/* ------------------------------------------------------------------ */
/* RSS parsing                                                         */
/* ------------------------------------------------------------------ */

async function fetchFeed(source, cached) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
	try {
		const headers = {
			'User-Agent': USER_AGENT,
			Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
		};
		// Conditional GET: send the validators saved on the last run so an
		// unchanged feed answers 304 Not Modified (headers only, no body).
		const cachedXml = cached?.xml;
		if (cachedXml && cached.etag) headers['If-None-Match'] = cached.etag;
		if (cachedXml && cached.lastModified) headers['If-Modified-Since'] = cached.lastModified;
		const res = await fetch(source.url, { signal: controller.signal, redirect: 'follow', headers });
		const etag = res.headers.get('etag') ?? undefined;
		const lastModified = res.headers.get('last-modified') ?? undefined;
		if (res.status === 304) {
			if (!cachedXml) return { ok: false, error: 'HTTP 304 without cache' };
			return {
				ok: true,
				xml: cachedXml,
				notModified: true,
				etag: etag ?? cached.etag,
				lastModified: lastModified ?? cached.lastModified,
			};
		}
		if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
		return { ok: true, xml: await res.text(), etag, lastModified };
	} catch (err) {
		return { ok: false, error: String(err?.cause?.code || err?.message || err).slice(0, 80) };
	} finally {
		clearTimeout(timer);
	}
}

/* ------------------------------------------------------------------ */
/* Feed images (the publisher's own lead photo, as published in RSS)   */
/* ------------------------------------------------------------------ */

const IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|avif)(?:$|[?#])/i;
const REJECT_IMAGE_EXT_RE = /\.(?:svg|ico|gif|bmp|tiff?)(?:$|[?#])/i;
const BAD_IMAGE_URL_RE =
	/(?:^|[/_.-])(?:favicon|sprite|sprites|placeholder|blank|spacer|pixel|tracking|1x1|transparent|avatar|default[-_]?(?:image|img|thumb)|site[-_]?(?:icon)|apple-touch|badge|emoji|smiley)(?:[/_.-]|$)/i;

function parseTagAttrs(tagText) {
	const attrs = {};
	const re = /([a-zA-Z_:][a-zA-Z0-9_:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
	let m;
	while ((m = re.exec(tagText))) {
		const name = m[1].toLowerCase();
		if (attrs[name] === undefined) attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '').trim();
	}
	return attrs;
}

function normalizeImageUrl(raw) {
	if (!raw) return '';
	let s = decodeEntities(String(raw).trim());
	if (!s) return '';
	if (s.startsWith('//')) s = `https:${s}`;
	if (!/^https?:\/\//i.test(s)) return '';
	let u;
	try {
		u = new URL(s);
	} catch {
		return '';
	}
	if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
	const host = u.hostname.toLowerCase();
	if (!host.includes('.') || host === 'localhost' || /^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(host)) return '';
	if (u.username || u.password) return '';
	u.hash = '';
	// Feeds often publish only the smallest thumbnail; request the same
	// publisher image at a card-sized variant from the same CDN.
	if (host === 'ichef.bbci.co.uk') {
		u.pathname = u.pathname.replace(/^\/ace\/standard\/\d+\//, '/ace/standard/976/');
	} else if (/^scx\d+\.b-cdn\.net$/.test(host) && u.pathname.includes('/csz/news/tmb/')) {
		u.pathname = u.pathname.replace('/csz/news/tmb/', '/csz/news/800/');
	}
	const url = u.toString();
	if (url.length > 1600) return '';
	if (REJECT_IMAGE_EXT_RE.test(u.pathname)) return '';
	if (/\.(?:js|css|html?|json|xml)(?:$|[?#])/i.test(u.pathname)) return '';
	if (BAD_IMAGE_URL_RE.test(u.pathname)) return '';
	return url;
}

/**
 * Pull the best lead image URL from a feed item: media:content,
 * media:thumbnail, image enclosures, or an inline <img> inside the RSS
 * description / content:encoded. Returns '' when the item has none.
 */
function extractImageUrl(block) {
	const candidates = [];
	const add = (rawUrl, score, width = 0, height = 0) => {
		if (width && width < 200) return;
		const url = normalizeImageUrl(rawUrl);
		if (!url) return;
		let s = score;
		if (width) {
			if (width >= 1000) s += 20;
			else if (width >= 600) s += 12;
			else if (width >= 320) s += 4;
		}
		if (height && height < 90) s -= 40;
		if (IMAGE_EXT_RE.test(url)) s += 4;
		candidates.push({ url, score: s });
	};

	for (const m of block.matchAll(/<(media:content|media:thumbnail)\b([^>]*?)\/?>/gi)) {
		const tag = m[1].toLowerCase();
		const attrs = parseTagAttrs(m[2] ?? '');
		const url = attrs.url || attrs.href || '';
		if (!url) continue;
		const medium = (attrs.medium || '').toLowerCase();
		const type = (attrs.type || '').toLowerCase();
		if (type && !type.startsWith('image/')) continue;
		if (medium && medium !== 'image') continue;
		const isImage =
			tag === 'media:thumbnail' ||
			medium === 'image' ||
			type.startsWith('image/') ||
			(!medium && IMAGE_EXT_RE.test(url));
		if (!isImage) continue;
		const width = Number(attrs.width) || 0;
		const height = Number(attrs.height) || 0;
		add(url, tag === 'media:content' ? 60 : 45, width, height);
	}

	for (const m of block.matchAll(/<enclosure\b([^>]*?)\/?>/gi)) {
		const attrs = parseTagAttrs(m[1] ?? '');
		if (!attrs.url) continue;
		const type = (attrs.type || '').toLowerCase();
		if (type && !type.startsWith('image/')) continue;
		if (!type && !IMAGE_EXT_RE.test(attrs.url)) continue;
		add(attrs.url, 50);
	}

	const rawSources = [tagRaw(block, 'content:encoded'), tagRaw(block, 'description')];
	for (const raw of rawSources) {
		if (!raw || (!/<img/i.test(raw) && !/&lt;img/i.test(raw))) continue;
		const decoded = decodeEntities(raw);
		for (const text of decoded === raw ? [raw] : [raw, decoded]) {
			let count = 0;
			for (const m of text.matchAll(/<img\b([^>]*?)\/?>/gi)) {
				const attrs = parseTagAttrs(m[1] ?? '');
				const src = attrs.src || attrs['data-src'] || attrs['data-lazy-src'] || '';
				if (!src) continue;
				add(src, 40 - count * 4, Number(attrs.width) || 0, Number(attrs.height) || 0);
				if (attrs.srcset) {
					for (const part of attrs.srcset.split(',')) {
						const bits = part.trim().split(/\s+/);
						const w = Number((bits[1] || '').replace(/w$/i, '')) || 0;
						if (bits[0] && w >= 600 && w <= 1400) add(bits[0], 44 - count * 3, w);
					}
				}
				count++;
				if (count >= 4) break;
			}
		}
	}

	if (candidates.length === 0) return '';
	candidates.sort((a, b) => b.score - a.score || a.url.length - b.url.length);
	return candidates[0].url;
}

function parseFeed(xml) {
	const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
	const items = [];
	for (const block of blocks) {
		const title = cleanText(tagRaw(block, 'title'));
		let link = cleanText(tagRaw(block, 'link'));
		if (!/^https?:\/\//i.test(link)) {
			const guid = block.match(/<guid[^>]*isPermaLink=["']?true["']?[^>]*>([\s\S]*?)<\/guid>/i);
			if (guid) link = cleanText(guid[1]);
		}
		const rawDate = cleanText(tagRaw(block, 'pubDate', 'dc:date', 'published', 'updated'));
		const published = new Date(rawDate);
		if (!title || !link || Number.isNaN(published.getTime())) continue;
		const description = cleanText(tagRaw(block, 'description'));
		let excerpt = description;
		if (excerpt.length < 40) excerpt = cleanText(tagRaw(block, 'content:encoded')) || excerpt;
		const image = extractImageUrl(block);
		items.push({ title, link, excerpt, image, publishedAt: published.toISOString() });
	}
	// Newest first inside each feed.
	items.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
	return items;
}

/* ------------------------------------------------------------------ */
/* Dates & tokens                                                      */
/* ------------------------------------------------------------------ */

function istDate(ms) {
	return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}
function istTime(ms) {
	return new Date(ms + IST_OFFSET_MS).toISOString().slice(11, 16);
}
function addDays(date, delta) {
	const d = new Date(`${date}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + delta);
	return d.toISOString().slice(0, 10);
}
function labelForDate(date) {
	return new Intl.DateTimeFormat('en-GB', {
		timeZone: 'UTC',
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
	}).format(new Date(`${date}T00:00:00Z`));
}

const STOPWORDS = new Set([
	'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'at', 'by', 'from', 'as', 'is', 'are',
	'was', 'were', 'be', 'been', 'being', 'that', 'this', 'these', 'those', 'it', 'its', 'his', 'her', 'their',
	'they', 'them', 'he', 'she', 'we', 'you', 'our', 'your', 'but', 'not', 'no', 'new', 'after', 'before', 'over',
	'under', 'into', 'out', 'up', 'down', 'off', 'about', 'more', 'most', 'will', 'would', 'can', 'could', 'says',
	'said', 'say', 'amid', 'than', 'then', 'also', 'has', 'have', 'had', 'who', 'what', 'when', 'where', 'why',
	'how', 'all', 'any', 'one', 'two', 'first', 'last', 'year', 'years', 'today', 'live', 'updates', 'update',
	'here', 'there', 'while', 'just', 'still', 'even', 'now', 'may', 'might', 'should', 'must', 'does', 'did',
]);

function titleTokens(title) {
	const words = title
		.toLowerCase()
		.replace(/[\u2019']s\b/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.split(' ')
		.filter((w) => w.length >= 2 && !STOPWORDS.has(w) && !/^\d{1,2}$/.test(w));
	return [...new Set(words)].slice(0, 40);
}

function similarTokens(a, b) {
	if (!a.length || !b.length) return false;
	const setB = new Set(b);
	let inter = 0;
	for (const t of a) if (setB.has(t)) inter++;
	const union = new Set([...a, ...b]).size;
	const jaccard = inter / union;
	if (jaccard >= 0.6) return true;
	const min = Math.min(new Set(a).size, setB.size);
	return min >= 4 && inter / min >= 0.8;
}

function idFor(key) {
	return crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
}

/* ------------------------------------------------------------------ */
/* Persistent stores                                                   */
/* ------------------------------------------------------------------ */

function readJson(file, fallback) {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch {
		return fallback;
	}
}

/** Write only when the content differs, so unchanged stores keep their mtime. */
function writeTextIfChanged(file, text) {
	try {
		if (fs.readFileSync(file, 'utf8') === text) return false;
	} catch {
		// new file
	}
	fs.writeFileSync(file, text);
	return true;
}

/**
 * In-memory index of every story accepted so far.
 *  - byUrl:   canonical URL key -> entry (repeats by URL, forever)
 *  - entries: sorted list used for recent-title similarity checks
 */
function createSeenIndex(entries) {
	const byUrl = new Map();
	const list = [];
	const add = (entry) => {
		if (!entry?.url || byUrl.has(entry.url)) return;
		byUrl.set(entry.url, entry);
		list.push(entry);
	};
	for (const entry of entries) add(entry);
	return {
		byUrl,
		list,
		add(entry) {
			if (!entry?.url || byUrl.has(entry.url)) return;
			byUrl.set(entry.url, entry);
			list.push(entry);
		},
		find(candidate) {
			const urlMatch = byUrl.get(candidate.urlKey);
			if (urlMatch) return urlMatch;
			const from = addDays(candidate.date, -45);
			const to = addDays(candidate.date, 1);
			for (const entry of list) {
				if (entry.date < from || entry.date > to) continue;
				if (similarTokens(candidate.tokens, entry.tokens)) return entry;
			}
			return null;
		},
	};
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
	const now = new Date();
	const nowIso = now.toISOString();
	const today = istDate(now.getTime());
	const yesterday = addDays(today, -1);
	const earliestCandidateDate = yesterday;

	const archive = readJson(ARCHIVE_FILE, { version: 1, days: {} });
	if (!archive.days || typeof archive.days !== 'object') archive.days = {};
	const seenStore = readJson(SEEN_FILE, { version: 1, entries: [] });
	const seenEntries = Array.isArray(seenStore.entries) ? seenStore.entries : [];

	// Snapshot of what the site already published, for the NEW_ITEMS count.
	const beforeItems = new Set();
	for (const day of Object.values(archive.days)) {
		for (const item of day.items ?? []) beforeItems.add(item.url);
	}

	// Reconcile the seen index with the archive (covers older/missing entries).
	const seen = createSeenIndex(seenEntries);
	for (const day of Object.values(archive.days)) {
		for (const item of day.items ?? []) {
			seen.add({ date: day.date, url: itemUrlKey(item.url), tokens: titleTokens(item.title), source: item.source });
		}
	}

	// 1. Fetch every feed in parallel (conditional GET when a cache exists).
	const feedCache = readJson(CACHE_FILE, { version: 1, feeds: {} });
	if (!feedCache.feeds || typeof feedCache.feeds !== 'object') feedCache.feeds = {};
	const results = await Promise.all(
		SOURCES.map(async (source) => ({ source, ...(await fetchFeed(source, feedCache.feeds[source.id])) }))
	);

	// Persist validators + XML for feeds that support conditional requests, so
	// the next run gets a 304 for any feed that has not changed.
	const nextCacheFeeds = {};
	let cachedFeeds = 0;
	for (const result of results) {
		const id = result.source.id;
		if (result.notModified) {
			cachedFeeds++;
			nextCacheFeeds[id] = {
				etag: result.etag,
				lastModified: result.lastModified,
				xml: result.xml,
				checkedAt: nowIso,
			};
		} else if (result.ok && (result.etag || result.lastModified)) {
			nextCacheFeeds[id] = {
				etag: result.etag,
				lastModified: result.lastModified,
				xml: result.xml,
				checkedAt: nowIso,
			};
		} else if (!result.ok && feedCache.feeds[id]) {
			// Keep the previous validators/body across a transient network error.
			nextCacheFeeds[id] = feedCache.feeds[id];
		}
	}
	writeTextIfChanged(CACHE_FILE, `${JSON.stringify({ version: 1, feeds: nextCacheFeeds }, null, 2)}\n`);

	const failedSources = [];
	let activeSources = 0;
	const rawBySource = [];
	for (const result of results) {
		if (!result.ok) {
			failedSources.push({ id: result.source.id, error: result.error });
			continue;
		}
		const items = parseFeed(result.xml);
		if (items.length === 0) {
			failedSources.push({ id: result.source.id, error: 'no items parsed' });
			continue;
		}
		activeSources++;
		rawBySource.push({ source: result.source, items });
	}

	// 2. Turn feed items into filtered candidates, in source priority order.
	const candidates = [];
	const stats = { fetched: 0, outOfRange: 0, invalid: 0, war: 0, filler: 0, seen: 0, images: 0, imagesBackfilled: 0 };
	for (const { source, items } of rawBySource) {
		for (const raw of items) {
			stats.fetched++;
			if (raw.image) stats.images++;
			const inspected = inspectUrl(raw.link);
			const title = truncate(raw.title, 240);
			if (!inspected || title.length < 18) {
				stats.invalid++;
				continue;
			}
			const ms = new Date(raw.publishedAt).getTime();
			const date = istDate(ms);
			if (date < earliestCandidateDate || date > today) {
				stats.outOfRange++;
				continue;
			}
			const excerpt = truncate(raw.excerpt, 200);
			const category = refineCategory(source.id, source.category, title);

			if (isWarRelated(`${title} ${excerpt}`)) {
				stats.war++;
				continue;
			}
			if (NON_NEWS.test(title) || (excerpt && NON_NEWS.test(excerpt.slice(0, 80)))) {
				stats.filler++;
				continue;
			}
			if (category === 'sports' && SPORTS_JUNK.test(title)) {
				stats.filler++;
				continue;
			}
			if (source.id === 'et-top' && !excerpt) {
				// ET's top-stories feed is title-only; keep short but skip generic listicles.
				if (/\b(?:photos?|videos?|images?|in pics|explained:?)\b/i.test(title)) continue;
			}

			candidates.push({
				title,
				url: inspected.url,
				urlKey: inspected.key,
				excerpt,
				image: raw.image || '',
				publishedAt: new Date(ms).toISOString(),
				date,
				time: istTime(ms),
				category,
				source: source.source,
				sourceName: SOURCE_NAMES[source.source] ?? source.source,
				tokens: titleTokens(title),
			});
		}
	}

	// 3. Accept only stories never seen before on any date.
	const freshByDate = new Map();
	for (const candidate of candidates) {
		const match = seen.find(candidate);
		if (match) {
			stats.seen++;
			continue;
		}
		// Same URL twice inside one fetch (e.g. repeated feed entries).
		const alreadyFresh = seen.byUrl.get(candidate.urlKey);
		if (alreadyFresh) {
			stats.seen++;
			continue;
		}
		seen.add({ date: candidate.date, url: candidate.urlKey, tokens: candidate.tokens, source: candidate.source });
		const item = {
			id: idFor(candidate.urlKey),
			title: candidate.title,
			url: candidate.url,
			source: candidate.source,
			sourceName: candidate.sourceName,
			category: candidate.category,
			categoryName: CATEGORY_NAMES[candidate.category] ?? candidate.category,
			publishedAt: candidate.publishedAt,
			date: candidate.date,
			time: candidate.time,
			excerpt: candidate.excerpt,
		};
		if (candidate.image) item.image = candidate.image;
		const list = freshByDate.get(candidate.date) ?? [];
		list.push(item);
		freshByDate.set(candidate.date, list);
	}

	// 4. Merge into the archive.
	const touchedDates = [...new Set([...freshByDate.keys()])].sort();
	for (const date of touchedDates) {
		const fresh = freshByDate.get(date) ?? [];
		if (fresh.length === 0) continue;
		const existing = archive.days[date]?.items ?? [];
		const existingUrls = new Set(existing.map((i) => itemUrlKey(i.url)));
		const additions = fresh.filter((i) => !existingUrls.has(itemUrlKey(i.url)));
		if (additions.length === 0) continue;

		let nextItems;
		if (date === today) {
			// Today is a live page: combine old + fresh, keep the newest stories
			// per section while mixing sources (no single feed fills a section).
			const combined = [...existing, ...additions].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
			const perCategory = new Map();
			const perSource = new Map();
			const selected = [];
			for (const item of combined) {
				const categoryCount = perCategory.get(item.category) ?? 0;
				const sourceKey = `${item.category}|${item.source}`;
				const sourceCount = perSource.get(sourceKey) ?? 0;
				if (categoryCount >= MAX_PER_CATEGORY || sourceCount >= MAX_PER_SOURCE_PER_CATEGORY) continue;
				perCategory.set(item.category, categoryCount + 1);
				perSource.set(sourceKey, sourceCount + 1);
				selected.push(item);
			}
			nextItems = selected;
		} else {
			// Past days are frozen; late-arriving stories only fill remaining room.
			const perCategory = new Map();
			const perSource = new Map();
			for (const item of existing) {
				perCategory.set(item.category, (perCategory.get(item.category) ?? 0) + 1);
				const sourceKey = `${item.category}|${item.source}`;
				perSource.set(sourceKey, (perSource.get(sourceKey) ?? 0) + 1);
			}
			nextItems = [...existing];
			for (const item of additions.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))) {
				const categoryCount = perCategory.get(item.category) ?? 0;
				const sourceKey = `${item.category}|${item.source}`;
				const sourceCount = perSource.get(sourceKey) ?? 0;
				if (categoryCount >= MAX_PER_CATEGORY || sourceCount >= MAX_PER_SOURCE_PER_CATEGORY) continue;
				perCategory.set(item.category, categoryCount + 1);
				perSource.set(sourceKey, sourceCount + 1);
				nextItems.push(item);
			}
		}
		nextItems.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

		archive.days[date] = {
			date,
			label: labelForDate(date),
			updatedAt: nowIso,
			items: nextItems,
		};
	}

	// 4b. Backfill publisher images on older stories still present in the feeds.
	const imageByUrl = new Map();
	for (const { items } of rawBySource) {
		for (const raw of items) {
			if (!raw.image) continue;
			const inspected = inspectUrl(raw.link);
			if (inspected) imageByUrl.set(inspected.key, raw.image);
		}
	}
	let imagesAttached = 0;
	for (const date of Object.keys(archive.days)) {
		const items = archive.days[date]?.items;
		if (!Array.isArray(items)) continue;
		for (const item of items) {
			const freshImage = imageByUrl.get(itemUrlKey(item.url));
			const resolved = freshImage || normalizeImageUrl(item.image || '');
			if (resolved && resolved !== item.image) {
				item.image = resolved;
				imagesAttached++;
			}
		}
	}

	// 5. Prune old archive days and seen entries.
	const archiveCutoff = addDays(today, -(KEEP_ARCHIVE_DAYS - 1));
	for (const date of Object.keys(archive.days)) {
		if (date < archiveCutoff || !Array.isArray(archive.days[date]?.items) || archive.days[date].items.length === 0) {
			delete archive.days[date];
		}
	}
	const seenCutoff = addDays(today, -KEEP_SEEN_DAYS);
	const trimmedSeen = [];
	const seenUrls = new Set();
	for (const entry of seen.list) {
		if (!entry?.url || entry.date < seenCutoff || seenUrls.has(entry.url)) continue;
		seenUrls.add(entry.url);
		trimmedSeen.push({ date: entry.date, url: entry.url, tokens: entry.tokens ?? [], source: entry.source ?? '' });
	}

	// 6. Write stores. `updatedAt` is the newest story-day timestamp, so a run
	// that added nothing leaves the archive byte-identical (the orchestrator
	// uses that to skip needless rebuilds/deploys).
	const days = Object.values(archive.days).sort((a, b) => b.date.localeCompare(a.date));
	const updatedAt = days.reduce((max, d) => (d.updatedAt > max ? d.updatedAt : max), '') || nowIso;
	const afterItems = new Set();
	const addedByCategory = {};
	for (const day of days) {
		for (const item of day.items) {
			afterItems.add(item.url);
			if (!beforeItems.has(item.url)) addedByCategory[item.category] = (addedByCategory[item.category] ?? 0) + 1;
		}
	}
	// Newly published stories on the site this run.
	const addedItems = [...afterItems].filter((u) => !beforeItems.has(u)).length;

	archive.updatedAt = updatedAt;
	writeTextIfChanged(ARCHIVE_FILE, `${JSON.stringify({ version: 1, updatedAt, days: archive.days }, null, '\t')}\n`);
	writeTextIfChanged(SEEN_FILE, `${JSON.stringify({ version: 1, updatedAt, entries: trimmedSeen })}\n`);

	stats.imagesBackfilled = imagesAttached;
	const todayDay = archive.days[today];
	const status = {
		ranAt: nowIso,
		today,
		newItems: addedItems,
		addedByCategory,
		activeSources,
		cachedFeeds,
		failedSources,
		days: days.length,
		todayStories: todayDay?.items.length ?? 0,
		stats,
	};
	fs.writeFileSync(STATUS_FILE, `${JSON.stringify(status, null, 2)}\n`);

	console.log(`[news] ${nowIso} (IST date ${today})`);
	console.log(`[news] feeds ok: ${activeSources}/${SOURCES.length} (${cachedFeeds} not modified)${failedSources.length ? ` | failed: ${failedSources.map((f) => `${f.id} (${f.error})`).join(', ')}` : ''}`);
	console.log(`[news] candidates ${stats.fetched} fetched → ${stats.outOfRange} outside window, ${stats.war} war/conflict, ${stats.filler} filler, ${stats.seen} already seen`);
	console.log(`[news] archive: ${days.length} day(s), today ${todayDay?.items.length ?? 0} stories; new stories added: ${addedItems}`);
	console.log(`NEW_ITEMS=${addedItems}`);
}

function itemUrlKey(url) {
	try {
		const u = new URL(url);
		u.hash = '';
		return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '') || '/'}${u.search}`.toLowerCase();
	} catch {
		return String(url).toLowerCase();
	}
}

await main();
