// World stock exchanges: benchmark index move + live open/closed status.
import { map, fc, pt, registerInteractive, showLayers } from '../map.js';
import { COLORS, FONT_BOLD } from '../config.js';
import { bus, esc, fmtPrice, fmtPct, sparkSvg, timeAgo } from '../util.js';
import { store } from '../data.js';
import { openInspector } from '../ui/inspector.js';

let exchanges = [];

/** Is the exchange in a trading session right now (holidays not modelled)? */
export function marketStatus(e, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: e.tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((p) => [p.type, p.value]));
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const mins = Number(parts.hour) * 60 + Number(parts.minute);
  const toM = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  if (!e.days.includes(day)) return { open: false, label: 'Closed (weekend)', local: `${parts.hour}:${parts.minute}` };
  for (const [a, b] of e.sessions) if (mins >= toM(a) && mins < toM(b)) return { open: true, label: `Open · closes ${b}`, local: `${parts.hour}:${parts.minute}` };
  const first = toM(e.sessions[0][0]);
  const lastEnd = toM(e.sessions.at(-1)[1]);
  if (mins < first) return { open: false, label: `Pre-open · opens ${e.sessions[0][0]}`, local: `${parts.hour}:${parts.minute}` };
  if (mins >= lastEnd) return { open: false, label: 'Closed for the day', local: `${parts.hour}:${parts.minute}` };
  return { open: false, label: 'Lunch break', local: `${parts.hour}:${parts.minute}` };
}

export function init() {
  map.addSource('markets', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'markets-glow', type: 'circle', source: 'markets', filter: ['==', ['get', 'open'], true], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 9, 6, 16], 'circle-color': ['get', 'color'], 'circle-opacity': 0.18, 'circle-blur': 0.6 } });
  map.addLayer({
    id: 'markets', type: 'symbol', source: 'markets',
    layout: {
      'icon-image': 'hex',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 1, 0.42, 6, 0.7],
      'icon-allow-overlap': true,
      'text-field': ['step', ['zoom'], ['get', 'short'], 3.5, ['get', 'long']],
      'text-font': FONT_BOLD,
      'text-size': ['interpolate', ['linear'], ['zoom'], 1, 9, 6, 11],
      'text-offset': [0, 1.25],
      'text-anchor': 'top',
      'text-optional': true,
    },
    paint: { 'icon-color': ['get', 'color'], 'text-color': ['get', 'color'], 'text-halo-color': '#02060c', 'text-halo-width': 1.4 },
  });
  registerInteractive('markets', {
    tip: (f) => `<b>${esc(f.properties.name)}</b><small>${esc(f.properties.idx)} ${esc(f.properties.pct)} · ${f.properties.open ? '🟢 OPEN' : '⚪ CLOSED'} · local ${esc(f.properties.local)}</small>`,
    click: (f) => inspect(exchanges[f.properties.i]),
  });
  bus.on('static', () => { exchanges = store.static.exchanges?.exchanges || []; render(); });
  bus.on('data:markets', render);
  setInterval(render, 60_000);
}

function render() {
  if (!map.getSource('markets')) return;
  const q = store.markets?.quotes || {};
  map.getSource('markets').setData(fc(exchanges.map((e, i) => {
    const quote = q[e.sym];
    const st = marketStatus(e);
    const color = !quote ? '#78909c' : quote.pct >= 0 ? COLORS.markets : '#ff5252';
    const pct = quote ? fmtPct(quote.pct) : 'n/a';
    return pt(e.lon, e.lat, { i, name: e.name, idx: e.idx, pct, open: st.open, local: st.local, color, short: `${e.id} ${quote ? pct : ''}`.trim(), long: `${e.idx} ${quote ? pct : ''}`.trim() });
  })));
}

export function setVisible(id, on) {
  showLayers(['markets', 'markets-glow'], on);
}

export function inspect(e) {
  if (!e) return;
  const quote = store.markets?.quotes?.[e.sym];
  const st = marketStatus(e);
  openInspector({
    kind: 'STOCK EXCHANGE',
    accent: quote ? (quote.pct >= 0 ? COLORS.markets : '#ff5252') : '#78909c',
    title: e.name,
    lonlat: [e.lon, e.lat],
    zoom: 6,
    html: `
      ${quote ? `<div style="display:flex;align-items:baseline;gap:12px;margin:2px 0 6px"><span class="mono" style="font-size:24px;color:#fff">${fmtPrice(quote.price)}</span><span class="mono ${quote.pct >= 0 ? 'up' : 'down'}" style="font-size:15px">${fmtPct(quote.pct)} (${quote.change > 0 ? '+' : ''}${fmtPrice(quote.change)})</span></div>
      <div class="spark">${sparkSvg(quote.spark, { w: 360, h: 60 })}</div>` : '<p class="muted">No live quote for this exchange.</p>'}
      <dl class="kv">
        <dt>Benchmark</dt><dd>${esc(e.idx)}</dd>
        <dt>Status</dt><dd style="color:${st.open ? '#00e676' : '#90a4ae'}">${st.open ? '● ' : '○ '}${esc(st.label)}</dd>
        <dt>Local time</dt><dd>${st.local} (${esc(e.tz)})</dd>
        <dt>Sessions</dt><dd>${e.sessions.map((s) => s.join('–')).join(', ')}</dd>
        ${quote ? `<dt>Day range</dt><dd>${fmtPrice(quote.lo)} – ${fmtPrice(quote.hi)}</dd><dt>Prev. close</dt><dd>${fmtPrice(quote.prev)}</dd><dt>Quote time</dt><dd>${timeAgo(quote.time)}</dd>` : ''}
      </dl>
      <p class="muted" style="font-size:11px">Quotes are delayed. Exchange holidays are not modelled.</p>`,
  });
}

export const getExchanges = () => exchanges;
