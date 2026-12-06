// Critical alerts, conflict theatres, GDELT conflict events and the cyber picture.
import { map, fc, pt, registerInteractive, showLayers } from '../map.js';
import { COLORS, SEV_COLOR, THEATER_COLOR, CAMEO_ROOT, HAZARD_STYLE, FONT_BOLD } from '../config.js';
import { bus, esc, safeUrl, timeAgo, fmtTime, circlePolygon, flag } from '../util.js';
import { store } from '../data.js';
import { openInspector } from '../ui/inspector.js';

const SEV_R = { critical: 9, high: 7, moderate: 5, low: 3.5 };
let hazards = [], theaters = [], clusters = [], ransomByCc = [], c2ByCc = [], outages = [];

export function init() {
  /* ---- conflict theatres (static, curated) ---- */
  map.addSource('theaters', { type: 'geojson', data: fc([]) });
  map.addSource('theater-centers', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'theaters-fill', type: 'fill', source: 'theaters', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.13, 6, 0.06] } });
  map.addLayer({ id: 'theaters-line', type: 'line', source: 'theaters', paint: { 'line-color': ['get', 'color'], 'line-width': 1.3, 'line-opacity': 0.8, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'theaters-pulse', type: 'symbol', source: 'theater-centers', filter: ['==', ['get', 'level'], 'critical'], layout: { 'icon-image': 'pulse', 'icon-size': 1.3, 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  map.addLayer({
    id: 'theaters-label', type: 'symbol', source: 'theater-centers',
    layout: {
      'text-field': ['format', ['upcase', ['get', 'name']], { 'font-scale': 1 }, '\n', {}, ['upcase', ['get', 'level']], { 'font-scale': 0.8 }],
      'text-font': FONT_BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 1, 9, 5, 12], 'text-letter-spacing': 0.08, 'text-max-width': 12,
      'text-allow-overlap': false, 'text-optional': true,
    },
    paint: { 'text-color': ['get', 'color'], 'text-halo-color': 'rgba(2,6,12,0.95)', 'text-halo-width': 1.6 },
  });

  /* ---- GDELT conflict events ---- */
  map.addSource('conflict', { type: 'geojson', data: fc([]) });
  map.addLayer({
    id: 'conflict-heat', type: 'heatmap', source: 'conflict', maxzoom: 7,
    paint: {
      'heatmap-weight': ['interpolate', ['linear'], ['get', 'w'], 0, 0, 6, 1],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 0.6, 6, 1.6],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 6, 3, 14, 6, 24],
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.15, 'rgba(120,0,40,0.35)', 0.4, 'rgba(220,20,60,0.6)', 0.7, 'rgba(255,90,40,0.8)', 1, 'rgba(255,220,120,0.95)'],
      'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.85, 7, 0],
    },
  });
  map.addLayer({
    id: 'conflict', type: 'circle', source: 'conflict', minzoom: 3,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['*', 0.7, ['+', 2, ['get', 'w']]], 8, ['*', 1.6, ['+', 2, ['get', 'w']]]],
      'circle-color': ['match', ['get', 'root'], ...Object.entries(CAMEO_ROOT).flatMap(([k, v]) => [k, v.color]), '#ff5252'],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.25, 6, 0.75],
      'circle-stroke-color': '#000',
      'circle-stroke-width': 0.5,
    },
  });

  /* ---- NWS warning polygons ---- */
  map.addSource('nws', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'nws-fill', type: 'fill', source: 'nws', paint: { 'fill-color': ['match', ['get', 'sev'], 'critical', SEV_COLOR.critical, SEV_COLOR.high], 'fill-opacity': 0.18 } });
  map.addLayer({ id: 'nws-line', type: 'line', source: 'nws', paint: { 'line-color': ['match', ['get', 'sev'], 'critical', SEV_COLOR.critical, SEV_COLOR.high], 'line-width': 1, 'line-opacity': 0.8 } });

  /* ---- hazards ---- */
  map.addSource('hazards', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'hazards-pulse', type: 'symbol', source: 'hazards', filter: ['==', ['get', 'sev'], 'critical'], layout: { 'icon-image': 'pulse', 'icon-size': 0.85, 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  map.addLayer({
    id: 'hazards', type: 'circle', source: 'hazards',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['*', 0.8, ['get', 'r']], 6, ['*', 1.4, ['get', 'r']]],
      'circle-color': ['get', 'color'],
      'circle-opacity': 0.85,
      'circle-stroke-color': ['get', 'sevColor'],
      'circle-stroke-width': ['match', ['get', 'sev'], 'critical', 2.5, 'high', 2, 1],
    },
  });
  map.addLayer({
    id: 'hazards-label', type: 'symbol', source: 'hazards', minzoom: 2.2, filter: ['in', ['get', 'sev'], ['literal', ['critical', 'high']]],
    layout: { 'text-field': ['get', 'code'], 'text-font': FONT_BOLD, 'text-size': 9, 'text-offset': [0, 1.5], 'text-allow-overlap': false },
    paint: { 'text-color': ['get', 'sevColor'], 'text-halo-color': '#02060c', 'text-halo-width': 1.2 },
  });

  /* ---- cyber ---- */
  map.addSource('cyber', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'cyber', type: 'circle', source: 'cyber', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'n'], 1, 5, 10, 11, 60, 22], 'circle-color': COLORS.cyber, 'circle-opacity': 0.28, 'circle-stroke-color': COLORS.cyber, 'circle-stroke-width': 1.4 } });
  map.addLayer({ id: 'cyber-label', type: 'symbol', source: 'cyber', layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': FONT_BOLD, 'text-size': 10, 'text-allow-overlap': true }, paint: { 'text-color': '#f3c6ff' } });

  map.addSource('c2', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'c2', type: 'symbol', source: 'c2', layout: { visibility: 'none', 'icon-image': 'skull', 'icon-size': ['interpolate', ['linear'], ['get', 'n'], 1, 0.45, 20, 0.9], 'icon-allow-overlap': true, 'text-field': ['to-string', ['get', 'n']], 'text-font': FONT_BOLD, 'text-size': 9, 'text-offset': [0, 1.4] }, paint: { 'icon-color': COLORS.c2, 'text-color': COLORS.c2, 'text-halo-color': '#02060c', 'text-halo-width': 1 } });

  map.addSource('outages', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'outages', type: 'symbol', source: 'outages', layout: { 'icon-image': 'bolt', 'icon-size': ['match', ['get', 'sev'], 'high', 0.85, 'moderate', 0.7, 0.55], 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 2.5, ['get', 'name']], 'text-font': FONT_BOLD, 'text-size': 9.5, 'text-offset': [0, 1.5], 'text-optional': true }, paint: { 'icon-color': ['match', ['get', 'sev'], 'high', '#ffea00', 'moderate', '#ffd54f', '#fff59d'], 'text-color': '#fff59d', 'text-halo-color': '#02060c', 'text-halo-width': 1.2 } });

  /* ---- interaction ---- */
  registerInteractive('hazards', { tip: (f) => `<b>${esc(f.properties.title)}</b><small>${esc(f.properties.src)} · ${f.properties.sev.toUpperCase()} · ${timeAgo(f.properties.time)}</small>`, click: (f) => inspectHazard(hazards[f.properties.i]) });
  registerInteractive('nws-fill', { tip: (f) => `<b>${esc(f.properties.event)}</b><small>NOAA National Weather Service</small>`, click: (f) => inspectHazard(hazards.find((h) => h.id === f.properties.id)) });
  registerInteractive('theaters-fill', { tip: (f) => `<b>${esc(f.properties.name)}</b><small>${f.properties.level.toUpperCase()} · ${esc(f.properties.parties)}</small>`, click: (f) => inspectTheater(theaters[f.properties.i]) });
  registerInteractive('conflict', { tip: (f) => `<b>${CAMEO_ROOT[f.properties.root]?.label}</b> · ${esc(f.properties.place)}<small>${f.properties.n} events · ${f.properties.art} articles (24h)</small>`, click: (f) => inspectCluster(clusters[f.properties.i]) });
  registerInteractive('cyber', { tip: (f) => `<b>${flag(f.properties.cc)} ${esc(f.properties.name)}</b><small>${f.properties.n} ransomware victim${f.properties.n > 1 ? 's' : ''} listed recently</small>`, click: (f) => inspectRansom(ransomByCc[f.properties.i]) });
  registerInteractive('c2', { tip: (f) => `<b>${esc(f.properties.name)}</b><small>${f.properties.n} active botnet C2 server(s)</small>`, click: (f) => inspectC2(c2ByCc[f.properties.i]) });
  registerInteractive('outages', { tip: (f) => `<b>⚡ ${esc(f.properties.name)}</b><small>Internet disruption signal · ${f.properties.sev}</small>`, click: (f) => inspectOutage(outages[f.properties.i]) });

  bus.on('static', renderTheaters);
  bus.on('data:hazards', (d) => {
    hazards = d.items || [];
    map.getSource('hazards').setData(fc(hazards.map((h, i) => pt(h.lon, h.lat, { i, title: h.title, src: h.src, sev: h.sev, time: h.time, r: SEV_R[h.sev] || 4, color: (HAZARD_STYLE[h.kind] || HAZARD_STYLE.hazard).color, sevColor: SEV_COLOR[h.sev], code: (HAZARD_STYLE[h.kind] || HAZARD_STYLE.hazard).code }))));
    map.getSource('nws').setData(d.polygons || fc([]));
  });
  bus.on('data:conflict', (d) => {
    clusters = d.clusters || [];
    map.getSource('conflict').setData(fc(clusters.map((c, i) => pt(c[0], c[1], { i, root: c[2], n: c[3], art: c[4], place: c[6], w: Math.log2(1 + c[4]) }))));
  });
  bus.on('data:cyber', renderCyber);
}

