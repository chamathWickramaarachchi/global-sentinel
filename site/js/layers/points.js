// Strategic reference points: bases, chokepoints, nuclear sites, airports, ports, capitals.
import { map, fc, pt, registerInteractive, showLayers } from '../map.js';
import { COLORS, BLOC_COLOR, BLOC_LABEL, FONT_BOLD, FONT_REG } from '../config.js';
import { bus, esc, fmtCompact, flag } from '../util.js';
import { store } from '../data.js';
import { openInspector } from '../ui/inspector.js';

const D = {};

function addPointLayer(id, { icon, color, size = 0.6, labelZoom = 4, textColor, minzoom = 0 }) {
  map.addSource(id, { type: 'geojson', data: fc([]) });
  map.addLayer({
    id, type: 'symbol', source: id, minzoom,
    layout: {
      visibility: 'none',
      'icon-image': icon,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 1, size * 0.65, 5, size, 9, size * 1.4],
      'icon-allow-overlap': true,
      'text-field': ['step', ['zoom'], '', labelZoom, ['get', 'name']],
      'text-font': FONT_BOLD,
      'text-size': 10,
      'text-offset': [0, 1.3],
      'text-anchor': 'top',
      'text-optional': true,
      'text-max-width': 10,
    },
    paint: { 'icon-color': color, 'text-color': textColor || '#cfd8dc', 'text-halo-color': '#02060c', 'text-halo-width': 1.3 },
  });
}

export function init() {
  addPointLayer('ports', { icon: 'square', color: COLORS.ports, size: 0.42, labelZoom: 5, textColor: '#b2dfdb' });
  addPointLayer('airports', { icon: 'plane', color: COLORS.airports, size: 0.42, labelZoom: 5, textColor: '#bbdefb' });
  addPointLayer('nuclear', { icon: 'trefoil', color: COLORS.nuclear, size: 0.6, labelZoom: 4.5, textColor: '#f4ff81' });
  addPointLayer('chokepoints', { icon: 'diamond', color: COLORS.chokepoints, size: 0.62, labelZoom: 2.3, textColor: '#ffe57f' });
  addPointLayer('bases', { icon: 'shield', color: ['get', 'color'], size: 0.6, labelZoom: 4.5, textColor: '#ffccbc' });

  // capitals: small dot + label
  map.addSource('capitals', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'capitals', type: 'circle', source: 'capitals', layout: { visibility: 'none' }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 1.6, 6, 3.5], 'circle-color': '#fff', 'circle-stroke-color': '#00e5ff', 'circle-stroke-width': 1, 'circle-opacity': 0.9 } });
  map.addLayer({
    id: 'capitals-label', type: 'symbol', source: 'capitals', minzoom: 2.6,
    layout: { visibility: 'none', 'text-field': ['get', 'name'], 'text-font': FONT_REG, 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 9.5, 7, 12], 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-optional': true },
    paint: { 'text-color': '#e3f2fd', 'text-halo-color': '#02060c', 'text-halo-width': 1.3 },
  });

  const tip = (f) => `<b>${esc(f.properties.name)}</b><small>${esc(f.properties.sub || '')}</small>`;
  for (const id of ['bases', 'chokepoints', 'nuclear', 'airports', 'ports', 'capitals']) {
    registerInteractive(id, { tip, click: (f) => inspectPoint(id, D[id]?.[f.properties.i]) });
  }
  bus.on('static', render);
}

