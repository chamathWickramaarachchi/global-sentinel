// Map creation, basemaps, projection, day/night terminator, auto-rotation and
// a tiny registry for hover tooltips / click handlers shared by all layers.
import { buildStyle } from './config.js';
import { registerIcons } from './icons.js';
import { fromMap } from './ui/inspector.js';

/* global maplibregl */
export let map;
const interactive = []; // { layer, tip(feature) -> html, click(feature, e) }
let rotating = true;
let userBusy = false;
let resumeTimer;

// Size the globe to the free space between the side panels.
function initialZoom() {
  const w = window.innerWidth < 820 ? window.innerWidth : window.innerWidth - 680;
  const target = Math.min(window.innerHeight * 0.66, w * 0.92);
  return Math.max(0.8, Math.min(2.6, Math.log2((target * Math.PI) / 512)));
}

export function createMap() {
  map = new maplibregl.Map({
    container: 'map',
    style: buildStyle('globe'),
    center: [55, 22],
    zoom: initialZoom(),
    minZoom: 0.6,
    maxZoom: 18,
    attributionControl: { compact: true },
    maxPitch: 60,
    renderWorldCopies: false,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  // rotation pauses while the user interacts
  const busy = () => {
    userBusy = true;
    clearTimeout(resumeTimer);
  };
  const idle = () => {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => { userBusy = false; spin(); }, 8000);
  };
  map.on('mousedown', busy);
  map.on('touchstart', busy);
  map.on('wheel', () => { busy(); idle(); });
  map.on('mouseup', idle);
  map.on('touchend', idle);
  map.on('dragend', idle);
  map.on('moveend', () => spin());

  return new Promise((resolve) => {
    map.on('load', () => {
      registerIcons(map);
      initTerminator();
      wireInteraction();
      resolve(map);
      setTimeout(spin, 1500);
    });
  });
}

/* ---------------------------------------------------------------- basemaps */
export function setBasemap(name) {
  const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  vis('base-dark', name === 'dark');
  vis('base-sat', name === 'sat');
  vis('base-night', name === 'night');
  vis('base-labels', name !== 'night');
  if (map.getLayer('night-fill')) map.setPaintProperty('night-fill', 'fill-opacity', name === 'night' ? 0 : 0.32);
  if (map.getLayer('night-deep')) map.setPaintProperty('night-deep', 'fill-opacity', name === 'night' ? 0 : 0.22);
}

export function setProjection(type) {
  map.setProjection({ type });
  if (type === 'mercator' && map.getZoom() < 1.4) map.easeTo({ zoom: 1.4 });
  updateTerminator();
}

export function setRotate(on) {
  rotating = on;
  if (on) spin();
  else map.stop();
}

function spin() {
  if (!rotating || userBusy || !map || map.getZoom() > 3.2 || document.hidden) return;
  if (map.getProjection?.()?.type === 'mercator') return;
  if (map.isMoving()) return;
  const c = map.getCenter();
  c.lng -= 4; // degrees per 2.5 s
  map.easeTo({ center: c, duration: 2500, easing: (n) => n, essential: false });
}
document.addEventListener('visibilitychange', () => !document.hidden && spin());

export function stopRotation() {
  userBusy = true;
  map.stop();
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => { userBusy = false; spin(); }, 20000);
}

export function flyTo(lon, lat, zoom = 5) {
  stopRotation();
  map.flyTo({ center: [lon, lat], zoom: Math.max(zoom, map.getZoom() > zoom ? map.getZoom() : zoom), speed: 1.4, curve: 1.5, essential: true });
}

/* ------------------------------------------------------------ day / night */
function sunPosition(date) {
  const rad = Math.PI / 180;
  const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / rad;
  const dec = Math.asin(Math.sin(e) * Math.sin(L)) / rad;
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  let lon = ra - gmst * 15;
  lon = ((lon + 540) % 360) - 180;
  return { lat: dec, lon };
}

