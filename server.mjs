import http from 'node:http';
import { readFile } from 'node:fs/promises';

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

const last = new Map();
const snapshotDuration = 60_000;
let snapshot, expires = 0, pending, retryAt = 0, rateLimitDelay = snapshotDuration;

function cachedQuote([symbol, name, type]) {
  return { ...(last.get(symbol) ?? { symbol, name, type }), error: true };
}

function retryDelay(header) {
  if (!header) return 0;
  if (/^\d+$/.test(header)) {
    const delay = Number(header) * 1000;
    return Number.isFinite(delay) ? delay : 0;
  }
  return Math.max(0, Date.parse(header) - Date.now()) || 0;
}

async function quote(instrument) {
  const [symbol, name, type] = instrument;
  try {
    const url = new URL('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol));
    url.search = new URLSearchParams({ range: '1d', interval: '1m' });
    const response = await fetch(url, {
      signal: AbortSignal.timeout(7500),
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    if (response.status === 429) return { limited: true, retryAfter: retryDelay(response.headers.get('retry-after')) };
    if (!response.ok) throw new Error('HTTP ' + response.status);

    const data = (await response.json())?.chart?.result?.[0];
    const meta = data?.meta;
    if (!Number.isFinite(meta?.regularMarketPrice) || !Number.isFinite(meta.regularMarketTime) ||
        meta.regularMarketTime <= 0 || meta.regularMarketTime > 8.64e12) {
      throw new Error('saknar giltig kurs eller kurstid');
    }

    const previous = [meta.previousClose, meta.chartPreviousClose].find(value => Number.isFinite(value) && value > 0);
    const closes = data.indicators?.quote?.[0]?.close ?? [];
    const points = (data.timestamp ?? [])
      .map((time, index) => [time, closes[index]])
      .filter(([time, close]) => Number.isFinite(time) && time > 0 && Number.isFinite(close))
      .sort((a, b) => a[0] - b[0]);
    const row = {
      symbol, name, type, price: meta.regularMarketPrice, time: meta.regularMarketTime,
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

async function quotes() {
  const now = Date.now();
  if (now < retryAt) return instruments.map(cachedQuote);
  if (snapshot && now < expires) return snapshot;

  pending ??= Promise.all(instruments.map(quote)).then(results => {
    const limited = results.filter(result => result.limited);
    if (limited.length) {
      const delay = Math.max(rateLimitDelay, ...limited.map(result => result.retryAfter));
      retryAt = Date.now() + delay;
      rateLimitDelay = Math.min(rateLimitDelay * 2, 300_000);
      console.warn('Yahoo Finance HTTP 429', 'paus i sekunder', Math.ceil(delay / 1000));
    } else if (results.some(result => result.success)) {
      rateLimitDelay = snapshotDuration;
    }
    snapshot = results.map((result, index) => result.row ?? cachedQuote(instruments[index]));
    expires = Date.now() + snapshotDuration;
    return snapshot;
  }).finally(() => { pending = undefined; });
  return pending;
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
  html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', webmanifest: 'application/manifest+json', png: 'image/png'
};

http.createServer(async (req, res) => {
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
}).listen(process.env.PORT || 3000, '0.0.0.0');