function renderTheaters() {
  theaters = store.static.theaters?.theaters || [];
  map.getSource('theaters').setData(fc(theaters.map((t, i) => ({ type: 'Feature', properties: { i, name: t.name, level: t.level, parties: t.parties, color: THEATER_COLOR[t.level] }, geometry: { type: 'Polygon', coordinates: [circlePolygon(t.lon, t.lat, t.radiusKm)] } }))));
  map.getSource('theater-centers').setData(fc(theaters.map((t, i) => pt(t.lon, t.lat, { i, name: t.name, level: t.level, color: THEATER_COLOR[t.level] }))));
}

function renderCyber(d) {
  const idx = store.static['country-index'] || {};
  const group = (list, key) => {
    const m = new Map();
    for (const x of list) {
      const cc = (x[key] || '').toUpperCase();
      if (!idx[cc]) continue;
      if (!m.has(cc)) m.set(cc, { cc, name: idx[cc].name, lon: idx[cc].lon, lat: idx[cc].lat, items: [] });
      m.get(cc).items.push(x);
    }
    return [...m.values()].sort((a, b) => b.items.length - a.items.length);
  };
  ransomByCc = group(d.ransomware || [], 'country');
  c2ByCc = group(d.c2 || [], 'country');
  outages = (d.outages || []).filter((o) => idx[o.cc] && o.sev !== 'low').map((o) => ({ ...o, lon: idx[o.cc].lon, lat: idx[o.cc].lat }));
  map.getSource('cyber').setData(fc(ransomByCc.map((c, i) => pt(c.lon, c.lat, { i, cc: c.cc, name: c.name, n: c.items.length }))));
  map.getSource('c2').setData(fc(c2ByCc.map((c, i) => pt(c.lon, c.lat, { i, name: c.name, n: c.items.length }))));
  map.getSource('outages').setData(fc(outages.map((o, i) => pt(o.lon, o.lat, { i, name: o.name, sev: o.sev }))));
}

