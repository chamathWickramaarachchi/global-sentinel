// Right panel: unified, filterable intelligence feed built from every source.
import { SEV_COLOR, HAZARD_STYLE, CAMEO_ROOT, COLORS } from '../config.js';
import { $, esc, safeUrl, timeAgo, flag, fmtPct, bus, debounce } from '../util.js';
import { store } from '../data.js';
import { openInspector } from './inspector.js';
import { inspectHazard, inspectCluster, inspectOutage } from '../layers/threats.js';
import { inspectAircraft } from '../layers/traffic.js';
import { inspect as inspectExchange } from '../layers/markets.js';

const TABS = [
  ['all', 'ALL'],
  ['alerts', 'ALERTS'],
  ['conflict', 'CONFLICT'],
  ['cyber', 'CYBER'],
  ['traffic', 'AIR/SEA'],
  ['markets', 'MARKETS'],
  ['news', 'NEWS'],
];
let tab = 'all';
let items = [];
const seen = new Set();
let firstRender = true;

export function initFeed() {
  const tabs = $('#feed-tabs');
  tabs.innerHTML = TABS.map(([id, label]) => `<button data-tab="${id}" class="${id === tab ? 'on' : ''}" role="tab">${label}<b data-tabcount="${id}"></b></button>`).join('');
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    tab = b.dataset.tab;
    tabs.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    render();
  });
  $('#feed').addEventListener('click', (e) => {
    const el = e.target.closest('.item');
    if (!el) return;
    const it = items.find((x) => x.id === el.dataset.id);
    it?.open?.();
  });
  const rebuild = debounce(build, 400);
  for (const k of ['hazards', 'conflict', 'news', 'cyber', 'markets', 'aircraft']) bus.on('data:' + k, rebuild);
  bus.on('static', rebuild);
  setInterval(render, 60_000); // refresh relative times
}

function headline(a, tag, color, cats) {
  return {
    id: 'n:' + a.url,
    cats,
    tag,
    color,
    sev: 'low',
    title: a.title,
    meta: `${a.domain}${a.country ? ' · ' + a.country : ''}`,
    time: a.time,
    open: () => { openInspector({
      kind: 'NEWS · ' + tag,
      accent: color,
      title: a.title,
      html: `<dl class="kv"><dt>Source</dt><dd>${esc(a.domain)}</dd>${a.country ? `<dt>Source country</dt><dd>${esc(a.country)}</dd>` : ''}<dt>Seen</dt><dd>${timeAgo(a.time)}</dd></dl>
        ${safeUrl(a.image) ? `<div class="media" style="aspect-ratio:auto"><img class="hide-if-broken" src="${esc(safeUrl(a.image))}" alt="" referrerpolicy="no-referrer"/></div>` : ''}
        <div class="insp-links"><a class="btn" href="${esc(safeUrl(a.url))}" target="_blank" rel="noopener">Read article ↗</a></div>
        <p class="muted" style="font-size:11px">Headline discovered via the GDELT Project's worldwide news monitoring.</p>`,
    });
    // hide the preview image if it fails (no inline handlers, so the strict CSP holds)
    document.querySelectorAll('#inspector img.hide-if-broken').forEach((img) => {
      const drop = () => img.parentElement?.remove();
      if (img.complete && !img.naturalWidth) drop();
      else img.addEventListener('error', drop, { once: true });
    }); },
  };
}

