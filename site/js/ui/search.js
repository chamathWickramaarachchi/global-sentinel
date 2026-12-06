// Search box: countries, capitals, bases, chokepoints, exchanges, nuclear sites, theatres, cameras.
import { $, esc, debounce } from '../util.js';
import { store } from '../data.js';
import { flyTo } from '../map.js';
import { openCountry, inspectPoint } from '../layers/points.js';
import { inspect as inspectExchange } from '../layers/markets.js';
import { inspectTheater } from '../layers/threats.js';
import { openInspector } from './inspector.js';

let index = [];
let active = -1;
let results = [];

export function buildSearchIndex() {
  const s = store.static;
  index = [];
  for (const [cc, c] of Object.entries(s['country-index'] || {})) index.push({ name: c.name, kind: 'Country', lon: c.lon, lat: c.lat, go: () => openCountry(cc) });
  for (const c of s.capitals?.capitals || []) index.push({ name: c.name, kind: 'Capital · ' + c.country, lon: c.lon, lat: c.lat, go: () => openCountry(c.iso2, c) });
  for (const b of s.bases?.bases || []) index.push({ name: b.name, kind: 'Base · ' + b.operator, lon: b.lon, lat: b.lat, go: () => fly(b, 7, () => inspectPoint('bases', b)) });
  for (const c of s.chokepoints?.chokepoints || []) index.push({ name: c.name, kind: 'Chokepoint', lon: c.lon, lat: c.lat, go: () => fly(c, 5.5, () => inspectPoint('chokepoints', c)) });
  for (const n of s.nuclear?.sites || []) index.push({ name: n.name, kind: 'Nuclear · ' + n.country, lon: n.lon, lat: n.lat, go: () => fly(n, 7, () => inspectPoint('nuclear', n)) });
  for (const e of s.exchanges?.exchanges || []) index.push({ name: `${e.name} (${e.id})`, kind: 'Exchange', lon: e.lon, lat: e.lat, go: () => inspectExchange(e) });
  for (const t of s.theaters?.theaters || []) index.push({ name: t.name, kind: 'Conflict', lon: t.lon, lat: t.lat, go: () => inspectTheater(t) });
  for (const a of s.airports?.airports || []) index.push({ name: `${a.name} ${a.iata ? '(' + a.iata + ')' : ''}`, kind: 'Airport', lon: a.lon, lat: a.lat, go: () => fly(a, 9, () => inspectPoint('airports', a)) });
  for (const p of s.ports?.ports || []) index.push({ name: p.name, kind: 'Seaport', lon: p.lon, lat: p.lat, go: () => fly(p, 9, () => inspectPoint('ports', p)) });
}

function fly(x, z, then) {
  then();                 // open the card first …
  flyTo(x.lon, x.lat, z); // … then this flight overrides any default one
}

export function initSearch() {
  const input = $('#search');
  const box = $('#search-results');
  const run = debounce(() => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) { box.classList.remove('open'); return; }
    results = index
      .map((x) => ({ x, i: x.name.toLowerCase().indexOf(q) }))
      .filter((r) => r.i >= 0)
      .sort((a, b) => a.i - b.i || a.x.name.length - b.x.name.length)
      .slice(0, 12)
      .map((r) => r.x);
    active = -1;
    box.innerHTML = results.length ? results.map((r, i) => `<div data-i="${i}"><span>${esc(r.name)}</span><small>${esc(r.kind)}</small></div>`).join('') : '<div><span class="muted">No matches</span></div>';
    box.classList.add('open');
  }, 120);
  const choose = (r) => {
    if (!r) return;
    box.classList.remove('open');
    input.value = r.name;
    input.blur();
    if (r.go) r.go();
    else {
      flyTo(r.lon, r.lat, r.z || 6);
      openInspector({ kind: r.kind.toUpperCase(), title: r.name, lonlat: [r.lon, r.lat], fly: false, html: `<dl class="kv"><dt>Coordinates</dt><dd>${r.lat.toFixed(3)}, ${r.lon.toFixed(3)}</dd></dl><p class="muted">Turn on the matching layer for full details.</p>` });
    }
  };
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(0, Math.min(results.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
      box.querySelectorAll('div').forEach((d, i) => d.classList.toggle('active', i === active));
    } else if (e.key === 'Enter') {
      choose(results[active >= 0 ? active : 0]);
    } else if (e.key === 'Escape') {
      box.classList.remove('open');
    }
  });
  box.addEventListener('mousedown', (e) => {
    const d = e.target.closest('[data-i]');
    if (d) { e.preventDefault(); choose(results[+d.dataset.i]); }
  });
  input.addEventListener('blur', () => setTimeout(() => box.classList.remove('open'), 150));
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== input) { e.preventDefault(); document.body.classList.remove('left-collapsed'); input.focus(); }
  });
}
