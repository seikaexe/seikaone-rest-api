#!/usr/bin/env node
/**
 * omdown.ts — All-in-one scraper for https://www.omdown.site
 *
 * Site stack: Next.js (App Router) + Cloudflare + React Server Components.
 * Two scraped surfaces:
 *   1. HTML pages  -> SEO, JSON-LD, platforms, FAQ, steps, features, platform pages.
 *   2. Server Actions (POST with `Next-Action` header) ->
 *        - resolveMediaAction : resolve a media URL into formats + download links
 *        - getStatsAction     : live download counter
 *
 * No third-party dependencies. Node >= 22.6 (type stripping) or run with tsx/bun.
 *
 * Usage:
 *   node omdown.ts home                       # scrape homepage (id)
 *   node omdown.ts home --locale en --json    # other locale, raw JSON
 *   node omdown.ts resolve <url>              # resolve media formats + download URLs
 *   node omdown.ts stats                      # total downloads counter
 *   node omdown.ts sitemap                    # all site URLs
 *   node omdown.ts crawl --out ./out          # crawl every sitemap page -> JSON
 *   node omdown.ts download <url> --out file  # resolve + download best video
 *   node omdown.ts test [--live]              # self-test (unit + optional network)
 *
 * Library:
 *   import { OmdownScraper } from "./omdown.ts";
 *   const om = new OmdownScraper();
 *   const home = await om.home();
 *   const media = await om.resolve("https://youtu.be/...");
 */

import { createWriteStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Meta {
  title: string;
  description: string;
  canonical: string;
  lang: string;
  robots: string;
  keywords: string[];
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
  alternates: { hreflang: string; href: string }[];
}

export interface PlatformRef {
  name: string;
  sub?: string;
  href?: string;
  logo?: string;
  domain?: string;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface Step {
  index: number;
  title: string;
  description: string;
}

export interface Feature {
  title: string;
  description: string;
}

export interface JsonLd {
  type: string | string[];
  raw: unknown;
}

export interface HomePage {
  url: string;
  scrapedAt: string;
  meta: Meta;
  jsonLd: JsonLd[];
  schema: {
    application?: unknown;
    website?: unknown;
    faq?: FaqItem[];
  };
  platforms: PlatformRef[];
  faq: FaqItem[];
  steps: Step[];
  features: Feature[];
  stats?: Stats;
}

export interface MediaFormat {
  id: string;
  label: string;
  description?: string;
  kind: string;
  quality?: string;
  ext?: string;
  hasWatermark?: boolean;
  fileSize?: number | string;
  downloadUrl: string;
  slideIndex?: number;
}

export interface MediaResult {
  platform: string;
  title: string;
  durationLabel?: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  previewKind?: string;
  embedUrl?: string;
  author?: string;
  authorAvatar?: string;
  rawUrl: string;
  isCarousel?: boolean;
  slides?: unknown[] | string;
  extractor?: string;
  formats: MediaFormat[];
  [key: string]: unknown;
}

export interface Stats {
  success: boolean;
  totalDownloads: number;
}

export interface PlatformPage {
  url: string;
  slug: string;
  locale: string;
  scrapedAt: string;
  meta: Meta;
  heading: string;
  jsonLd: JsonLd[];
  faq: FaqItem[];
}

export interface CrawlReport {
  startedAt: string;
  finishedAt: string;
  pages: number;
  failed: { url: string; error: string }[];
  data: PlatformPage[];
}

// Server Actions discovered in /_next/static/chunks/3izyn_rkpa5-e.js
export const ACTIONS = {
  resolve: "70516a7ceba440173e417c61be9db79a38ee7b121d",
  stats: "001a264514ae27bf5419eaa279c533d67674bc0cf8",
  recordDownload: "006b64caaa86213a5790e53b1835af8ea359e51cfb",
} as const;

export const BASE_URL = "https://www.omdown.site";

/** Domains the site itself recognizes for auto platform detection. */
export const PLATFORM_DOMAINS: { name: string; domain: string }[] = [
  { name: "TikTok", domain: "www.tiktok.com" },
  { name: "PineDrama", domain: "shortdrama.tiktok.com" },
  { name: "YouTube", domain: "www.youtube.com" },
  { name: "YouTube", domain: "youtu.be" },
  { name: "Instagram", domain: "www.instagram.com" },
  { name: "X", domain: "x.com" },
  { name: "X", domain: "twitter.com" },
  { name: "Facebook", domain: "www.facebook.com" },
  { name: "Spotify", domain: "open.spotify.com" },
  { name: "SoundCloud", domain: "soundcloud.com" },
  { name: "Pinterest", domain: "www.pinterest.com" },
  { name: "Pinterest", domain: "pin.it" },
  { name: "Reddit", domain: "www.reddit.com" },
  { name: "CapCut", domain: "www.capcut.com" },
  { name: "Threads", domain: "www.threads.net" },
  { name: "Snapchat", domain: "www.snapchat.com" },
  { name: "Twitch", domain: "www.twitch.tv" },
  { name: "DeviantArt", domain: "www.deviantart.com" },
  { name: "Pixiv", domain: "www.pixiv.net" },
  { name: "MangaDex", domain: "mangadex.org" },
];

// ---------------------------------------------------------------------------
// HTML helpers
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘",
  ldquo: "“", rdquo: "”", copy: "©", reg: "®", trade: "™",
  times: "×", divide: "÷", middot: "·", bull: "•", deg: "°",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#[xX]?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, body: string) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const code = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? m;
  });
}

