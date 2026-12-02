const axios = require('axios');
const fs = require('fs');
const path = require('path');

const DEFAULT_URL = 'https://sub2unlock.io/NDuQy';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36';

if (process.platform === 'win32') {
  const originalRmSync = fs.rmSync;
  if (originalRmSync) {
    fs.rmSync = function (targetPath) {
      try {
        return originalRmSync.apply(this, arguments);
      } catch (err) {
        if (err && err.code === 'EPERM' && typeof targetPath === 'string' && /lighthouse|TEMP|scoped_dir/.test(targetPath)) return;
        throw err;
      }
    };
  }
  process.on('uncaughtException', (err) => {
    if (err && err.code === 'EPERM' && typeof err.path === 'string' && /lighthouse|TEMP|scoped_dir/.test(err.path)) return;
    throw err;
  });
}

const cacheDir = path.resolve(process.cwd(), '.cache');
const cacheFile = path.join(cacheDir, 'cf_sessions.json');
let sessions = {};
try { sessions = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (_) {}

const hostOf = (u) => { try { return new URL(u).hostname; } catch (_) { return u; } };
function cacheGet(url) {
  const s = sessions[hostOf(url)];
  if (!s) return null;
  if (Date.now() - s.timestamp > 30 * 60 * 1000) { delete sessions[hostOf(url)]; return null; }
  return s;
}
function cacheSet(url, data) {
  sessions[hostOf(url)] = { ...data, html: undefined, timestamp: Date.now() };
  try {
    if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(sessions, null, 2));
  } catch (_) {}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BROWSER_ARGS = [
  '--no-sandbox', '--disable-setuid-sandbox', '--disable-infobars',
  '--window-position=-20000,-20000', '--window-size=1366,768',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
  '--disable-dev-shm-usage', '--mute-audio'
];

function normalizeUrl(raw) {
  const t = String(raw || '').trim();
  if (!t) return DEFAULT_URL;
  if (/^https?:\/\//i.test(t)) return t;
  return `https://sub2unlock.io/${t.replace(/^\/+/, '')}`;
}

function isChallenge(html) {
  return typeof html === 'string' &&
    /Just a moment\.\.\.|__cf_chl_opt|cf-browser-verification|challenge-platform/i.test(html);
}

const NOISE_HOSTS = /(?:^|\.)(?:fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager\.com|google-analytics\.com|googlesyndication\.com|googleadservices\.com|doubleclick\.net|cloudflareinsights\.com|cloudflare\.com|bootstrapmade\.com|getbootstrap\.com|jsdelivr\.net|unpkg\.com|w3\.org|github\.com|popper\.js\.org|plyr\.io|swiperjs\.com|bootstraptoggle\.com|rizkyrohan\.ai\.id|schema\.org)$/i;

function isNoise(u, allowAssets) {
  if (!u || typeof u !== 'string' || !/^https?:\/\//i.test(u)) return true;
  let p;
  try { p = new URL(u); } catch (_) { return true; }
  if (NOISE_HOSTS.test(p.hostname)) return true;
  if (/\.(?:css|js|mjs|woff2?|ttf|eot|map|ico|webmanifest)$/i.test(p.pathname)) return true;
  if (!allowAssets && /\.(?:png|jpe?g|gif|webp|svg|xml)$/i.test(p.pathname)) return true;
  if (/(?:^|\.)sub2unlock\.io$/i.test(p.hostname)) return true;
  return false;
}

const STEP_HOSTS = /(?:^|\.)(?:youtube\.com|youtu\.be|instagram\.com|facebook\.com|twitter\.com|x\.com|tiktok\.com|spotify\.com|open\.spotify\.com|twitch\.tv|discord\.gg|t\.me)$/i;

function cleanUrl(raw, base) {
  if (!raw || typeof raw !== 'string') return null;
  const c = raw.trim().replace(/&amp;/g, '&').replace(/\\u0026/g, '&').replace(/\\\//g, '/');
  if (!c || c.startsWith('#') || /^(?:javascript|mailto|data):/i.test(c)) return null;
  try { return new URL(c, base).toString(); } catch (_) { return null; }
}

function extractUrls(text, base) {
  const out = [];
  if (typeof text !== 'string' || !text) return out;
  const push = (r) => {
    const u = cleanUrl(r, base);
    if (u && !isNoise(u) && !out.includes(u)) out.push(u);
  };
  for (const m of text.matchAll(/<meta[^>]*http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"'\s;>]+)/gi)) push(m[1]);
  for (const m of text.matchAll(/(?:window\.location(?:\.href)?|location\.replace|location\.assign|location\.href)\s*[=(]\s*["']([^"']+)["']/gi)) push(m[1]);
  for (const m of text.matchAll(/(?:href|action|data-url|data-link|data-href|data-redirect|data-unlock|data-target)=["']([^"']+)["']/gi)) push(m[1]);
  for (const m of text.matchAll(/["'](https?:\\?\/\\?\/[^"'\s<>\\]+(?:\\\/[^"'\s<>\\]*)*)["']/gi)) push(m[1]);
  return out;
}

function extractFromJson(text, base) {
  const out = [];
  try {
    const walk = (v) => {
      if (!v) return;
      if (typeof v === 'string') {
        if (/^https?:\/\//i.test(v)) { const u = cleanUrl(v, base); if (u && !isNoise(u)) out.push(u); }
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(JSON.parse(text));
  } catch (_) {}
  return out;
}

async function solveChallenge(page, maxWaitMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const challenged = await page.evaluate(() => {
      const t = document.title || '';
      const b = document.body ? document.body.innerText : '';
      return t.includes('Just a moment') || t.includes('Attention Required') ||
        /Verify(?:ing)? you are human|Checking your browser/i.test(b);
    }).catch(() => false);
    if (!challenged) return true;
    try {
      await page.mouse.move(100 + Math.random() * 400, 100 + Math.random() * 300, { steps: 10 });
      for (const frame of page.frames()) {
        const box = await frame.$('input[type="checkbox"], .cf-turnstile, #turnstile-wrapper');
        const bb = box && (await box.boundingBox());
        if (bb) { await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await sleep(2000); }
      }
    } catch (_) {}
    await sleep(1000);
  }
  return false;
}

async function resolveChain(startUrl, headers) {
  let cur = startUrl;
  let status = 200;
  const hops = [startUrl];
  for (let i = 0; i < 8; i++) {
    let res;
    try {
      res = await axios.get(cur, { headers, timeout: 20000, maxRedirects: 0, responseType: 'stream', validateStatus: () => true });
    } catch (_) { break; }
    if (res.data && typeof res.data.destroy === 'function') res.data.destroy();
    status = res.status || status;
    if (res.status >= 300 && res.status < 400 && res.headers && res.headers.location) {
      const next = cleanUrl(res.headers.location, cur);
      if (next && next !== cur) { headers = { ...headers, Referer: cur }; cur = next; hops.push(cur); continue; }
    }
    break;
  }
  return { finalUrl: cur, status, hops };
}

function findChromeIn(dir, depth) {
  if (depth > 6) return null;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return null; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isFile() && /^(?:chrome|chrome\.exe|chromium|Google Chrome for Testing)$/.test(e.name)) return full;
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      const f = findChromeIn(path.join(dir, e.name), depth + 1);
      if (f) return f;
    }
  }
  return null;
}

function ensureChromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const fixed = [
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  for (const c of fixed) if (fs.existsSync(c)) return (process.env.CHROME_PATH = c);
  const roots = [
    path.join(process.cwd(), 'chrome'),
    path.join(process.cwd(), '.cache', 'puppeteer'),
    path.join(require('os').homedir(), '.cache', 'puppeteer'),
    '/home/container/chrome'
  ];
  for (const r of roots) {
    const f = findChromeIn(r, 0);
    if (f) return (process.env.CHROME_PATH = f);
  }
  return null;
}

async function BypasSub2Unlock(input, options = {}) {
  const targetUrl = normalizeUrl(input);
  const timeout = options.timeout || 40000;
  let browser;

  try {
    try {
      const fast = await axios.get(targetUrl, {
        headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html,application/xhtml+xml', Referer: 'https://sub2unlock.io/' },
        timeout: 20000,
        validateStatus: () => true
      });
      if (fast.status === 200 && typeof fast.data === 'string' && !isChallenge(fast.data)) {
        const found = [];
        for (const m of fast.data.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
          const label = m[2].replace(/<[^>]+>/g, ' ').trim();
          if (/unlock\s*link|get\s*link/i.test(label)) {
            const u = cleanUrl(m[1], targetUrl);
            if (u && !isNoise(u, true)) found.push(u);
          }
        }
        const all0 = [...new Set([...found, ...extractUrls(fast.data, targetUrl)])];
        const start0 = found[0] || all0.find((u) => !STEP_HOSTS.test(hostOf(u)));
        if (start0) {
          const chain0 = await resolveChain(start0, { 'User-Agent': DEFAULT_UA, Referer: targetUrl });
          const data0 = {
            source_url: targetUrl,
            original_url: start0,
            final_url: isNoise(chain0.finalUrl, true) ? start0 : chain0.finalUrl,
            redirect_hops: chain0.hops,
            candidate_urls: all0,
            method: 'http-fast'
          };
          return { ok: true, source: 'sub2unlock.io', input, status: 200, data: data0, result: data0 };
        }
      }
    } catch (_) {}

    const { connect } = require('puppeteer-real-browser');
    const chromePath = ensureChromePath();
    if (!chromePath) {
      return {
        ok: false,
        error: 'Chrome tidak ditemukan. Install dulu: npx @puppeteer/browsers install chrome@stable --path ./chrome',
        status: 500
      };
    }
    const res = await connect({
      headless: options.headless !== undefined ? options.headless : 'auto',
      turnstile: true,
      args: BROWSER_ARGS,
      customConfig: { chromePath },
      connectOption: { defaultViewport: { width: 1366, height: 768 } }
    });
    browser = res.browser;
    const page = res.page;
    await page.setUserAgent(DEFAULT_UA);

    const netUrls = [];
    page.on('response', async (r) => {
      try {
        const ct = (r.headers()['content-type'] || '').toLowerCase();
        if (!/json|text\/plain|text\/html/.test(ct)) return;
        if (!/sub2unlock\.io/i.test(r.url())) return;
        const body = await r.text();
        const found = ct.includes('json') ? extractFromJson(body, r.url()) : [];
        found.forEach((u) => !netUrls.includes(u) && netUrls.push(u));
      } catch (_) {}
    });

    const popupUrls = [];
    browser.on('targetcreated', async (t) => {
      try {
        if (t.type() !== 'page') return;
        const p = await t.page();
        if (!p || p === page) return;
        await sleep(800);
        const u = p.url();
        if (u && !/^about:/.test(u)) popupUrls.push(u);
        await p.close().catch(() => {});
      } catch (_) {}
    });

    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout });
    await solveChallenge(page, 20000);
    await sleep(2500);

    const preUrl = page.url();
    const preHtml = await page.content();
    const anchorHrefs = await page.evaluate(() =>
      [...document.querySelectorAll('a[href]')]
        .map((a) => ({ href: a.href, text: (a.innerText || '').trim() }))
    ).catch(() => []);
    const unlockAnchors = anchorHrefs
      .filter((a) => /unlock\s*link|get\s*link|continue|lanjut/i.test(a.text))
      .map((a) => cleanUrl(a.href, preUrl))
      .filter((u) => u && !isNoise(u, true));
    const preCandidates = [...new Set([...unlockAnchors, ...extractUrls(preHtml, preUrl)])];

    if (!preCandidates.some((u) => !STEP_HOSTS.test(hostOf(u)))) {
      for (let i = 0; i < 4; i++) {
        const clicked = await page.evaluate(() => {
          const els = [...document.querySelectorAll('button, a, input[type="button"], input[type="submit"]')];
          const el = els.find((e) => {
            const txt = (e.innerText || e.value || '').trim();
            return /^(?:unlock\s*link|continue|get\s*link|next|verify|proceed|lanjut)/i.test(txt) && e.offsetParent !== null && !e.disabled;
          });
          if (el) { el.click(); return true; }
          return false;
        }).catch(() => false);
        if (!clicked) break;
        await sleep(3000);
      }
    }

    const landedUrl = page.url();
    const landedExternal =
      /^https?:/i.test(landedUrl) && !/(?:^|\.)sub2unlock\.io$/i.test(hostOf(landedUrl)) ? landedUrl : null;
    const popupExternal = popupUrls.filter((u) => !isNoise(u, true));
    const clickResult = landedExternal || popupExternal.find((u) => !STEP_HOSTS.test(hostOf(u))) || null;
    if (clickResult) {
      const dataClick = {
        source_url: targetUrl,
        original_url: clickResult,
        final_url: clickResult,
        redirect_hops: [clickResult],
        candidate_urls: [...new Set([...preCandidates, clickResult, ...popupExternal])],
        method: 'browser-click'
      };
      return { ok: true, source: 'sub2unlock.io', input, status: 200, data: dataClick, result: dataClick };
    }

    const pageUrl = page.url();
    const html = await page.content();
    const cookies = await page.cookies();
    const cookieString = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const cfClearance = (cookies.find((c) => c.name === 'cf_clearance') || {}).value || null;
    const userAgent = await page.evaluate(() => navigator.userAgent).catch(() => DEFAULT_UA);

    if (cfClearance) cacheSet(targetUrl, { cookies, cookieString, cfClearance, userAgent, url: targetUrl });

    if (isChallenge(html)) {
      return { ok: false, error: 'Proteksi Cloudflare belum terlewati', status: 403 };
    }

    const domUrls = extractUrls(html, pageUrl);
    const popups = popupUrls.filter((u) => !isNoise(u, true));
    const all = [...new Set([...preCandidates, ...netUrls, ...domUrls, ...popups])];

    const nonStep = all.filter((u) => !STEP_HOSTS.test(hostOf(u)));
    const startUrl = nonStep[0] || null;

    if (!startUrl) {
      return {
        ok: false,
        error: 'Link tujuan tidak ditemukan. Kemungkinan butuh interaksi step manual / struktur halaman berubah.',
        status: 422,
       
        data: {
          source_url: pageUrl,
          title: await page.title().catch(() => ''),
          html_length: html.length,
          html_preview: html.replace(/\s+/g, ' ').slice(0, 400),
          anchors: anchorHrefs.slice(0, 15),
          popup_urls: popupUrls,
          candidate_urls: all
        }
      };
    }

    const chain = await resolveChain(startUrl, {
      'User-Agent': userAgent || DEFAULT_UA,
      Cookie: cookieString,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: pageUrl
    });

    const data = {
      source_url: pageUrl,
      original_url: startUrl,
      final_url: isNoise(chain.finalUrl, true) ? startUrl : chain.finalUrl,
      redirect_hops: chain.hops,
      candidate_urls: all,
      session_id: cfClearance,
      cookie_string: cookieString,
      user_agent: userAgent
    };

    return { ok: true, source: 'sub2unlock.io', input, status: chain.status || 200, data, result: data };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : 'Terjadi kesalahan',
      status: err && err.response ? err.response.status : 500
    };
  } finally {
    if (browser) { try { await browser.close(); } catch (_) {} }
  }
}

module.exports = { BypasSub2Unlock, scrape: BypasSub2Unlock, sampleInput: DEFAULT_URL };

if (require.main === module) {
  BypasSub2Unlock(process.argv[2] || DEFAULT_URL).then((r) => console.log(JSON.stringify(r, null, 2)));
}