export function setVisible(id, on) {
  const groups = {
    hazards: ['hazards', 'hazards-pulse', 'hazards-label', 'nws-fill', 'nws-line'],
    theaters: ['theaters-fill', 'theaters-line', 'theaters-pulse', 'theaters-label'],
    conflict: ['conflict', 'conflict-heat'],
    cyber: ['cyber', 'cyber-label'],
    c2: ['c2'],
    outages: ['outages'],
  };
  showLayers(groups[id] || [], on);
}

/* ------------------------------------------------------------ inspectors */
export function inspectHazard(h) {
  if (!h) return;
  const st = HAZARD_STYLE[h.kind] || HAZARD_STYLE.hazard;
  openInspector({
    kind: `${st.label.toUpperCase()} · ${h.sev.toUpperCase()}`,
    accent: SEV_COLOR[h.sev],
    title: h.title,
    lonlat: [h.lon, h.lat],
    html: `
      ${h.detail ? `<p>${esc(String(h.detail).replace(/<[^>]+>/g, ''))}</p>` : ''}
      <dl class="kv">
        <dt>Severity</dt><dd style="color:${SEV_COLOR[h.sev]}">${h.sev.toUpperCase()}${h.level ? ` (GDACS ${esc(h.level)})` : ''}</dd>
        ${h.mag ? `<dt>Magnitude</dt><dd>M ${h.mag.toFixed(1)}${h.depth != null ? ` · depth ${Math.round(h.depth)} km` : ''}</dd>` : ''}
        ${h.tsunami ? `<dt>Tsunami</dt><dd style="color:#ff8a9e">Tsunami flag raised by USGS</dd>` : ''}
        ${h.country ? `<dt>Country</dt><dd>${esc(h.country)}</dd>` : ''}
        <dt>Time</dt><dd>${fmtTime(h.time)} · ${timeAgo(h.time)}</dd>
        ${h.to ? `<dt>Until</dt><dd>${fmtTime(h.to)}</dd>` : ''}
        <dt>Location</dt><dd>${h.lat.toFixed(2)}, ${h.lon.toFixed(2)}</dd>
        <dt>Source</dt><dd>${esc(h.src)}</dd>
      </dl>
      ${safeUrl(h.url) ? `<div class="insp-links"><a class="btn" href="${esc(safeUrl(h.url))}" target="_blank" rel="noopener">Official report ↗</a></div>` : ''}`,
  });
}

