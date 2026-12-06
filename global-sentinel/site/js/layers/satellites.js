// Satellites propagated live in the browser (SGP4 via satellite.js) from CelesTrak TLEs.
import { map, fc, registerInteractive, showLayers } from '../map.js';
import { SAT_GROUPS, SAT_TICK_MS, FONT_BOLD } from '../config.js';
import { bus, esc, fmtNum } from '../util.js';
import { loadStarlink } from '../data.js';
import { openInspector, onInspectorClose } from '../ui/inspector.js';

/* global satellite */
let sats = [];       // { name, norad, group, rec }
let starlink = [];
let showMain = true, showStar = false;
let selected = null;

export function init() {
  map.addSource('sat-orbit', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'sat-orbit', type: 'line', source: 'sat-orbit', paint: { 'line-color': ['get', 'color'], 'line-width': 1.4, 'line-opacity': 0.75, 'line-dasharray': [2, 2] } });
  map.addSource('starlink', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'starlink', type: 'circle', source: 'starlink', layout: { visibility: 'none' }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0.5, 0.9, 5, 2.2], 'circle-color': SAT_GROUPS.starlink.color, 'circle-opacity': 0.75 } });
  map.addSource('sats', { type: 'geojson', data: fc([]) });
  map.addLayer({
    id: 'sats', type: 'symbol', source: 'sats',
    layout: {
      'icon-image': 'sat',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 0.5, ['case', ['==', ['get', 'g'], 'stations'], 0.6, 0.32], 5, ['case', ['==', ['get', 'g'], 'stations'], 0.9, 0.55]],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'text-field': ['step', ['zoom'], ['case', ['==', ['get', 'g'], 'stations'], ['get', 'name'], ''], 4, ['get', 'name']],
      'text-font': FONT_BOLD,
      'text-size': ['case', ['==', ['get', 'g'], 'stations'], 11, 9.5],
      'text-offset': [0, 1.3],
      'text-optional': true,
    },
    paint: {
      'icon-color': ['match', ['get', 'g'], ...Object.entries(SAT_GROUPS).flatMap(([k, v]) => [k, v.color]), '#b388ff'],
      'text-color': '#e1d5ff',
      'text-halo-color': '#02060c',
      'text-halo-width': 1.2,
    },
  });
  registerInteractive('sats', {
    tip: (f) => `<b>${esc(f.properties.name)}</b><small>${SAT_GROUPS[f.properties.g]?.label || ''} · ${fmtNum(f.properties.alt)} km</small>`,
    click: (f) => inspect(sats[f.properties.i]),
  });
  registerInteractive('starlink', { tip: (f) => `<b>${esc(f.properties.name)}</b><small>Starlink · ${fmtNum(f.properties.alt)} km</small>`, click: (f) => inspect(starlink[f.properties.i]) });

  bus.on('data:satellites', (d) => {
    sats = build(d.groups || {});
    tick();
  });
  onInspectorClose(() => { selected = null; map.getSource('sat-orbit')?.setData(fc([])); });
  setInterval(tick, SAT_TICK_MS);
}

function build(groups) {
  const out = [];
  if (typeof satellite === 'undefined') return out;
  for (const [g, list] of Object.entries(groups)) {
    for (const [name, norad, l1, l2] of list) {
      try { out.push({ name, norad, group: g, rec: satellite.twoline2satrec(l1, l2) }); } catch {}
    }
  }
  return out;
}

function position(rec, date) {
  const pv = satellite.propagate(rec, date);
  if (!pv || !pv.position) return null;
  const gmst = satellite.gstime(date);
  const geo = satellite.eciToGeodetic(pv.position, gmst);
  const v = pv.velocity;
  return { lon: satellite.degreesLong(geo.longitude), lat: satellite.degreesLat(geo.latitude), alt: geo.height, vel: v ? Math.hypot(v.x, v.y, v.z) : 0 };
}