// Polygon of everything where the sun is below `alt` degrees.
function nightPolygon(alt, date = new Date()) {
  const { lat: dec, lon: sunLon } = sunPosition(date);
  const rad = Math.PI / 180;
  const A = Math.sin(dec * rad);
  const pole = dec > 0 ? -89.9 : 89.9;
  const ring = [];
  for (let lon = -180; lon <= 180; lon += 2) {
    const H = (lon - sunLon) * rad;
    const B = Math.cos(dec * rad) * Math.cos(H);
    const R = Math.hypot(A, B);
    const s = Math.max(-1, Math.min(1, Math.sin(alt * rad) / R));
    const lat = (Math.asin(s) - Math.atan2(B, A)) / rad;
    ring.push([lon, Math.max(-89.9, Math.min(89.9, lat))]);
  }
  ring.push([180, pole], [-180, pole], ring[0]);
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

function initTerminator() {
  map.addSource('terminator', { type: 'geojson', data: nightPolygon(0) });
  map.addSource('terminator-deep', { type: 'geojson', data: nightPolygon(-12) });
  map.addLayer({ id: 'night-fill', type: 'fill', source: 'terminator', paint: { 'fill-color': '#000814', 'fill-opacity': 0.32, 'fill-antialias': false } }, 'base-labels');
  map.addLayer({ id: 'night-deep', type: 'fill', source: 'terminator-deep', paint: { 'fill-color': '#00030a', 'fill-opacity': 0.22, 'fill-antialias': false } }, 'base-labels');
  setInterval(updateTerminator, 60_000);
}

export function updateTerminator() {
  if (!map.getSource('terminator')) return;
  map.getSource('terminator').setData(nightPolygon(0));
  map.getSource('terminator-deep').setData(nightPolygon(-12));
}

export function setNight(on) {
  for (const id of ['night-fill', 'night-deep']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}

export { sunPosition };

/* ------------------------------------------------------- hover + click */
export function registerInteractive(layer, { tip, click }) {
  interactive.push({ layer, tip, click });
}

function wireInteraction() {
  const tipEl = document.getElementById('hover-tip');
  let raf = 0;
  map.on('mousemove', (e) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const layers = interactive.map((x) => x.layer).filter((id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
      const f = layers.length ? map.queryRenderedFeatures(e.point, { layers })[0] : null;
      const entry = f && interactive.find((x) => x.layer === f.layer.id);
      if (entry?.tip) {
        const html = entry.tip(f);
        if (html) {
          tipEl.innerHTML = html;
          tipEl.style.display = 'block';
          const x = Math.min(e.originalEvent.clientX + 14, window.innerWidth - tipEl.offsetWidth - 8);
          const y = Math.min(e.originalEvent.clientY + 14, window.innerHeight - tipEl.offsetHeight - 8);
          tipEl.style.left = x + 'px';
          tipEl.style.top = y + 'px';
          map.getCanvas().style.cursor = 'pointer';
          return;
        }
      }
      tipEl.style.display = 'none';
      map.getCanvas().style.cursor = '';
    });
  });
  map.on('mouseout', () => { tipEl.style.display = 'none'; });
  map.on('click', (e) => {
    const layers = interactive.map((x) => x.layer).filter((id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    const pad = 4;
    const box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
    const f = layers.length ? map.queryRenderedFeatures(box, { layers })[0] : null;
    if (!f) return;
    const entry = interactive.find((x) => x.layer === f.layer.id);
    stopRotation();
    fromMap(() => entry?.click?.(f, e));
  });
}

/** Set the visibility of several MapLibre layers at once. */
export function showLayers(ids, on) {
  for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}

export function setGeo(sourceId, data) {
  const s = map.getSource(sourceId);
  if (s) s.setData(data);
}

export const fc = (features) => ({ type: 'FeatureCollection', features });
export const pt = (lon, lat, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [lon, lat] } });