export function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function parseAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>`]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

function allTags(html: string, tagName: string): string[] {
  const re = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  return html.match(re) ?? [];
}

export function extractMeta(html: string): Meta {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  const metas = allTags(html, "meta").map(parseAttrs);
  const links = allTags(html, "link").map(parseAttrs);
  const openGraph: Record<string, string> = {};
  const twitter: Record<string, string> = {};
  let description = "";
  let robots = "";
  let keywords = "";

  for (const m of metas) {
    const key = (m.property ?? m.name ?? "").toLowerCase();
    const content = m.content ?? "";
    if (!key) continue;
    if (key === "description") description = content;
    else if (key === "robots" || key === "googlebot") robots = robots || content;
    else if (key === "keywords") keywords = content;
    else if (key.startsWith("og:")) openGraph[key.slice(3)] = content;
    else if (key.startsWith("twitter:")) twitter[key.slice(8)] = content;
  }

  const htmlTag = /<html\b[^>]*>/i.exec(html)?.[0] ?? "";
  const lang = parseAttrs(htmlTag).lang ?? "";

  const alternates = links
    .filter((l) => l.rel === "alternate" && l.hreflang)
    .map((l) => ({ hreflang: l.hreflang, href: l.href }));

  return {
    title: stripTags(title),
    description,
    canonical: links.find((l) => l.rel === "canonical")?.href ?? "",
    lang,
    robots,
    keywords: keywords ? keywords.split(",").map((k) => k.trim()).filter(Boolean) : [],
    openGraph,
    twitter,
    alternates,
  };
}

export function parseJsonLd(html: string): JsonLd[] {
  const out: JsonLd[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    try {
      const raw = JSON.parse(decodeEntities(m[1].trim())) as Record<string, unknown>;
      const type = raw["@type"] as string | string[] | undefined;
      if (type) out.push({ type, raw });
    } catch {
      // Malformed JSON-LD is skipped on purpose; page HTML stays usable.
    }
  }
  return out;
}

function jsonLdByType(jsonLd: JsonLd[], type: string): unknown {
  return jsonLd.find((j) => (Array.isArray(j.type) ? j.type.includes(type) : j.type === type))?.raw;
}

export function parseFaq(html: string): FaqItem[] {
  const questions = new Map<string, string>();
  const qre = /<button[^>]*\bid=["']q(\d+)["'][^>]*>([\s\S]*?)<\/button>/gi;
  let m: RegExpExecArray | null;
  while ((m = qre.exec(html))) questions.set(m[1], stripTags(m[2]));

  const answers = new Map<string, string>();
  const are = /<p[^>]*\bid=["']a(\d+)["'][^>]*>([\s\S]*?)<\/p>/gi;
  while ((m = are.exec(html))) answers.set(m[1], stripTags(m[2]));

  const out: FaqItem[] = [];
  for (const [id, question] of questions) {
    out.push({ id, question, answer: answers.get(id) ?? "" });
  }
  return out;
}

export function parseSteps(html: string): Step[] {
  const out: Step[] = [];
  const re = /<li class="stp[^"]*">([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(html))) {
    const block = m[1];
    const title = stripTags(/<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(block)?.[1] ?? "");
    const description = stripTags(/<p[^>]*>([\s\S]*?)<\/p>/i.exec(block)?.[1] ?? "");
    if (title) out.push({ index: ++i, title, description });
  }
  return out;
}

export function parseFeatures(html: string): Feature[] {
  const out: Feature[] = [];
  const re = /<li class="rz">([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const block = m[1];
    const title = stripTags(/<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(block)?.[1] ?? "");
    const description = stripTags(/<p[^>]*>([\s\S]*?)<\/p>/i.exec(block)?.[1] ?? "");
    if (title) out.push({ title, description });
  }
  return out;
}

export function parsePlatforms(html: string): PlatformRef[] {
  const byName = new Map<string, PlatformRef>();
  // The nav calls it "Twitter / X", the logo marquee calls it "X".
  const alias = (name: string) => (name === "X" ? "Twitter / X" : name);

  // 1. Nav dropdown: name + subtitle + landing page.
  const navRe =
    /<a class="nav-dropdown-item"[^>]*href="([^"]+)"[^>]*>\s*<span class="item-name">([\s\S]*?)<\/span>\s*<span class="item-sub">([\s\S]*?)<\/span>/gi;
  let m: RegExpExecArray | null;
  while ((m = navRe.exec(html))) {
    const name = alias(stripTags(m[2]));
    byName.set(name, { name, href: m[1], sub: stripTags(m[3]) });
  }

  // 2. Logo marquee: fills the long tail (26 platforms) + logo asset.
  const logoRe =
    /<li class="mq-logo-item"[^>]*title="([^"]*)"[^>]*>\s*<img src="([^"]+)"[^>]*alt="([^"]*)"/gi;
  while ((m = logoRe.exec(html))) {
    const name = alias(decodeEntities(m[1] || m[3]));
    if (!name) continue;
    const prev = byName.get(name) ?? { name };
    prev.logo = new URL(decodeEntities(m[2]), BASE_URL).href;
    byName.set(name, prev);
  }

  // 3. Domains from the site's own detector table.
  for (const { name, domain } of PLATFORM_DOMAINS) {
    const prev = byName.get(alias(name));
    if (prev && !prev.domain) prev.domain = domain;
  }

  return [...byName.values()];
}

// ---------------------------------------------------------------------------
// Next.js Server Action / RSC Flight decoder
// ---------------------------------------------------------------------------

/** Scan one balanced JSON value starting at `start` and return the index after it. */
export function balancedEnd(text: string, start: number): number {
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
  }
  return text.length;
}

/** Split an RSC flight stream into row id -> raw payload. Rows may be concatenated without newlines. */
export function splitFlight(text: string): Map<string, string> {
  const rows = new Map<string, string>();
  let i = 0;
  const n = text.length;
  while (i < n) {
    while (i < n && (text[i] === "\n" || text[i] === "\r")) i++;
    if (i >= n) break;
    const colon = text.indexOf(":", i);
    if (colon < 0) break;
    const id = text.slice(i, colon);
    if (!id || /\s/.test(id)) {
      const nl = text.indexOf("\n", i);
      i = nl < 0 ? n : nl + 1;
      continue;
    }
    i = colon + 1;
    const c = text[i];
    let payload: string;
    if (c === "T") {
      const comma = text.indexOf(",", i);
      const len = parseInt(text.slice(i + 1, comma), 16);
      if (comma < 0 || !Number.isFinite(len)) {
        const nl = text.indexOf("\n", i);
        i = nl < 0 ? n : nl + 1;
        continue;
      }
      payload = text.slice(comma + 1, comma + 1 + len);
      i = comma + 1 + len;
    } else if (c === "{" || c === "[") {
      const end = balancedEnd(text, i);
      payload = text.slice(i, end);
      i = end;
    } else if (c === "I" || c === "H") {
      const bracket = text.indexOf("[", i);
      const end = bracket < 0 ? n : balancedEnd(text, bracket);
      payload = "I" + text.slice(bracket, end);
      i = end;
    } else if (c === "E") {
      const brace = text.indexOf("{", i);
      const end = brace < 0 ? n : balancedEnd(text, brace);
      payload = text.slice(i, end);
      i = end;
    } else {
      const nl = text.indexOf("\n", i);
      const end = nl < 0 ? n : nl;
      payload = text.slice(i, end);
      i = end;
    }
    rows.set(id, payload);
  }
  return rows;
}

/**
 * Decode an RSC flight stream into plain JS values.
 * Rows look like `12:Td78,<text>` (text chunk), `1:{"json":...}`, `$N` refs.
 */
export function parseFlight(text: string): unknown[] {
  const rows = splitFlight(text);

  const cache = new Map<string, unknown>();

  const decodeRow = (id: string): unknown => {
    if (cache.has(id)) return cache.get(id);
    const raw = rows.get(id);
    if (raw == null) return undefined;
    let value: unknown;
    if (raw.startsWith("T")) {
      const comma = raw.indexOf(",");
      const len = parseInt(raw.slice(1, comma), 16);
      const start = comma + 1;
      const chunkLength = Number.isFinite(len) && len >= 0 ? len : 0;
      value = raw.slice(start, start + chunkLength);
    } else if (raw.startsWith("$")) {
      value = resolveRef(raw);
    } else {
      try {
        value = JSON.parse(raw);
      } catch {
        value = raw;
      }
    }
    cache.set(id, value);
    return value;
  };

  const resolveRef = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (v === "$undefined") return undefined;
      if (/^\$[0-9a-f]+$/.test(v)) return decodeRow(v.slice(1));
      if (/^\$@[0-9a-f]+$/.test(v)) return undefined;
      return v;
    }
    if (Array.isArray(v)) return v.map(resolveRef);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = resolveRef(val);
      return out;
    }
    return v;
  };

  const results: unknown[] = [];
  for (const [id, raw] of rows) {
    if (raw.startsWith("{") && raw.includes('"success"')) {
      results.push(resolveRef(decodeRow(id)));
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Scraper
// ---------------------------------------------------------------------------

export interface ScraperOptions {
  baseUrl?: string;
  locale?: "id" | "en";
  userAgent?: string;
  timeoutMs?: number;
  delayMs?: number;
}

export class OmdownScraper {
  readonly baseUrl: string;
  readonly locale: string;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly delayMs: number;
  private cookies = new Map<string, string>();
  private warmed = false;

  constructor(opts: ScraperOptions = {}) {
    this.baseUrl = opts.baseUrl ?? BASE_URL;
    this.locale = opts.locale ?? "id";
    this.userAgent =
      opts.userAgent ??
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    this.timeoutMs = opts.timeoutMs ?? 45_000;
    this.delayMs = opts.delayMs ?? 350;
  }

  private cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  private storeCookies(res: Response): void {
    const list: string[] =
      typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === "function"
        ? (res.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : (res.headers.get("set-cookie") ?? "").split(/,(?=[^;]+=)/);
    for (const raw of list) {
      if (!raw) continue;
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  private async rawRequest(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const url = path.startsWith("http") ? path : this.baseUrl + path;
    const headers = new Headers(init.headers);
    headers.set("user-agent", this.userAgent);
    headers.set("accept", headers.get("accept") ?? "text/html,application/xhtml+xml");
    headers.set("accept-language", this.locale === "en" ? "en-US,en;q=0.9" : "id-ID,id;q=0.9,en;q=0.8");
    if (this.cookies.size) headers.set("cookie", this.cookieHeader());

    const res = await fetch(url, {
      ...init,
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    this.storeCookies(res);

    // Cloudflare serves a JS challenge to cookieless clients. Re-warm once.
    if (res.status === 403 && retry) {
      const body = await res.text();
      if (/Just a moment|cf-chl|challenge-platform/i.test(body)) {
        this.warmed = false;
        await this.warmSession();
        return this.rawRequest(path, init, false);
      }
      throw new Error(`HTTP 403 for ${url}`);
    }
    return res;
  }

  /** Establish the Cloudflare cookie session (needed for /_next/* and sitemap). */
  async warmSession(): Promise<void> {
    if (this.warmed) return;
    const res = await this.rawRequest(`/${this.locale}`, {}, false);
    await res.text();
    this.warmed = true;
  }

  private async callAction<T>(actionId: string, args: unknown[]): Promise<T> {
    await this.warmSession();
    const res = await this.rawRequest(`/${this.locale}`, {
      method: "POST",
      headers: {
        "next-action": actionId,
        "content-type": "text/plain;charset=UTF-8",
        accept: "text/x-component",
        origin: this.baseUrl,
        referer: `${this.baseUrl}/${this.locale}`,
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`Action ${actionId} failed: HTTP ${res.status}`);

    const text = await res.text();
    const values = parseFlight(text) as { success?: boolean; error?: string }[];
    const payload = values.find((v) => v && typeof v === "object" && "success" in v);
    if (!payload) throw new Error(`Action ${actionId}: no result in flight stream`);
    if (!payload.success) throw new Error(payload.error || `Action ${actionId} returned failure`);
    return payload as T;
  }

  /** Live download counter. */
  async stats(): Promise<Stats> {
    return this.callAction<Stats>(ACTIONS.stats, []);
  }

  /** Resolve any supported media URL into formats and tokenized download URLs. */
  async resolve(mediaUrl: string, platform?: string): Promise<MediaResult> {
    const platformName = platform ?? detectPlatform(mediaUrl);
    const res = await this.callAction<{ data: MediaResult }>(ACTIONS.resolve, [
      mediaUrl,
      platformName,
      this.locale,
    ]);

    const data = res.data;
    const abs = (u?: string) => (u ? new URL(u, this.baseUrl).href : undefined);

    data.thumbnailUrl = abs(data.thumbnailUrl) as string | undefined;
    data.previewUrl = abs(data.previewUrl) as string | undefined;
    data.authorAvatar = abs(data.authorAvatar) as string | undefined;
    data.formats = (data.formats ?? []).map((f) => ({
      ...f,
      downloadUrl: abs(f.downloadUrl) ?? "",
    }));
    return data;
  }

  /** One page of HTML -> structured data. */
  async page(pathOrUrl: string): Promise<{ html: string; meta: Meta; jsonLd: JsonLd[]; faq: FaqItem[]; heading: string }> {
    await this.warmSession();
    const res = await this.rawRequest(pathOrUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${pathOrUrl}`);
    const html = await res.text();
    return {
      html,
      meta: extractMeta(html),
      jsonLd: parseJsonLd(html),
      faq: parseFaq(html),
      heading: stripTags(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? ""),
    };
  }

  /** Full homepage scrape: SEO, schema, platforms, FAQ, steps, features, stats. */
  async home(locale = this.locale): Promise<HomePage> {
    const res = await this.rawRequest(`/${locale}`);
    if (!res.ok) throw new Error(`HTTP ${res.status} for /${locale}`);
    const html = await res.text();
    const jsonLd = parseJsonLd(html);
    const app = jsonLdByType(jsonLd, "SoftwareApplication") as Record<string, unknown> | undefined;
    const faqSchema = jsonLdByType(jsonLd, "FAQPage") as
      | { mainEntity?: { name: string; acceptedAnswer: { text: string } }[] }
      | undefined;

    let stats: Stats | undefined;
    try {
      stats = await this.stats();
    } catch {
      stats = undefined; // stats are optional; never fail the whole scrape
    }

    return {
      url: `${this.baseUrl}/${locale}`,
      scrapedAt: new Date().toISOString(),
      meta: extractMeta(html),
      jsonLd,
      schema: {
        application: app,
        website: jsonLdByType(jsonLd, "WebSite"),
        faq:
          faqSchema?.mainEntity?.map((q, i) => ({
            id: String(i),
            question: q.name,
            answer: q.acceptedAnswer?.text ?? "",
          })) ?? [],
      },
      platforms: parsePlatforms(html),
      faq: parseFaq(html),
      steps: parseSteps(html),
      features: parseFeatures(html),
      stats,
    };
  }

  /** Sitemap URLs (deduped, absolute). */
  async sitemap(): Promise<string[]> {
    await this.warmSession();
    const res = await this.rawRequest("/sitemap.xml");
    if (!res.ok) throw new Error(`HTTP ${res.status} for /sitemap.xml`);
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
    return [...new Set(locs)];
  }

  /** Scrape a platform landing page (e.g. /id/youtube-downloader). */
  async platformPage(url: string): Promise<PlatformPage> {
    const u = new URL(url, this.baseUrl);
    const seg = u.pathname.split("/").filter(Boolean);
    const locale = seg[0] ?? this.locale;
    const slug = seg[1] ?? "";
    const data = await this.page(u.pathname);
    return {
      url: u.href,
      slug: slug.replace(/-downloader$/, ""),
      locale,
      scrapedAt: new Date().toISOString(),
      meta: data.meta,
      heading: data.heading,
      jsonLd: data.jsonLd,
      faq: data.faq,
    };
  }

  /** Crawl every platform page in the sitemap (id + en, deduped by locale). */
  async crawl(opts: { locale?: string; limit?: number } = {}): Promise<CrawlReport> {
    const startedAt = new Date().toISOString();
    const urls = (await this.sitemap()).filter((u) => {
      try {
        const p = new URL(u).pathname;
        return /^\/[a-z]{2}\/[a-z0-9-]+-downloader$/.test(p) && (!opts.locale || p.startsWith(`/${opts.locale}/`));
      } catch {
        return false;
      }
    });
    const selected = opts.limit ? urls.slice(0, opts.limit) : urls;
    const data: PlatformPage[] = [];
    const failed: { url: string; error: string }[] = [];

    for (const url of selected) {
      try {
        data.push(await this.platformPage(url));
      } catch (err) {
        failed.push({ url, error: err instanceof Error ? err.message : String(err) });
      }
      await sleep(this.delayMs);
    }

    return { startedAt, finishedAt: new Date().toISOString(), pages: data.length, failed, data };
  }

  /**
   * Resolve then stream a file to disk.
   * Defaults to the best video format (highest quality), else first format.
   */
  async download(mediaUrl: string, outPath: string, formatId?: string): Promise<{ path: string; format: MediaFormat; bytes: number }> {
    const media = await this.resolve(mediaUrl);
    const formats = media.formats.filter((f) => f.downloadUrl);
    const chosen =
      (formatId && formats.find((f) => f.id === formatId)) ||
      pickBestVideo(formats) ||
      formats[0];
    if (!chosen) throw new Error("No downloadable format returned");

    const res = await this.rawRequest(withDownloadFlag(chosen.downloadUrl, safeFilename(media.title, media.platform)));
    if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);

    await mkdir(dirname(outPath), { recursive: true });
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(outPath));
    const bytes = (await stat(outPath)).size;
    return { path: outPath, format: chosen, bytes };
  }
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function detectPlatform(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "unknown";
  }
  const hit = PLATFORM_DOMAINS.find((p) => p.domain.replace(/^www\./, "") === host || host.endsWith("." + p.domain.replace(/^www\./, "")));
  return hit?.name ?? "unknown";
}