let starTick = 0;
function tick() {
  if (!map?.getSource('sats')) return;
  const now = new Date();
  if (showMain && sats.length) {
    const feats = [];
    sats.forEach((s, i) => {
      const p = position(s.rec, now);
      if (!p || Number.isNaN(p.lon)) return;
      s.pos = p;
      feats.push({ type: 'Feature', properties: { i, name: s.name, g: s.group, alt: Math.round(p.alt) }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } });
    });
    map.getSource('sats').setData(fc(feats));
  }
  if (showStar && starlink.length && (starTick++ % 3 === 0)) {
    const feats = [];
    starlink.forEach((s, i) => {
      const p = position(s.rec, now);
      if (!p || Number.isNaN(p.lon)) return;
      s.pos = p;
      feats.push({ type: 'Feature', properties: { i, name: s.name, alt: Math.round(p.alt) }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } });
    });
    map.getSource('starlink').setData(fc(feats));
  }
  if (selected) drawOrbit(selected);
  bus.emit('sats:counts', { sats: sats.length, starlink: starlink.length });
}

function drawOrbit(s) {
  const period = (2 * Math.PI) / s.rec.no; // minutes
  const coords = [];
  const start = Date.now();
  const segs = [];
  let prevLon = null;
  for (let m = 0; m <= Math.min(period, 1440); m += Math.max(0.5, period / 180)) {
    const p = position(s.rec, new Date(start + m * 60000));
    if (!p) continue;
    if (prevLon !== null && Math.abs(p.lon - prevLon) > 180) { segs.push(coords.splice(0)); }
    coords.push([p.lon, p.lat]);
    prevLon = p.lon;
  }
  segs.push(coords);
  const color = SAT_GROUPS[s.group]?.color || '#b388ff';
  map.getSource('sat-orbit').setData(fc([{ type: 'Feature', properties: { color }, geometry: { type: 'MultiLineString', coordinates: segs.filter((x) => x.length > 1) } }]));
}

function inspect(s) {
  if (!s) return;
  const p = s.pos || position(s.rec, new Date());
  const period = (2 * Math.PI) / s.rec.no;
  const incl = (s.rec.inclo * 180) / Math.PI;
  const orbitClass = p.alt > 30000 ? 'GEO' : p.alt > 2000 ? 'MEO' : 'LEO';
  openInspector({
    kind: 'SATELLITE · ' + (SAT_GROUPS[s.group]?.label || s.group).toUpperCase(),
    accent: SAT_GROUPS[s.group]?.color,
    title: s.name,
    lonlat: [p.lon, p.lat],
    html: `
      <dl class="kv">
        <dt>NORAD ID</dt><dd>${s.norad}</dd>
        <dt>Altitude</dt><dd>${fmtNum(p.alt)} km (${orbitClass})</dd>
        <dt>Velocity</dt><dd>${p.vel.toFixed(2)} km/s</dd>
        <dt>Inclination</dt><dd>${incl.toFixed(2)}°</dd>
        <dt>Orbital period</dt><dd>${period.toFixed(1)} min</dd>
        <dt>Sub-point</dt><dd>${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}</dd>
      </dl>
      <p class="muted">Dashed line: ground track for the next orbit. Positions are computed live from CelesTrak orbital elements (SGP4).</p>
      <div class="insp-links">
        <a class="btn" target="_blank" rel="noopener" href="https://celestrak.org/satcat/table-satcat.php?CATNR=${s.norad}">CelesTrak SATCAT ↗</a>
        <a class="btn" target="_blank" rel="noopener" href="https://www.n2yo.com/satellite/?s=${s.norad}">N2YO tracker ↗</a>
      </div>`,
  });
  selected = s; // set after openInspector (which notifies close handlers)
  drawOrbit(s);
}

export async function setVisible(id, on) {
  if (id === 'sats') { showMain = on; showLayers(['sats', 'sat-orbit'], on); }
  if (id === 'starlink') {
    showStar = on;
    showLayers(['starlink'], on);
    if (on && !starlink.length) {
      bus.emit('toast', 'Loading Starlink constellation…');
      const d = await loadStarlink();
      starlink = build(d.groups || {});
      starTick = 0;
    }
  }
  tick();
}

export const getSats = () => sats;