function build() {
  const out = [];
  const idx = store.static['country-index'] || {};

  // natural hazards & severe weather
  for (const h of store.hazards?.items || []) {
    if (h.sev === 'low') continue;
    const st = HAZARD_STYLE[h.kind] || HAZARD_STYLE.hazard;
    out.push({ id: h.id, cats: ['alerts'], tag: st.tag || 'ALERT', color: st.color, sev: h.sev, title: h.title, meta: `${h.src}${h.country ? ' · ' + h.country : ''}`, time: h.time, open: () => inspectHazard(h) });
  }
  // aircraft emergencies
  (store.aircraft?.emergencies || []).forEach((e) => {
    out.push({ id: 'sq:' + e.hex, cats: ['alerts', 'traffic'], tag: 'SQUAWK ' + e.squawk, color: COLORS.emergency, sev: e.squawk === '7600' ? 'high' : 'critical', title: `${e.flight || e.hex.toUpperCase()} ${e.type ? '(' + e.type + ')' : ''} — ${e.meaning}`, meta: `${Math.round((e.alt || 0) * 3.28084).toLocaleString()} ft · ${e.lat.toFixed(2)}, ${e.lon.toFixed(2)}`, time: e.time, open: () => inspectAircraft({ ...e, cs: e.flight, t: Date.parse(e.time) }, 'emg') });
  });
  // conflict clusters (top by coverage)
  (store.conflict?.clusters || []).slice(0, 25).forEach((c) => {
    const root = CAMEO_ROOT[c[2]];
    out.push({ id: 'gd:' + c[0] + ',' + c[1] + ',' + c[2], cats: ['conflict'], tag: root?.label.split(' ')[0] || 'EVENT', color: root?.color || COLORS.conflict, sev: c[2] === '19' || c[2] === '20' ? 'high' : 'moderate', title: `${root?.label}: ${c[6]}`, meta: `${c[3]} events · ${c[4]} articles · GDELT`, time: c[7], open: () => inspectCluster(c) });
  });
  // headlines
  const N = store.news || {};
  (N.conflict || []).forEach((a) => out.push(headline(a, 'WAR', '#ff5252', ['conflict', 'news'])));
  (N.maritime || []).forEach((a) => out.push(headline(a, 'NAVAL', '#1de9b6', ['conflict', 'traffic', 'news'])));
  (N.security || []).forEach((a) => out.push(headline(a, 'SECURITY', '#ffb300', ['alerts', 'news'])));
  (N.cyber || []).forEach((a) => out.push(headline(a, 'CYBER', COLORS.cyber, ['cyber', 'news'])));
  // cyber
  const C = store.cyber || {};
  (C.ransomware || []).slice(0, 60).forEach((v, k) => {
    const c = idx[v.country];
    out.push({
      id: `rw:${v.group}:${v.victim}`, cats: ['cyber'], tag: 'RANSOMWARE', color: COLORS.cyber, sev: 'moderate',
      title: `${v.group || 'Ransomware group'} lists ${v.victim}`,
      meta: `${flag(v.country)} ${c?.name || v.country || 'Unknown country'}${v.sector ? ' · ' + v.sector : ''}`,
      time: v.time,
      open: () => openInspector({ kind: 'CYBER · RANSOMWARE CLAIM', accent: COLORS.cyber, title: v.victim, lonlat: c ? [c.lon, c.lat] : null, zoom: 3.5, html: `<dl class="kv"><dt>Group</dt><dd>${esc(v.group)}</dd><dt>Country</dt><dd>${flag(v.country)} ${esc(c?.name || v.country)}</dd><dt>Sector</dt><dd>${esc(v.sector || '—')}</dd><dt>Listed</dt><dd>${timeAgo(v.time)}</dd>${v.attackdate ? `<dt>Attack date</dt><dd>${esc(v.attackdate.slice(0, 10))}</dd>` : ''}</dl>${safeUrl(v.url) ? `<div class="insp-links"><a class="btn" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener">ransomware.live record ↗</a></div>` : ''}<p class="muted" style="font-size:11px">Claim published by a criminal group on its leak site, tracked by ransomware.live. Not independently verified.</p>` }),
    });
  });
  (C.kev || []).slice(0, 15).forEach((v) => out.push({
    id: 'kev:' + v.cve, cats: ['cyber'], tag: 'KEV', color: '#ff80ab', sev: v.ransomware ? 'high' : 'moderate',
    title: `${v.cve} · ${v.vendor} ${v.product} — ${v.name}`, meta: `CISA Known Exploited Vulnerability${v.ransomware ? ' · used in ransomware' : ''} · due ${v.due}`, time: v.date + 'T12:00:00Z',
    open: () => openInspector({ kind: 'CYBER · ACTIVELY EXPLOITED VULNERABILITY', accent: '#ff80ab', title: `${v.cve} — ${v.vendor} ${v.product}`, html: `<p>${esc(v.name)}</p><dl class="kv"><dt>Added</dt><dd>${esc(v.date)}</dd><dt>Remediation due</dt><dd>${esc(v.due)} (US federal agencies)</dd><dt>Ransomware use</dt><dd>${v.ransomware ? 'Known' : 'Unknown'}</dd></dl><div class="insp-links"><a class="btn" target="_blank" rel="noopener" href="https://nvd.nist.gov/vuln/detail/${esc(v.cve)}">NVD ↗</a><a class="btn" target="_blank" rel="noopener" href="https://www.cisa.gov/known-exploited-vulnerabilities-catalog">CISA KEV ↗</a></div>` }),
  }));
  (C.outages || []).forEach((o) => {
    if (o.sev === 'low') return;
    const c = idx[o.cc];
    out.push({ id: 'io:' + o.cc, cats: ['alerts', 'cyber'], tag: 'INTERNET', color: COLORS.outages, sev: o.sev, title: `Internet disruption detected — ${o.name}`, meta: `IODA · ${o.sources.join(', ')}`, time: o.start * 1000, open: () => c && inspectOutage({ ...o, lon: c.lon, lat: c.lat }) });
  });
  // market movers
  const q = store.markets?.quotes || {};
  for (const e of store.static.exchanges?.exchanges || []) {
    const x = q[e.sym];
    if (!x || Math.abs(x.pct) < 1.5) continue;
    out.push({ id: 'mk:' + e.sym, cats: ['markets'], tag: 'MARKETS', color: x.pct >= 0 ? '#00e676' : '#ff5252', sev: Math.abs(x.pct) >= 3 ? 'high' : 'moderate', title: `${e.idx} ${x.pct >= 0 ? 'rallies' : 'falls'} ${fmtPct(x.pct)}`, meta: `${e.name} · ${e.city}`, time: x.time, open: () => inspectExchange(e) });
  }
  for (const t of store.static.exchanges?.ticker || []) {
    const x = q[t.sym];
    if (!x || Math.abs(x.pct) < 3 || out.some((o) => o.id === 'mk:' + t.sym)) continue;
    out.push({ id: 'mk:' + t.sym, cats: ['markets'], tag: 'MARKETS', color: x.pct >= 0 ? '#00e676' : '#ff5252', sev: Math.abs(x.pct) >= 5 ? 'high' : 'moderate', title: `${t.label} ${x.pct >= 0 ? 'up' : 'down'} ${fmtPct(x.pct)}`, meta: `${x.name} · ${x.price}`, time: x.time });
  }

  // de-duplicate + newest first
  const uniq = new Map();
  for (const it of out) if (!uniq.has(it.id)) uniq.set(it.id, it);
  items = [...uniq.values()].sort((a, b) => (Date.parse(b.time) || +b.time || 0) - (Date.parse(a.time) || +a.time || 0));
  if (!firstRender) items.forEach((it) => { it.isNew = !seen.has(it.id); });
  items.forEach((it) => seen.add(it.id));
  firstRender = false;
  render();
  bus.emit('feed', items);
}

function render() {
  const list = tab === 'all' ? items : items.filter((i) => i.cats.includes(tab));
  for (const [id] of TABS) {
    const el = document.querySelector(`[data-tabcount="${id}"]`);
    if (el) el.textContent = id === 'all' ? items.length : items.filter((i) => i.cats.includes(id)).length;
  }
  $('#feed-count').textContent = `${list.length}`;
  const feed = $('#feed');
  if (!list.length) {
    feed.innerHTML = `<div class="feed-empty">${store.meta ? 'No items in this category yet.' : 'Waiting for data…'}</div>`;
    return;
  }
  feed.innerHTML = list.slice(0, 300).map((it) => `
    <div class="item${it.isNew ? ' new' : ''}" data-id="${esc(it.id)}" role="listitem" style="--sev:${SEV_COLOR[it.sev]}">
      <div class="top">
        <span class="tag" style="color:${it.color}">${esc(it.tag)}</span>
        ${it.sev === 'critical' || it.sev === 'high' ? `<span class="sev-pill">${it.sev.toUpperCase()}</span>` : ''}
        <span class="time">${timeAgo(it.time)}</span>
      </div>
      <div class="title">${esc(it.title)}</div>
      <div class="meta">${esc(it.meta)}</div>
    </div>`).join('');
}

export const getFeedItems = () => items;