function render() {
  const s = store.static;
  D.bases = s.bases?.bases || [];
  D.chokepoints = s.chokepoints?.chokepoints || [];
  D.nuclear = s.nuclear?.sites || [];
  D.airports = s.airports?.airports || [];
  D.ports = s.ports?.ports || [];
  D.capitals = s.capitals?.capitals || [];
  map.getSource('bases').setData(fc(D.bases.map((b, i) => pt(b.lon, b.lat, { i, name: b.name, sub: `${b.operator} · ${b.type}`, color: BLOC_COLOR[b.bloc] || BLOC_COLOR.other }))));
  map.getSource('chokepoints').setData(fc(D.chokepoints.map((c, i) => pt(c.lon, c.lat, { i, name: c.name, sub: c.region }))));
  map.getSource('nuclear').setData(fc(D.nuclear.map((n, i) => pt(n.lon, n.lat, { i, name: n.name, sub: `${n.type} · ${n.country}` }))));
  map.getSource('airports').setData(fc(D.airports.map((a, i) => pt(a.lon, a.lat, { i, name: a.iata ? `${a.iata}` : a.name, sub: a.name }))));
  map.getSource('ports').setData(fc(D.ports.map((p, i) => pt(p.lon, p.lat, { i, name: p.name, sub: 'Major seaport' }))));
  map.getSource('capitals').setData(fc(D.capitals.map((c, i) => pt(c.lon, c.lat, { i, name: c.name, sub: `Capital of ${c.country}` }))));
}

export function setVisible(id, on) {
  showLayers(id === 'capitals' ? ['capitals', 'capitals-label'] : [id], on);
}

function nearbyCount(lon, lat, km, list) {
  const d = km / 111;
  return list.filter((x) => Math.abs(x.lon - lon) < d / Math.max(0.2, Math.cos((lat * Math.PI) / 180)) && Math.abs(x.lat - lat) < d).length;
}

export function inspectPoint(kind, x) {
  if (!x) return;
  const conflicts = store.conflict?.clusters?.map((c) => ({ lon: c[0], lat: c[1] })) || [];
  const shipsNear = (store.ships?.ships || []).map((s) => ({ lon: s[1], lat: s[2] }));
  if (kind === 'bases') {
    openInspector({
      kind: `MILITARY INSTALLATION · ${x.type.toUpperCase()}`, accent: BLOC_COLOR[x.bloc], title: x.name, lonlat: [x.lon, x.lat], zoom: 9,
      html: `<p>${esc(x.note || '')}</p><dl class="kv"><dt>Operator</dt><dd>${esc(x.operator)}</dd><dt>Host</dt><dd>${esc(x.host)}</dd><dt>Alignment</dt><dd style="color:${BLOC_COLOR[x.bloc]}">${BLOC_LABEL[x.bloc] || ''}</dd><dt>Coordinates</dt><dd>${x.lat.toFixed(3)}, ${x.lon.toFixed(3)} (approx.)</dd><dt>Conflict events 24h</dt><dd>${nearbyCount(x.lon, x.lat, 150, conflicts)} clusters within 150 km</dd></dl><p class="muted" style="font-size:11px">Publicly documented installation; location approximate.</p>`,
    });
  } else if (kind === 'chokepoints') {
    openInspector({
      kind: 'MARITIME CHOKEPOINT', accent: COLORS.chokepoints, title: x.name, lonlat: [x.lon, x.lat], zoom: 6,
      html: `<p>${esc(x.note)}</p><dl class="kv"><dt>Region</dt><dd>${esc(x.region)}</dd><dt>AIS vessels nearby</dt><dd>${nearbyCount(x.lon, x.lat, 120, shipsNear).toLocaleString()} within ~120 km (latest snapshot)</dd><dt>Conflict events 24h</dt><dd>${nearbyCount(x.lon, x.lat, 250, conflicts)} clusters within 250 km</dd></dl>`,
    });
  } else if (kind === 'nuclear') {
    openInspector({
      kind: `NUCLEAR SITE · ${x.type.toUpperCase()}`, accent: COLORS.nuclear, title: x.name, lonlat: [x.lon, x.lat], zoom: 8,
      html: `<p>${esc(x.note || '')}</p><dl class="kv"><dt>Country</dt><dd>${esc(x.country)}</dd><dt>Type</dt><dd>${esc(x.type)}</dd><dt>Conflict events 24h</dt><dd>${nearbyCount(x.lon, x.lat, 150, conflicts)} clusters within 150 km</dd></dl><div class="insp-links"><a class="btn" href="https://pris.iaea.org/pris/" target="_blank" rel="noopener">IAEA PRIS ↗</a></div>`,
    });
  } else if (kind === 'airports') {
    openInspector({ kind: 'MAJOR AIRPORT', accent: COLORS.airports, title: x.name, lonlat: [x.lon, x.lat], zoom: 9, html: `<dl class="kv"><dt>IATA / ICAO</dt><dd>${esc(x.iata || '—')} / ${esc(x.icao || '—')}</dd></dl>${x.icao ? `<div class="insp-links"><a class="btn" target="_blank" rel="noopener" href="https://www.flightradar24.com/airport/${esc(x.iata || x.icao)}">Live departures ↗</a></div>` : ''}` });
  } else if (kind === 'ports') {
    openInspector({ kind: 'MAJOR SEAPORT', accent: COLORS.ports, title: x.name, lonlat: [x.lon, x.lat], zoom: 9, html: `<dl class="kv"><dt>AIS vessels nearby</dt><dd>${nearbyCount(x.lon, x.lat, 40, shipsNear)} within ~40 km</dd></dl>` });
  } else if (kind === 'capitals') {
    openCountry(x.iso2, x);
  }
}

