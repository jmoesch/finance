import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const instruments = [
  ['^GSPC', 'S&P 500', 'Index'],
  ['ES=F', 'E-mini S&P 500', 'Termin'],
  ['^GDAXI', 'DAX', 'Index'],
  ['^OMX', 'OMXS30', 'Index'],
  ['XACT-OMXS30.ST', 'XACT OMXS30 ESG', 'ETF'],
  ['XACTHDIV.ST', 'XACT Norden Högutdelande', 'ETF'],
  ['^FVX', 'USA 5 år', 'Ränta'],
  ['SEK=X', 'USD/SEK', 'Valuta'],
  ['EURSEK=X', 'EUR/SEK', 'Valuta']
];

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const YAHOO_HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
const SNAPSHOT_TTL = 180_000; // 3 minuter mellan uppdateringar
const MIN_BACKOFF = 60_000;
const MAX_BACKOFF = 600_000;
const REQUEST_GAP_MS = 1_400; // Paus mellan varje enskilt instrument

const last = new Map();
let snapshot = null;
let expires = 0;
let pending = null;
let retryAt = 0;
let rateLimitDelay = MIN_BACKOFF;
let hostIndex = 0;
let yahooCookie = '';
let cookieExpires = 0;

function cachedQuote([symbol, name, type]) {
  return { ...(last.get(symbol) ?? { symbol, name, type }), error: true };
}

function retryDelay(header) {
  if (!header) return 0;
  if (/^\d+$/.test(header.trim())) {
    const delay = Number(header.trim()) * 1000;
    return Number.isFinite(delay) ? delay : 0;
  }
  return Math.max(0, Date.parse(header) - Date.now()) || 0;
}

function jitter(baseMs, spread = 0.25) {
  const delta = baseMs * spread;
  return Math.round(baseMs - delta + Math.random() * delta * 2);
}

async function ensureCookie(force = false) {
  if (!force && yahooCookie && Date.now() < cookieExpires) return yahooCookie;
  try {
    const res = await fetch('https://fc.yahoo.com', {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,sv;q=0.8'
      }
    });
    const rawCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie')].filter(Boolean);

    const parsed = rawCookies
      .map(c => c.split(';')[0].trim())
      .filter(Boolean)
      .join('; ');

    if (parsed) {
      yahooCookie = parsed;
      cookieExpires = Date.now() + 30 * 60_000;
    }
  } catch {
    // Fortsätt utan cookie om fc.yahoo.com inte svarar
  }
  return yahooCookie;
}

async function quote(instrument) {
  const [symbol, name, type] = instrument;
  const host = YAHOO_HOSTS[hostIndex++ % YAHOO_HOSTS.length];

  try {
    const cookie = await ensureCookie();
    const url = new URL(`https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}`);
    url.search = new URLSearchParams({
      range: '1d',
      interval: '5m',
      includePrePost: 'false'
    });

    const headers = {
      'User-Agent': USER_AGENT,
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9,sv;q=0.8',
      Origin: 'https://finance.yahoo.com',
      Referer: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`
    };
    if (cookie) headers.Cookie = cookie;

    const response = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers
    });

    if (response.status === 429) {
      yahooCookie = '';
      cookieExpires = 0;
      return {
        limited: true,
        retryAfter: retryDelay(response.headers.get('retry-after'))
      };
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = (await response.json())?.chart?.result?.[0];
    const meta = data?.meta;
    if (
      !Number.isFinite(meta?.regularMarketPrice) ||
      !Number.isFinite(meta.regularMarketTime) ||
      meta.regularMarketTime <= 0 ||
      meta.regularMarketTime > 8.64e12
    ) {
      throw new Error('saknar giltig kurs eller kurstid');
    }

    const previous = [meta.previousClose, meta.chartPreviousClose].find(
      value => Number.isFinite(value) && value > 0
    );
    const closes = data.indicators?.quote?.[0]?.close ?? [];
    const points = (data.timestamp ?? [])
      .map((time, index) => [time, closes[index]])
      .filter(([time, close]) => Number.isFinite(time) && time > 0 && Number.isFinite(close))
      .sort((a, b) => a[0] - b[0]);

    const row = {
      symbol,
      name,
      type,
      price: meta.regularMarketPrice,
      time: meta.regularMarketTime,
      change: previous ? (meta.regularMarketPrice / previous - 1) * 100 : null,
      points
    };
    last.set(symbol, row);
    return { row, success: true };
  } catch (error) {
    const reason = error.name === 'TimeoutError' ? 'timeout' : error.message;
    console.warn('Yahoo Finance', symbol, reason);
    return { row: cachedQuote(instrument) };
  }
}

async function refreshQuotes() {
  const results = [];
  let rateLimitInfo = null;

  for (let i = 0; i < instruments.length; i++) {
    if (i > 0) await sleep(jitter(REQUEST_GAP_MS));

    const result = await quote(instruments[i]);
    if (result.limited) {
      rateLimitInfo = result;
      for (let j = i; j < instruments.length; j++) {
        results.push({ row: cachedQuote(instruments[j]) });
      }
      break;
    }
    results.push(result);
  }

  if (rateLimitInfo) {
    const delay = Math.max(rateLimitDelay, rateLimitInfo.retryAfter);
    retryAt = Date.now() + delay;
    rateLimitDelay = Math.min(rateLimitDelay * 2, MAX_BACKOFF);
    console.warn('Yahoo Finance HTTP 429 paus i sekunder', Math.ceil(delay / 1000));
  } else if (results.some(r => r.success)) {
    rateLimitDelay = MIN_BACKOFF;
  }

  snapshot = results.map((result, index) => result.row ?? cachedQuote(instruments[index]));
  expires = Date.now() + SNAPSHOT_TTL;
  return snapshot;
}

function quotes() {
  const now = Date.now();
  if (now < retryAt) {
    return snapshot ?? instruments.map(cachedQuote);
  }
  if (snapshot && now < expires) {
    return snapshot;
  }

  pending ??= refreshQuotes().finally(() => {
    pending = null;
  });

  return snapshot ?? pending;
}

const assets = {
  '/': 'index.html',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
  '/manifest.webmanifest': 'manifest.webmanifest',
  '/sw.js': 'sw.js',
  '/icon.png': 'icon.png',
  '/icon192.png': 'icon192.png',
  '/icon-maskable.png': 'icon-maskable.png',
  '/apple-touch-icon.png': 'apple-touch-icon.png'
};

const mime = {
  html: 'text/html; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  webmanifest: 'application/manifest+json',
  png: 'image/png'
};

http
  .createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (path === '/healthz') {
        res.setHeader('Cache-Control', 'no-store');
        return res.end('ok');
      }
      if (path === '/api/quotes') {
        const body = JSON.stringify(await quotes());
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        return res.end(body);
      }
      if (!Object.hasOwn(assets, path)) {
        res.writeHead(404);
        return res.end();
      }
      const file = assets[path];
      const contents = await readFile(new URL('./public/' + file, import.meta.url));
      res.setHeader('Content-Type', mime[file.split('.').pop()]);
      res.setHeader('Cache-Control', 'no-cache');
      res.end(contents);
    } catch (error) {
      console.error('Marknad HTTP', error.message);
      res.writeHead(503);
      res.end();
    }
  })
  .listen(process.env.PORT || 3000, '0.0.0.0');