export function inspectTheater(t) {
  if (!t) return;
  const nearby = clusters.filter((c) => Math.hypot(c[0] - t.lon, (c[1] - t.lat) * 1.2) < t.radiusKm / 90);
  const ev = nearby.reduce((a, c) => a + c[3], 0);
  const top = nearby.slice(0, 6);
  openInspector({
    kind: `CONFLICT THEATRE · ${t.level.toUpperCase()}`,
    accent: THEATER_COLOR[t.level],
    title: t.name,
    lonlat: [t.lon, t.lat],
    zoom: t.radiusKm > 500 ? 4 : 5,
    html: `
      <p>${esc(t.summary)}</p>
      <dl class="kv">
        <dt>Parties</dt><dd>${esc(t.parties)}</dd>
        <dt>Assessment</dt><dd style="color:${THEATER_COLOR[t.level]}">${t.level.toUpperCase()} — ${esc(store.static.theaters?.levels?.[t.level] || '')}</dd>
        <dt>Media events 24h</dt><dd>${ev ? ev.toLocaleString() + ' GDELT-coded events in area' : 'No GDELT data loaded'}</dd>
      </dl>
      ${top.length ? `<h4>MOST-REPORTED LOCATIONS</h4><ul class="list-mini">${top.map((c) => `<li>${esc(c[6])}<small>${CAMEO_ROOT[c[2]]?.label} · ${c[3]} events · ${c[4]} articles</small></li>`).join('')}</ul>` : ''}
      <p class="muted" style="font-size:11px">Theatre assessments are curated in data/static/theaters.json (last reviewed ${esc(store.static.theaters?.updated || '')}).</p>`,
  });
}

