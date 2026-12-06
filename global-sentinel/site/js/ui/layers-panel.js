// Left panel: layer toggles with live counts + freshness, and map controls.
import { LAYER_GROUPS } from '../config.js';
import { $, $$, esc, fmtNum, bus, timeAgo } from '../util.js';
import { store } from '../data.js';

const META_KEY = { aircraft: 'aircraft', military: 'aircraft', ships: 'ships', hazards: 'hazards', conflict: 'conflict', cyber: 'cyber', c2: 'cyber', outages: 'cyber', sats: 'satellites', starlink: 'starlink', markets: 'markets', cams: 'cams' };
const counts = {};
let state = {};

function loadState() {
  try { return JSON.parse(localStorage.getItem('gs.layers') || '{}'); } catch { return {}; }
}
function saveState() {
  try { localStorage.setItem('gs.layers', JSON.stringify(state)); } catch {}
}

export function initLayersPanel(onToggle) {
  const saved = loadState();
  const root = $('#layer-list');
  root.innerHTML = LAYER_GROUPS.map((g) => `
    <div class="layer-group">
      <div class="layer-group-title"><span>${g.title}</span></div>
      ${g.layers.map((l) => `
        <div class="layer" data-layer="${l.id}" role="switch" tabindex="0" aria-checked="false">
          <span class="sw" style="color:${l.color}"></span>
          <span class="nm">${esc(l.label)}<small>${esc(l.sub)}</small></span>
          <span class="ct"><span class="n" data-count="${l.id}">—</span><span class="fresh" data-fresh="${l.id}"></span></span>
          <span class="toggle"></span>
        </div>`).join('')}
    </div>`).join('');

  for (const g of LAYER_GROUPS) for (const l of g.layers) state[l.id] = saved[l.id] ?? l.on;

  const apply = (id) => {
    const el = root.querySelector(`[data-layer="${id}"]`);
    el.classList.toggle('on', !!state[id]);
    el.setAttribute('aria-checked', String(!!state[id]));
    onToggle(id, !!state[id]);
  };
  $$('.layer', root).forEach((el) => {
    const id = el.dataset.layer;
    const flip = () => { state[id] = !state[id]; saveState(); apply(id); };
    el.addEventListener('click', flip);
    el.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
  });
  Object.keys(state).forEach(apply);

  bus.on('traffic:counts', (c) => { setCount('aircraft', c.aircraft); setCount('military', c.military); setCount('ships', c.ships); });
  bus.on('sats:counts', (c) => { setCount('sats', c.sats); if (c.starlink) setCount('starlink', c.starlink); });
  bus.on('data:hazards', (d) => setCount('hazards', d.items?.length));
  bus.on('data:conflict', (d) => setCount('conflict', d.events ?? d.clusters?.length));
  bus.on('data:cyber', (d) => { setCount('cyber', d.ransomware?.length); setCount('c2', d.c2?.length); setCount('outages', d.outages?.filter((o) => o.sev !== 'low').length); });
  bus.on('data:cams', (d) => setCount('cams', d.cams?.length));
  bus.on('data:markets', (d) => setCount('markets', Object.keys(d.quotes || {}).length));
  bus.on('static', () => {
    const s = store.static;
    setCount('theaters', s.theaters?.theaters?.length);
    setCount('bases', s.bases?.bases?.length);
    setCount('chokepoints', s.chokepoints?.chokepoints?.length);
    setCount('nuclear', s.nuclear?.sites?.length);
    setCount('airports', s.airports?.airports?.length);
    setCount('ports', s.ports?.ports?.length);
    setCount('capitals', s.capitals?.capitals?.length);
    for (const id of ['theaters', 'bases', 'chokepoints', 'nuclear', 'airports', 'ports', 'capitals']) setFresh(id, 'ok', 'Reference data');
  });
  bus.on('meta', (meta) => {
    for (const [layer, key] of Object.entries(META_KEY)) {
      const s = meta.sources?.[key];
      if (!s) continue;
      setFresh(layer, s.ok ? 'ok' : s.stale ? 'stale' : 'err', `${s.ok ? 'Updated' : s.stale ? 'Stale since' : 'Unavailable'} ${timeAgo(s.updated)}${s.note ? ' — ' + s.note : ''}`);
    }
  });

  return { isOn: (id) => !!state[id] };
}

function setCount(id, n) {
  if (n === undefined || n === null) return;
  counts[id] = n;
  const el = document.querySelector(`[data-count="${id}"]`);
  if (el) el.textContent = n >= 10000 ? Math.round(n / 1000) + 'k' : fmtNum(n);
}

function setFresh(id, cls, title) {
  const el = document.querySelector(`[data-fresh="${id}"]`);
  if (!el) return;
  el.className = 'fresh ' + cls;
  el.title = title;
}

export function initMapControls({ onBasemap, onProjection, onRotate, onNight, onMotion }) {
  const pref = (() => { try { return JSON.parse(localStorage.getItem('gs.map') || '{}'); } catch { return {}; } })();
  const save = () => { try { localStorage.setItem('gs.map', JSON.stringify(pref)); } catch {} };
  const seg = (sel, attr, fn, initial) => {
    const btns = $$(`${sel} button`);
    const set = (v) => { btns.forEach((b) => b.classList.toggle('on', b.dataset[attr] === v)); fn(v); };
    btns.forEach((b) => b.addEventListener('click', () => { pref[attr] = b.dataset[attr]; save(); set(b.dataset[attr]); }));
    if (initial) set(initial);
  };
  seg('#basemap-seg', 'basemap', onBasemap, pref.basemap || 'dark');
  seg('#proj-seg', 'proj', onProjection, pref.proj && pref.proj !== 'globe' ? pref.proj : null);
  const chk = (id, fn, key) => {
    const el = $(id);
    if (pref[key] !== undefined) el.checked = pref[key];
    el.addEventListener('change', () => { pref[key] = el.checked; save(); fn(el.checked); });
    fn(el.checked);
  };
  chk('#opt-rotate', onRotate, 'rotate');
  chk('#opt-night', onNight, 'night');
  chk('#opt-motion', onMotion, 'motion');

  // panel collapse
  $$('[data-collapse]').forEach((b) => b.addEventListener('click', () => document.body.classList.add(b.dataset.collapse + '-collapsed')));
  const mobile = () => window.innerWidth < 820;
  $('#left-open').addEventListener('click', () => { document.body.classList.remove('left-collapsed'); if (mobile()) document.body.classList.add('right-collapsed'); });
  $('#right-open').addEventListener('click', () => { document.body.classList.remove('right-collapsed'); if (mobile()) document.body.classList.add('left-collapsed'); });
  if (window.innerWidth < 820) document.body.classList.add('left-collapsed', 'right-collapsed');
  else if (window.innerWidth < 1100) document.body.classList.add('left-collapsed');
}
