const rows = document.querySelector('#rows');
const statusLine = document.querySelector('#status');
const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
  month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit'
});
const instruments = [
  ['^GSPC', 'S&P 500'], ['ES=F', 'E-mini S&P 500'], ['^GDAXI', 'DAX'],
  ['^OMX', 'OMXS30'], ['XACT-OMXS30.ST', 'XACT OMXS30 ESG'],
  ['XACTHDIV.ST', 'XACT Norden Högutdelande'], ['^FVX', 'USA 5 år'],
  ['SEK=X', 'USD/SEK'], ['EURSEK=X', 'EUR/SEK']
];
const quotes = new Map();
const svgNamespace = 'http://www.w3.org/2000/svg';
let busy = false;

function item(tag, parent, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function status(message, state) {
  if (statusLine.textContent !== message) statusLine.textContent = message;
  statusLine.dataset.state = state;
}

const views = new Map(instruments.map(([symbol, name]) => {
  const row = item('article', rows);
  const link = item('a', row, 'instrument-link');
  link.href = 'https://finance.yahoo.com/quote/' + encodeURIComponent(symbol) + '/';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  item('h2', link).textContent = name;
  item('span', link, 'symbol').textContent = symbol;
  const graph = item('div', row, 'graph');
  const value = item('div', row, 'value');
  return [symbol, {
    row, graph,
    price: item('strong', value),
    change: item('span', value, 'change'),
    time: item('time', value),
    note: item('span', value, 'quote-note')
  }];
}));

function validTime(value) {
  return Number.isFinite(value) && value > 0 && value <= 8.64e12;
}

function cleanQuote(row) {
  if (!row || !views.has(row.symbol) || !Number.isFinite(row.price) || !validTime(row.time)) return null;
  const points = Array.isArray(row.points) ? row.points : [];
  return {
    symbol: row.symbol, price: row.price, time: row.time,
    change: Number.isFinite(row.change) ? row.change : null,
    points: points.filter(point => Array.isArray(point) && validTime(point[0]) && Number.isFinite(point[1]))
      .map(([time, price]) => [time, price]).sort((a, b) => a[0] - b[0])
  };
}

try {
  const cached = JSON.parse(localStorage.watch);
  if (Array.isArray(cached)) {
    for (const row of cached) {
      const quote = cleanQuote(row);
      if (quote) quotes.set(quote.symbol, quote);
    }
  }
} catch {}

function svgElement(tag, attributes) {
  const element = document.createElementNS(svgNamespace, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function draw(graph, quote) {
  graph.replaceChildren();
  if (!quote || quote.points.length < 2) return;

  const previous = quote.price / (1 + quote.change / 100);
  const hasReference = quote.change !== null && Number.isFinite(previous) && previous > 0;
  const series = hasReference ? quote.points.map(([t, price]) => [t, (price / previous - 1) * 100]) : quote.points;
  const values = series.map(point => point[1]);
  const low = hasReference ? Math.min(-0.25, ...values) : Math.min(...values);
  const high = hasReference ? Math.max(0.25, ...values) : Math.max(...values);
  const start = series[0][0];
  const span = series.at(-1)[0] - start || 1;
  const plotY = y => (31 - (y - low) / (high - low || 1) * 28).toFixed(2);
  const path = series.map(([t, y], i) => (i ? 'L' : 'M') + ((t - start) / span * 100).toFixed(2) + ' ' + plotY(y)).join(' ');
  const svg = svgElement('svg', {
    role: 'img', 'aria-label': hasReference ? 'Intradagsutveckling mot föregående stängning, tunn linje vid 0 %' : 'Intradagskurs',
    viewBox: '0 0 100 34', preserveAspectRatio: 'none'
  });
  if (hasReference) svg.append(svgElement('path', {
    d: 'M0 ' + plotY(0) + ' H100', stroke: '#8a968e', 'stroke-width': '.75', 'vector-effect': 'non-scaling-stroke'
  }));
  svg.append(svgElement('path', {
    d: path, fill: 'none', stroke: '#528478', 'stroke-width': '1.7', 'vector-effect': 'non-scaling-stroke'
  }));
  graph.append(svg);
}

function showQuote(symbol, state) {
  const view = views.get(symbol);
  const quote = quotes.get(symbol);
  view.row.dataset.state = state;
  if (view.quote !== quote) {
    draw(view.graph, quote);
    view.quote = quote;
  }
  const isYield = symbol === '^FVX';
  const digits = isYield ? 3 : symbol.endsWith('=X') ? 4 : 2;
  view.price.textContent = quote ? quote.price.toLocaleString('sv-SE', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  }) + (isYield ? ' %' : '') : '—';
  let change = quote?.change;
  if (isYield && Number.isFinite(change)) {
    change = quote.price * change / (1 + change / 100);
  }
  view.change.textContent = Number.isFinite(change)
    ? (change > 0 ? '+' : '') + change.toFixed(isYield ? 1 : 2).replace('.', ',') + (isYield ? ' bp' : ' %')
    : '';
  view.change.className = 'change ' + (change < 0 ? 'down' : 'up');
  view.time.textContent = quote ? clock.format(quote.time * 1000) : '';
  if (quote) view.time.dateTime = new Date(quote.time * 1000).toISOString();
  view.note.textContent = state === 'error' ? (quote ? 'Hämtfel' : 'Kurs saknas')
    : state === 'cached' ? 'Sparad kurs' : '';
}

async function refresh() {
  if (busy || document.hidden) return;
  busy = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  try {
    const response = await fetch('./api/quotes', { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('ogiltigt kurssvar');
    const incoming = new Map(data.filter(row => row && views.has(row.symbol)).map(row => [row.symbol, row]));
    let errors = 0;
    for (const symbol of views.keys()) {
      const row = incoming.get(symbol);
      const quote = cleanQuote(row);
      if (quote && (!row.error || !quotes.has(symbol) || quote.time >= quotes.get(symbol).time)) {
        quotes.set(symbol, quote);
      }
      const failed = !quote || row.error;
      if (failed) errors++;
      showQuote(symbol, failed ? 'error' : 'live');
    }
    try { localStorage.watch = JSON.stringify([...quotes.values()]); } catch {}
    if (errors) status(quotes.size ? 'Hämtfel · senaste tillgängliga kurser visas' : 'Kurser saknas · försöker igen', 'error');
    else status('Yahoo Finance · kurstid i svensk tid', 'live');
  } catch {
    for (const symbol of views.keys()) showQuote(symbol, 'error');
    status(quotes.size ? 'Kunde inte hämta kurser · sparade kurser visas' : 'Kunde inte hämta kurser · försöker igen', 'error');
  } finally {
    clearTimeout(timeout);
    busy = false;
  }
}

for (const symbol of views.keys()) showQuote(symbol, quotes.has(symbol) ? 'cached' : 'loading');
if (quotes.size) status('Sparade kurser · hämtar senaste', 'cached');
refresh();
setInterval(refresh, 15_000);
document.addEventListener('visibilitychange', refresh);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
