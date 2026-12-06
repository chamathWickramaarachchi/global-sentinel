// Global markets: benchmark indices, commodities, rates, FX and crypto via Yahoo Finance's
// public chart/spark endpoints, plus the Colombo Stock Exchange ASPI from cse.lk.
import path from 'node:path';
import { get, getJSON, readJSON, sleep, round, DATA_DIR } from '../lib/util.mjs';

async function spark(symbols) {
  const qs = `symbols=${symbols.map(encodeURIComponent).join(',')}&range=1d&interval=15m`;
  let lastErr;
  for (const host of ['query1', 'query2']) {
    try {
      return await getJSON(`https://${host}.finance.yahoo.com/v7/finance/spark?${qs}`, { timeout: 30000, retries: 1, headers: { Accept: 'application/json' } });
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function cseASPI() {
  // The CSE website's own JSON API (POST). Tolerant parsing — field names have varied.
  const r = await get('https://www.cse.lk/api/aspiData', { method: 'POST', timeout: 20000, retries: 1, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://www.cse.lk', Referer: 'https://www.cse.lk/' } });
  const j = await r.json();
  const value = Number(j.value ?? j.indexValue ?? j.aspi);
  const change = Number(j.change ?? j.indexChange ?? 0);
  const pct = Number(j.percentage ?? j.changePercentage ?? (value ? (change / (value - change)) * 100 : 0));
  if (!Number.isFinite(value) || !value) throw new Error('unexpected CSE payload');
  return { name: 'CSE All Share (ASPI)', price: round(value, 2), prev: round(value - change, 2), change: round(change, 2), pct: round(pct, 2), currency: 'LKR', time: Date.now(), tz: 'Asia/Colombo', spark: [] };
}

export async function run({ log }) {
  const ex = await readJSON(path.join(DATA_DIR, 'static', 'exchanges.json'), { exchanges: [], ticker: [] });
  const syms = new Set();
  for (const e of ex.exchanges) if (e.sym && !e.sym.includes(':')) syms.add(e.sym);
  for (const t of ex.ticker) if (!t.sym.includes(':')) syms.add(t.sym);
  const list = [...syms];

  const quotes = {};
  const errors = [];
  for (let i = 0; i < list.length; i += 20) {
    const chunk = list.slice(i, i + 20);
    try {
      const j = await spark(chunk);
      for (const r of j.spark?.result || []) {
        const resp = r.response?.[0];
        const m = resp?.meta;
        if (!m || m.regularMarketPrice == null) continue;
        const prev = m.chartPreviousClose ?? m.previousClose;
        const price = m.regularMarketPrice;
        const closes = (resp.indicators?.quote?.[0]?.close || []).filter((x) => x != null);
        quotes[r.symbol] = {
          name: m.shortName || m.longName || r.symbol,
          price: round(price, 4),
          prev: round(prev, 4),
          change: prev ? round(price - prev, 4) : 0,
          pct: prev ? round(((price - prev) / prev) * 100, 2) : 0,
          currency: m.currency || '',
          time: (m.regularMarketTime || 0) * 1000,
          tz: m.exchangeTimezoneName || '',
          hi: m.regularMarketDayHigh ?? null,
          lo: m.regularMarketDayLow ?? null,
          spark: closes.length > 40 ? closes.filter((_, k) => k % Math.ceil(closes.length / 40) === 0).map((x) => round(x, 4)) : closes.map((x) => round(x, 4)),
        };
      }
    } catch (e) {
      errors.push(e.message);
    }
    await sleep(400);
  }
  try {
    quotes['CSE:ASPI'] = await cseASPI();
  } catch (e) {
    errors.push('CSE: ' + e.message);
  }
  log(`markets: ${Object.keys(quotes).length}/${list.length + 1} quotes${errors.length ? ' — ' + errors.join('; ') : ''}`);
  const n = Object.keys(quotes).length;
  return { file: 'markets.json', data: { generated: new Date().toISOString(), source: 'Yahoo Finance (delayed), CSE', quotes, errors }, ok: n > 5, count: n, note: errors[0] };
}