export function inspectCluster(c) {
  if (!c) return;
  const [lon, lat, root, n, art, gold, place, last, urls, actors, code] = c;
  openInspector({
    kind: 'CONFLICT EVENT CLUSTER · 24H',
    accent: CAMEO_ROOT[root]?.color,
    title: `${CAMEO_ROOT[root]?.label} — ${place}`,
    lonlat: [lon, lat],
    html: `
      <dl class="kv">
        <dt>Events (24h)</dt><dd>${n}</dd>
        <dt>Articles</dt><dd>${art}</dd>
        <dt>CAMEO code</dt><dd>${esc(code)} (root ${esc(root)})</dd>
        <dt>Goldstein (min)</dt><dd>${gold} <span class="muted">(−10 = most conflictual)</span></dd>
        ${actors?.length ? `<dt>Actors</dt><dd>${actors.map(esc).join(', ')}</dd>` : ''}
        <dt>Last reported</dt><dd>${timeAgo(last)}</dd>
      </dl>
      ${urls?.length ? `<h4>SOURCE ARTICLES</h4><ul class="list-mini">${urls.filter(safeUrl).map((u) => `<li><a href="${esc(safeUrl(u))}" target="_blank" rel="noopener">${esc(new URL(u).hostname.replace(/^www\./, ''))}</a><small>${esc(u.slice(0, 90))}…</small></li>`).join('')}</ul>` : ''}
      <p class="muted" style="font-size:11px">Machine-coded from worldwide news by the GDELT Project. Locations and event types are automated and unverified.</p>`,
  });
}

export function inspectRansom(c) {
  if (!c) return;
  openInspector({
    kind: 'CYBER · RANSOMWARE LEAK-SITE POSTINGS',
    accent: COLORS.cyber,
    title: `${flag(c.cc)} ${c.name}`,
    lonlat: [c.lon, c.lat],
    zoom: 3.5,
    html: `
      <p>${c.items.length} organisation${c.items.length > 1 ? 's' : ''} in ${esc(c.name)} recently listed on ransomware group leak sites.</p>
      <ul class="list-mini">${c.items.slice(0, 40).map((v) => `<li><b>${esc(v.victim)}</b><small>${esc(v.group)}${v.sector ? ' · ' + esc(v.sector) : ''} · ${timeAgo(v.time)}</small></li>`).join('')}</ul>
      <div class="insp-links"><a class="btn" href="https://www.ransomware.live/" target="_blank" rel="noopener">ransomware.live ↗</a></div>
      <p class="muted" style="font-size:11px">Claims made by criminal groups; not independently verified.</p>`,
  });
}

function inspectC2(c) {
  if (!c) return;
  openInspector({
    kind: 'CYBER · BOTNET COMMAND & CONTROL',
    accent: COLORS.c2,
    title: c.name,
    lonlat: [c.lon, c.lat],
    zoom: 3.5,
    html: `
      <ul class="list-mini">${c.items.slice(0, 40).map((x) => `<li class="mono">${esc(x.ip)}:${x.port}<small>${esc(x.malware)} · ${esc(x.asn || '')} · ${esc(x.status)} · last online ${esc(x.lastOnline || '')}</small></li>`).join('')}</ul>
      <div class="insp-links"><a class="btn" href="https://feodotracker.abuse.ch/" target="_blank" rel="noopener">Feodo Tracker ↗</a></div>`,
  });
}

export function inspectOutage(o) {
  if (!o) return;
  openInspector({
    kind: 'INTERNET OUTAGE SIGNAL',
    accent: COLORS.outages,
    title: `${flag(o.cc)} ${o.name}`,
    lonlat: [o.lon, o.lat],
    zoom: 3.5,
    html: `
      <dl class="kv">
        <dt>Severity</dt><dd>${o.sev.toUpperCase()} (score ${Math.round(o.score).toLocaleString()})</dd>
        <dt>Started</dt><dd>${fmtTime(o.start * 1000)} · ${timeAgo(o.start * 1000)}</dd>
        <dt>Signals</dt><dd>${o.sources.map(esc).join(', ')}</dd>
      </dl>
      <div class="insp-links"><a class="btn" href="https://ioda.inetintel.cc.gatech.edu/country/${esc(o.cc)}" target="_blank" rel="noopener">IODA dashboard ↗</a></div>
      <p class="muted" style="font-size:11px">IODA detects outages from BGP routing, active probing and darknet traffic. Signals can reflect shutdowns, power cuts, cable cuts or measurement noise.</p>`,
  });
}

export const getHazards = () => hazards;
export const getTheaters = () => theaters;
