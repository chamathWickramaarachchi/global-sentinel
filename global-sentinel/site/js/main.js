// GLOBAL SENTINEL — bootstrap.
import { createMap, map, setBasemap, setProjection, setRotate, setNight, flyTo, registerInteractive, fc } from './map.js';
import { loadStatic, startPolling, store } from './data.js';
import { bus, toast, esc } from './util.js';
import * as traffic from './layers/traffic.js';
import * as threats from './layers/threats.js';
import * as sats from './layers/satellites.js';
import * as points from './layers/points.js';
import * as markets from './layers/markets.js';
import * as cams from './layers/cams.js';
import { initLayersPanel, initMapControls } from './ui/layers-panel.js';
import { initFeed } from './ui/feed.js';
import { initHeader } from './ui/header.js';
import { initSearch, buildSearchIndex } from './ui/search.js';
import { setFly, setVisibilityCheck } from './ui/inspector.js';

const bootLog = (t) => { const el = document.getElementById('boot-log'); if (el) el.textContent = t; };
const ROUTE = {
  aircraft: traffic, military: traffic, ships: traffic,
  hazards: threats, theaters: threats, conflict: threats, cyber: threats, c2: threats, outages: threats,
  sats, starlink: sats,
  bases: points, chokepoints: points, nuclear: points, airports: points, ports: points, capitals: points,
  markets, cams,
};

async function boot() {
  if (typeof maplibregl === 'undefined') {
    bootLog('Map library failed to load.');
    return;
  }
  bootLog('Initialising globe…');
  await createMap();

  // country outlines (hover highlight + click for a country brief) — bottom-most interactive layer
  map.addSource('countries', { type: 'geojson', data: fc([]), promoteId: 'iso2' });
  map.addLayer({ id: 'countries-fill', type: 'fill', source: 'countries', paint: { 'fill-color': '#00e5ff', 'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.07, 0] } }, 'base-labels');
  map.addLayer({ id: 'countries-line', type: 'line', source: 'countries', paint: { 'line-color': '#00e5ff', 'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 1.4, 0.35], 'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.9, 0.18] } }, 'base-labels');

  bootLog('Building layers…');
  threats.init();
  points.init();
  markets.init();
  cams.init();
  traffic.init();
  sats.init();
  for (const id of ['hazards-pulse', 'hazards', 'hazards-label']) map.moveLayer(id);

  let hovered = null;
  registerInteractive('countries-fill', {
    tip: (f) => {
      if (hovered !== f.id) {
        if (hovered) map.setFeatureState({ source: 'countries', id: hovered }, { hover: false });
        hovered = f.id;
        if (hovered) map.setFeatureState({ source: 'countries', id: hovered }, { hover: true });
      }
      return `<b>${esc(f.properties.name)}</b><small>Click for country brief</small>`;
    },
    click: (f) => f.properties.iso2 && points.openCountry(f.properties.iso2),
  });
  map.on('mouseout', () => { if (hovered) map.setFeatureState({ source: 'countries', id: hovered }, { hover: false }); hovered = null; });

  setFly(flyTo);
  setVisibilityCheck(([lon, lat]) => {
    const b = map.getBounds();
    return map.getZoom() > 2.2 && b.contains([lon, lat]);
  });

  initHeader();
  initFeed();
  initLayersPanel((id, on) => ROUTE[id]?.setVisible(id, on));
  initMapControls({
    onBasemap: setBasemap,
    onProjection: setProjection,
    onRotate: setRotate,
    onNight: setNight,
    onMotion: traffic.setMotion,
  });
  initSearch();
  bus.on('toast', toast);

  bootLog('Loading reference data…');
  await loadStatic();
  if (store.static.countries) map.getSource('countries').setData(store.static.countries);
  bus.emit('static', store.static);
  buildSearchIndex();

  bootLog('Connecting to live feeds…');
  bus.on('mode', (m) => m === 'direct' && toast('Direct mode: showing feeds reachable from the browser. Full data appears once the scheduled job has run.', 7000));
  startPolling().catch((e) => console.error(e));

  setTimeout(() => document.getElementById('boot').classList.add('done'), 600);

  // keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'g' || e.key === 'G') document.querySelector(`#proj-seg button:not(.on)`)?.click();
    if (e.key === 'r' || e.key === 'R') document.getElementById('opt-rotate').click();
    if (e.key === 'l' || e.key === 'L') document.body.classList.toggle('left-collapsed');
    if (e.key === 'f' || e.key === 'F') document.body.classList.toggle('right-collapsed');
  });
}

boot().catch((e) => {
  console.error(e);
  bootLog('Startup error: ' + e.message);
});
