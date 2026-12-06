// Air & naval traffic layers with dead-reckoning between snapshots.
import { map, fc, registerInteractive, showLayers } from '../map.js';
import { COLORS, SHIP_TYPES, shipTypeIndex, MOTION_TICK_MS, MAX_EXTRAPOLATE_MIN, FONT_BOLD } from '../config.js';
import { bus, destination, esc, fmtNum, timeAgo, flag, mmsiFlag, NAV_STATUS, AC_CATEGORY } from '../util.js';
import { store } from '../data.js';
import { openInspector } from '../ui/inspector.js';

let motion = true;
let civ = [], mil = [], emg = [], ships = [];
const visible = { aircraft: true, military: true, ships: true };

export function setMotion(on) { motion = on; tick(true); }

export function init() {
  // ---- aircraft
  map.addSource('aircraft', { type: 'geojson', data: fc([]) });
  map.addLayer({
    id: 'aircraft', type: 'symbol', source: 'aircraft',
    layout: {
      'icon-image': 'plane',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 0.5, 0.26, 3, 0.4, 6, 0.62, 10, 0.9],
      'icon-rotate': ['get', 'trk'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'text-field': ['step', ['zoom'], '', 7, ['get', 'cs']],
      'text-font': FONT_BOLD,
      'text-size': 10,
      'text-offset': [0, 1.3],
      'text-optional': true,
    },
    paint: {
      'icon-color': ['interpolate', ['linear'], ['get', 'alt'], 0, '#26c6da', 4000, '#4fc3f7', 9000, '#82b1ff', 13000, '#b388ff'],
      'icon-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.75, 5, 0.95],
      'text-color': '#bfe6ff',
      'text-halo-color': '#02060c',
      'text-halo-width': 1.2,
    },
  });

  // ---- military aircraft
  map.addSource('military', { type: 'geojson', data: fc([]) });
  map.addLayer({
    id: 'military', type: 'symbol', source: 'military',
    layout: {
      'icon-image': 'jet',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 0.5, 0.36, 4, 0.55, 8, 0.85],
      'icon-rotate': ['get', 'trk'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'text-field': ['step', ['zoom'], '', 4, ['coalesce', ['get', 'type'], '']],
      'text-font': FONT_BOLD,
      'text-size': 10,
      'text-offset': [0, 1.4],
      'text-optional': true,
    },
    paint: { 'icon-color': COLORS.military, 'text-color': '#ffcc80', 'text-halo-color': '#02060c', 'text-halo-width': 1.2 },
  });

  // ---- emergencies
  map.addSource('emergency', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'emergency-pulse', type: 'symbol', source: 'emergency', layout: { 'icon-image': 'pulse', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': 0.9 } });
  map.addLayer({
    id: 'emergency', type: 'symbol', source: 'emergency',
    layout: {
      'icon-image': 'plane', 'icon-size': 0.7, 'icon-rotate': ['get', 'trk'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'text-field': ['concat', 'SQUAWK ', ['get', 'squawk']], 'text-font': FONT_BOLD, 'text-size': 10, 'text-offset': [0, 1.6], 'text-allow-overlap': true,
    },
    paint: { 'icon-color': COLORS.emergency, 'text-color': '#ff8a9e', 'text-halo-color': '#02060c', 'text-halo-width': 1.4 },
  });

  // ---- ships
  map.addSource('ships', { type: 'geojson', data: fc([]) });
  const shipColor = ['match', ['get', 'ti'], ...SHIP_TYPES.flatMap(([, c], i) => [i, c]), '#78909c'];
  map.addLayer({
    id: 'ships', type: 'symbol', source: 'ships',
    layout: {
      'icon-image': ['case', ['get', 'mv'], 'ship', 'dot'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 0.5, ['case', ['get', 'mv'], 0.3, 0.22], 4, ['case', ['get', 'mv'], 0.45, 0.3], 9, ['case', ['get', 'mv'], 0.85, 0.5]],
      'icon-rotate': ['coalesce', ['get', 'cog'], 0],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'text-field': ['step', ['zoom'], '', 8, ['get', 'name']],
      'text-font': FONT_BOLD,
      'text-size': 10,
      'text-offset': [0, 1.2],
      'text-optional': true,
    },
    paint: { 'icon-color': shipColor, 'icon-opacity': 0.9, 'text-color': '#b9f6ca', 'text-halo-color': '#02060c', 'text-halo-width': 1.2 },
  }, 'aircraft');

  registerInteractive('aircraft', { tip: tipAircraft, click: (f) => inspectAircraft(civ[f.properties.i], 'civ') });
  registerInteractive('military', { tip: tipAircraft, click: (f) => inspectAircraft(mil[f.properties.i], 'mil') });
  registerInteractive('emergency', { tip: (f) => `<b>⚠ SQUAWK ${esc(f.properties.squawk)}</b><small>${esc(f.properties.cs || f.properties.hex)} · ${esc(emg[f.properties.i]?.meaning)}</small>`, click: (f) => inspectAircraft(emg[f.properties.i], 'emg') });
  registerInteractive('ships', { tip: tipShip, click: (f) => inspectShip(ships[f.properties.i]) });

  bus.on('data:aircraft', ingestAircraft);
  bus.on('data:ships', ingestShips);
  setInterval(() => tick(false), MOTION_TICK_MS);
}

export function setVisible(id, on) {
  visible[id] = on;
  if (id === 'aircraft') showLayers(['aircraft'], on);
  if (id === 'military') showLayers(['military', 'emergency', 'emergency-pulse'], on);
  if (id === 'ships') showLayers(['ships'], on);
  if (on) tick(true);
}

function ingestAircraft(d) {
  const t0 = d.time || Date.parse(d.generated);
  const milHex = new Set((d.military || []).map((m) => m[0]));
  civ = (d.states || []).filter((s) => !milHex.has(s[0])).map((s) => ({
    hex: s[0], cs: s[1], country: s[2], lon: s[3], lat: s[4], alt: s[5], spd: s[6], trk: s[7], vr: s[8], squawk: s[9], cat: s[10], t: t0 - (s[11] || 0) * 1000,
  }));
  const gen = Date.parse(d.generated);
  mil = (d.military || []).map((m) => ({ hex: m[0], cs: m[1], reg: m[2], type: m[3], lon: m[4], lat: m[5], alt: m[6], spd: m[7], trk: m[8], squawk: m[9], t: gen - (m[10] || 0) * 1000, ground: !!m[11], mil: true }));
  emg = (d.emergencies || []).map((e) => ({ ...e, cs: e.flight, t: Date.parse(e.time) }));
  tick(true);
}

function ingestShips(d) {
  ships = (d.ships || []).map((s) => ({
    mmsi: s[0], lon: s[1], lat: s[2], sog: s[3], cog: s[4], hdg: s[5], type: s[6], name: s[7], dest: s[8], status: s[9], t: s[10], call: s[11], imo: s[12], len: s[13],
  }));
  tick(true);
}

function project(o, now) {
  if (!motion || !o.spd || o.ground) return [o.lon, o.lat];
  const dt = Math.min((now - o.t) / 1000, MAX_EXTRAPOLATE_MIN * 60);
  if (dt <= 0) return [o.lon, o.lat];
  return destination(o.lon, o.lat, o.trk, o.spd * dt);
}

function projectShip(s, now) {
  if (!motion || !s.sog || s.sog < 0.5 || s.cog == null || s.status === 1 || s.status === 5) return [s.lon, s.lat];
  const dt = Math.min((now - s.t) / 1000, MAX_EXTRAPOLATE_MIN * 60);
  return dt > 0 ? destination(s.lon, s.lat, s.cog, s.sog * 0.514444 * dt) : [s.lon, s.lat];
}

let lastStatic = 0;
function tick(force) {
  if (!map?.getSource('aircraft')) return;
  const now = Date.now();
  if (!force && !motion) return;
  if (visible.aircraft) {
    map.getSource('aircraft').setData(fc(civ.map((a, i) => ({ type: 'Feature', properties: { i, trk: a.trk, alt: a.alt, cs: a.cs }, geometry: { type: 'Point', coordinates: project(a, now) } }))));
  }
  if (visible.military) {
    map.getSource('military').setData(fc(mil.map((a, i) => ({ type: 'Feature', properties: { i, trk: a.trk, type: a.type, cs: a.cs }, geometry: { type: 'Point', coordinates: project(a, now) } }))));
    map.getSource('emergency').setData(fc(emg.map((a, i) => ({ type: 'Feature', properties: { i, trk: a.trk, squawk: a.squawk, cs: a.cs, hex: a.hex }, geometry: { type: 'Point', coordinates: project(a, now) } }))));
  }
  // ships move slowly — refresh at a lower rate
  if (visible.ships && (force || now - lastStatic > 15000)) {
    lastStatic = now;
    map.getSource('ships').setData(fc(ships.map((s, i) => ({ type: 'Feature', properties: { i, ti: shipTypeIndex(s.type), cog: s.hdg ?? s.cog, mv: !!(s.sog > 0.5 && (s.cog != null || s.hdg != null)), name: s.name }, geometry: { type: 'Point', coordinates: projectShip(s, now) } }))));
  }
  bus.emit('traffic:counts', { aircraft: civ.length, military: mil.length, emergencies: emg.length, ships: ships.length });
}

/* ------------------------------------------------------------- tooltips */
function tipAircraft(f) {
  const a = (f.layer.id === 'military' ? mil : civ)[f.properties.i];
  if (!a) return '';
  return `<b>${esc(a.cs || a.hex.toUpperCase())}</b> ${a.type ? '· ' + esc(a.type) : ''}<small>${fmtNum(a.alt * 3.28084)} ft · ${fmtNum(a.spd * 1.94384)} kt · ${a.trk}°${a.country ? ' · ' + esc(a.country) : ''}</small>`;
}

function tipShip(f) {
  const s = ships[f.properties.i];
  if (!s) return '';
  const fl = mmsiFlag(s.mmsi);
  return `<b>${flag(fl)} ${esc(s.name || 'MMSI ' + s.mmsi)}</b><small>${SHIP_TYPES[shipTypeIndex(s.type)][0]} · ${s.sog != null ? s.sog.toFixed(1) + ' kn' : '—'}${s.dest ? ' → ' + esc(s.dest) : ''}</small>`;
}

/* ------------------------------------------------------------ inspectors */
export function inspectAircraft(a, kind) {
  if (!a) return;
  const ageMin = Math.round((Date.now() - a.t) / 60000);
  const id = a.cs || (a.hex || '').toUpperCase();
  const links = [
    `<a class="btn" target="_blank" rel="noopener" href="https://globe.adsbexchange.com/?icao=${esc(a.hex)}">ADS-B Exchange ↗</a>`,
    `<a class="btn" target="_blank" rel="noopener" href="https://adsb.lol/?icao=${esc(a.hex)}">adsb.lol ↗</a>`,
    a.cs ? `<a class="btn" target="_blank" rel="noopener" href="https://www.flightradar24.com/${esc(a.cs)}">Flightradar24 ↗</a>` : '',
  ].join('');
  openInspector({
    kind: kind === 'mil' ? 'MILITARY AIRCRAFT' : kind === 'emg' ? `EMERGENCY · SQUAWK ${a.squawk}` : 'AIRCRAFT',
    accent: kind === 'mil' ? COLORS.military : kind === 'emg' ? COLORS.emergency : COLORS.aircraft,
    title: id,
    lonlat: project(a, Date.now()),
    html: `
      ${kind === 'emg' ? `<p><b style="color:#ff8a9e">${esc(a.meaning)}</b> — transponder code ${esc(a.squawk)}.</p>` : ''}
      <dl class="kv">
        <dt>ICAO hex</dt><dd>${esc((a.hex || '').toUpperCase())}</dd>
        ${a.reg ? `<dt>Registration</dt><dd>${esc(a.reg)}</dd>` : ''}
        ${a.type ? `<dt>Type</dt><dd>${esc(a.type)}</dd>` : ''}
        ${a.country ? `<dt>Registered in</dt><dd>${esc(a.country)}</dd>` : ''}
        ${AC_CATEGORY[a.cat] ? `<dt>Category</dt><dd>${AC_CATEGORY[a.cat]}</dd>` : ''}
        <dt>Altitude</dt><dd>${fmtNum((a.alt || 0) * 3.28084)} ft · ${fmtNum(a.alt)} m</dd>
        <dt>Ground speed</dt><dd>${fmtNum((a.spd || 0) * 1.94384)} kt</dd>
        <dt>Track</dt><dd>${a.trk ?? '—'}°</dd>
        ${a.vr ? `<dt>Vertical rate</dt><dd>${fmtNum(a.vr * 196.85)} ft/min</dd>` : ''}
        ${a.squawk ? `<dt>Squawk</dt><dd>${esc(a.squawk)}</dd>` : ''}
        <dt>Last position</dt><dd>${timeAgo(a.t)}${motion && ageMin > 0 ? ' · shown at estimated position' : ''}</dd>
      </dl>
      <div class="insp-links">${links}</div>`,
  });
}

function inspectShip(s) {
  if (!s) return;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null); // feed values shown as numbers only
  s = { ...s, mmsi: n(s.mmsi), imo: n(s.imo), type: n(s.type), len: n(s.len), cog: n(s.cog), sog: n(s.sog), status: n(s.status) };
  const fl = mmsiFlag(s.mmsi);
  const ci = store.static['country-index']?.[fl];
  const [label, color] = SHIP_TYPES[shipTypeIndex(s.type)];
  openInspector({
    kind: 'VESSEL · ' + label.toUpperCase(),
    accent: color,
    title: `${flag(fl)} ${s.name || 'MMSI ' + s.mmsi}`,
    lonlat: projectShip(s, Date.now()),
    html: `
      <dl class="kv">
        <dt>MMSI</dt><dd>${s.mmsi}</dd>
        ${s.imo ? `<dt>IMO</dt><dd>${s.imo}</dd>` : ''}
        ${s.call ? `<dt>Call sign</dt><dd>${esc(s.call)}</dd>` : ''}
        <dt>Flag</dt><dd>${ci ? esc(ci.name) : fl || '—'}</dd>
        <dt>Type</dt><dd>${label}${s.type ? ` (AIS ${s.type})` : ''}</dd>
        ${s.len ? `<dt>Length</dt><dd>${s.len} m</dd>` : ''}
        <dt>Speed / course</dt><dd>${s.sog != null ? s.sog.toFixed(1) + ' kn' : '—'} · ${s.cog ?? '—'}°</dd>
        ${NAV_STATUS[s.status] ? `<dt>Status</dt><dd>${NAV_STATUS[s.status]}</dd>` : ''}
        ${s.dest ? `<dt>Destination</dt><dd>${esc(s.dest)}</dd>` : ''}
        <dt>Last report</dt><dd>${timeAgo(s.t)}</dd>
      </dl>
      <div class="insp-links">
        <a class="btn" target="_blank" rel="noopener" href="https://www.marinetraffic.com/en/ais/details/ships/mmsi:${s.mmsi}">MarineTraffic ↗</a>
        <a class="btn" target="_blank" rel="noopener" href="https://www.vesselfinder.com/vessels/details/${s.mmsi}">VesselFinder ↗</a>
      </div>`,
  });
}

export const getEmergencies = () => emg;