/** Country brief: aggregates every feed for one country. */
export function openCountry(iso2, capital) {
  const ci = store.static['country-index']?.[iso2];
  const name = ci?.name || capital?.country || iso2;
  const cap = capital || store.static.capitals?.capitals?.find((c) => c.iso2 === iso2);
  const ransom = (store.cyber?.ransomware || []).filter((v) => v.country === iso2);
  const c2 = (store.cyber?.c2 || []).filter((v) => v.country === iso2);
  const outage = (store.cyber?.outages || []).find((o) => o.cc === iso2);
  const lon = cap?.lon ?? ci?.lon, lat = cap?.lat ?? ci?.lat;
  const hz = (store.hazards?.items || []).filter((h) => h.country && name && h.country.includes(name)).slice(0, 6);
  const ex = (store.static.exchanges?.exchanges || []).filter((e) => Math.hypot(e.lon - lon, e.lat - lat) < 8);
  const q = store.markets?.quotes || {};
  openInspector({
    kind: 'COUNTRY BRIEF', accent: '#00e5ff', title: `${flag(iso2)} ${name}`, lonlat: [lon, lat], zoom: 4,
    html: `
      <dl class="kv">
        ${cap ? `<dt>Capital</dt><dd>${esc(cap.name)}</dd>` : ''}
        ${ci?.pop ? `<dt>Population</dt><dd>${fmtCompact(ci.pop)}</dd>` : ''}
        ${ci?.region ? `<dt>Region</dt><dd>${esc(ci.region)}</dd>` : ''}
        <dt>Ransomware</dt><dd>${ransom.length} recent leak-site victim(s)</dd>
        <dt>Botnet C2</dt><dd>${c2.length} active server(s)</dd>
        <dt>Internet</dt><dd>${outage ? `<span style="color:#ffea00">Disruption signal (${outage.sev})</span>` : 'No outage signal'}</dd>
      </dl>
      ${ex.length ? `<h4>MARKETS</h4><ul class="list-mini">${ex.map((e) => { const qq = q[e.sym]; return `<li>${esc(e.idx)} <b class="${qq?.pct >= 0 ? 'up' : 'down'}">${qq ? (qq.pct > 0 ? '+' : '') + qq.pct.toFixed(2) + '%' : '—'}</b><small>${esc(e.name)}</small></li>`; }).join('')}</ul>` : ''}
      ${hz.length ? `<h4>ACTIVE ALERTS</h4><ul class="list-mini">${hz.map((h) => `<li>${esc(h.title)}<small>${esc(h.src)} · ${h.sev}</small></li>`).join('')}</ul>` : ''}
      ${ransom.length ? `<h4>RANSOMWARE</h4><ul class="list-mini">${ransom.slice(0, 8).map((v) => `<li>${esc(v.victim)}<small>${esc(v.group)} · ${esc(v.sector || '')}</small></li>`).join('')}</ul>` : ''}`,
  });
}