export function pickBestVideo(formats: MediaFormat[]): MediaFormat | undefined {
  const rank = (f: MediaFormat) => {
    const q = parseInt((f.quality ?? "").replace(/\D+/g, ""), 10);
    return Number.isFinite(q) ? q : 0;
  };
  return formats
    .filter((f) => f.kind === "video")
    .sort((a, b) => rank(b) - rank(a))[0];
}

export function withDownloadFlag(url: string, filename?: string): string {
  try {
    const u = new URL(url);
    if (u.pathname === "/api/media/stream") {
      u.searchParams.set("download", "1");
      if (filename) u.searchParams.set("filename", filename);
    }
    return u.href;
  } catch {
    return url;
  }
}

export function safeFilename(title: string, platform: string, max = 60): string {
  const clean = String(title || "media")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[_\s]+$/, "");
  return `SeikaOne_${platform || "Media"}_${clean}`;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

interface TestResult {
  name: string;
  ok: boolean;
  detail?: string;
}

export async function runTests(live = false): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const check = (name: string, fn: () => boolean | Promise<boolean>, detail?: string) => {
    results.push({ name, ok: false, detail });
    return Promise.resolve()
      .then(fn)
      .then((ok) => {
        results[results.length - 1].ok = ok;
      })
      .catch((err) => {
        results[results.length - 1].ok = false;
        results[results.length - 1].detail = err instanceof Error ? err.message : String(err);
      });
  };

  await check("decodeEntities handles named + numeric", () => {
    return decodeEntities("a &amp; b &#39;c&#x27; &hellip;") === "a & b 'c' …";
  });

  await check("stripTags removes nested markup", () => {
    return stripTags("<div><b>Hi</b> <span>there</span></div>") === "Hi there";
  });

  const fixture = `<!doctype html><html lang="id"><head>
    <title>Demo &amp; Test</title>
    <meta name="description" content="desc here">
    <meta property="og:title" content="OG title">
    <meta name="robots" content="index, follow">
    <meta name="keywords" content="a, b, c">
    <link rel="canonical" href="https://example.com/x">
    <link rel="alternate" hreflang="en" href="https://example.com/en">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":["SoftwareApplication","WebApplication"],"name":"Demo"}</script>
  </head><body>
    <h1><span>Demo</span><span>Page</span></h1>
    <a class="nav-dropdown-item" href="/id/tiktok-downloader"><span class="item-name">TikTok</span><span class="item-sub">Video HD</span></a>
    <li class="mq-logo-item" title="YouTube"><img src="/icons/platform/youtube-logo.svg" alt="YouTube" width="140" height="38"></li>
    <button type="button" id="q0">Q one?</button>
    <p id="a0">A one.</p>
    <button type="button" id="q1">Q two?</button>
    <p id="a1">A two.</p>
    <li class="stp "><h3>Paste link</h3><p>Do it.</p></li>
    <li class="rz"><h3>Fast</h3><p>Very fast.</p></li>
  </body></html>`;

  await check("extractMeta reads SEO + OG + alternates", () => {
    const m = extractMeta(fixture);
    return m.title === "Demo & Test" && m.description === "desc here" && m.openGraph.title === "OG title" &&
      m.canonical === "https://example.com/x" && m.alternates[0]?.hreflang === "en" && m.keywords.length === 3;
  });

  await check("parseJsonLd parses app schema", () => {
    const ld = parseJsonLd(fixture);
    return ld.length === 1 && Array.isArray(ld[0].type) && ld[0].type.includes("SoftwareApplication");
  });

  await check("parsePlatforms merges nav + logos", () => {
    const p = parsePlatforms(fixture);
    return p.length === 2 && p.find((x) => x.name === "TikTok")?.sub === "Video HD" &&
      Boolean(p.find((x) => x.name === "YouTube")?.logo?.endsWith("youtube-logo.svg"));
  });

  await check("parseFaq pairs Q/A by id", () => {
    const f = parseFaq(fixture);
    return f.length === 2 && f[0].answer === "A one." && f[1].question === "Q two?";
  });

  await check("parseSteps + parseFeatures", () => {
    return parseSteps(fixture)[0]?.title === "Paste link" && parseFeatures(fixture)[0]?.title === "Fast";
  });

  await check("detectPlatform matches known domains", () => {
    return detectPlatform("https://youtu.be/abc") === "YouTube" &&
      detectPlatform("https://www.tiktok.com/@a/video/1") === "TikTok" &&
      detectPlatform("https://example.org/x") === "unknown";
  });

  await check("pickBestVideo chooses highest quality", () => {
    const best = pickBestVideo([
      { id: "720", label: "720p", kind: "video", quality: "720p", downloadUrl: "u" },
      { id: "2160", label: "4K", kind: "video", quality: "2160p", downloadUrl: "u" },
      { id: "mp3", label: "MP3", kind: "audio", quality: "320", downloadUrl: "u" },
    ]);
    return best?.id === "2160";
  });

  await check("withDownloadFlag adds download=1 to stream URLs", () => {
    const u = new URL(withDownloadFlag("https://x.test/api/media/stream?token=abc"));
    return u.searchParams.get("download") === "1";
  });

  await check("parseFlight decodes text refs and JSON payload", () => {
    const flight = [
      '0:{"success":true,"data":{"title":"T","downloadUrl":"$1","formats":[{"id":"a","downloadUrl":"$2"}]}}',
      "1:T19," + "https://cdn.test/file.mp4",
      "2:T1b," + "/api/media/stream?token=xyz",
    ].join("\n");
    const out = parseFlight(flight) as { success: boolean; data: { downloadUrl: string; formats: { downloadUrl: string }[] } }[];
    return out.length === 1 && out[0].data.downloadUrl === "https://cdn.test/file.mp4" &&
      out[0].data.formats[0].downloadUrl === "/api/media/stream?token=xyz";
  });

  await check("parseFlight passes through $undefined", () => {
    const flight = '0:{"success":true,"slides":"$undefined"}';
    const out = parseFlight(flight) as { success: boolean; slides?: unknown }[];
    return out.length === 1 && out[0].slides === undefined;
  });

  await check("safeFilename strips illegal chars", () => {
    return safeFilename('a/b:c*?"<>|', "TikTok") === "SeikaOne_TikTok_a_b_c";
  });

  if (live) {
    const om = new OmdownScraper({ locale: "id" });
    await check("LIVE: homepage scrapes title/platforms/faq", async () => {
      const home = await om.home();
      const ok = home.meta.title.toLowerCase().includes("omdown") && home.platforms.length >= 15 && home.faq.length >= 5;
      if (!ok) throw new Error(`title=${home.meta.title} platforms=${home.platforms.length} faq=${home.faq.length}`);
      return ok;
    });
    await check("LIVE: stats action returns counter", async () => {
      const s = await om.stats();
      return s.success === true && typeof s.totalDownloads === "number" && s.totalDownloads >= 0;
    });
    await check("LIVE: resolveMediaAction returns formats", async () => {
      const media = await om.resolve("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      const ok = !!media.title && media.formats.length > 0 && media.formats.every((f) => f.downloadUrl.startsWith("http"));
      if (!ok) throw new Error(`title=${media.title} formats=${media.formats.length}`);
      return ok;
    });
    await check("LIVE: sitemap lists downloader pages", async () => {
      const urls = await om.sitemap();
      return urls.some((u) => /\/id\/[a-z0-9-]+-downloader$/.test(u));
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv: string[]): { cmd: string; pos: string[]; flags: Record<string, string | boolean> } {
  const [cmd = "help", ...rest] = argv;
  const pos: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else flags[key] = true;
    } else pos.push(a);
  }
  return { cmd, pos, flags };
}

async function main(): Promise<void> {
  const { cmd, pos, flags } = parseArgs(process.argv.slice(2));
  const locale = (typeof flags.locale === "string" ? flags.locale : "id") as "id" | "en";
  const om = new OmdownScraper({ locale });
  const pretty = (v: unknown) => JSON.stringify(v, null, 2);

  switch (cmd) {
    case "home": {
      const home = await om.home(locale);
      console.log(pretty(home));
      break;
    }
    case "stats": {
      console.log(pretty(await om.stats()));
      break;
    }
    case "sitemap": {
      console.log(pretty(await om.sitemap()));
      break;
    }
    case "page": {
      if (!pos[0]) throw new Error("usage: page <path-or-url>");
      const { html: _html, ...rest } = await om.page(pos[0]);
      console.log(pretty(rest));
      break;
    }
    case "resolve": {
      if (!pos[0]) throw new Error("usage: resolve <media-url>");
      const media = await om.resolve(pos[0], typeof flags.platform === "string" ? flags.platform : undefined);
      console.log(pretty(media));
      break;
    }
    case "crawl": {
      const report = await om.crawl({
        locale: typeof flags.locale === "string" ? flags.locale : undefined,
        limit: typeof flags.limit === "string" ? parseInt(flags.limit, 10) : undefined,
      });
      if (typeof flags.out === "string") {
        await mkdir(flags.out, { recursive: true });
        const file = `${flags.out}/omdown-platforms.json`;
        await writeFile(file, pretty(report));
        console.log(`saved ${report.pages} pages -> ${file} (${report.failed.length} failed)`);
      } else {
        console.log(pretty(report));
      }
      break;
    }
    case "download": {
      if (!pos[0]) throw new Error("usage: download <media-url> --out <file>");
      const out = typeof flags.out === "string" ? flags.out : "omdown-download.bin";
      const res = await om.download(pos[0], out, typeof flags.format === "string" ? flags.format : undefined);
      console.log(pretty({ path: res.path, format: res.format.label, url: res.format.downloadUrl, bytes: res.bytes }));
      break;
    }
    case "test": {
      const results = await runTests(flags.live === true);
      for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `  -> ${r.detail ?? "failed"}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`\n${results.length - failed}/${results.length} passed${flags.live === true ? " (live)" : ""}`);
      if (failed) process.exitCode = 1;
      break;
    }
    default: {
      console.log(`omdown.site scraper — omdown.ts

Commands:
  home [--locale id|en]           scrape homepage (SEO, platforms, FAQ, steps, features, stats)
  resolve <url> [--platform P]    resolve media into formats + download URLs
  download <url> [--out file]     resolve and download best video
  stats                           live total download counter
  sitemap                         list all site URLs
  page <path-or-url>              scrape one page metadata/JSON-LD/FAQ
  crawl [--locale id] [--limit n] [--out dir]
                                  crawl all platform landing pages
  test [--live]                   run self-tests`);
    }
  }
}

const isMain = (() => {
  try {
    return process.argv[1] ? import.meta.url === new URL(`file://${process.argv[1]}`).href : false;
  } catch {
    return false;
  }
})();

if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
