// Public cameras (clustered). Click a camera to open its live view.
import { map, fc, pt, registerInteractive, showLayers, flyTo } from '../map.js';
import { COLORS, CAM_SOURCES, FONT_BOLD } from '../config.js';
import { bus, esc, safeUrl } from '../util.js';
import { openInspector, onInspectorClose } from '../ui/inspector.js';

let cams = [];
let refreshTimer = null;
let hls = null;

export function init() {
  map.addSource('cams', { type: 'geojson', data: fc([]), cluster: true, clusterRadius: 38, clusterMaxZoom: 11 });
  map.addLayer({ id: 'cams-cluster', type: 'circle', source: 'cams', filter: ['has', 'point_count'], layout: { visibility: 'none' }, paint: { 'circle-color': 'rgba(0,229,255,0.16)', 'circle-stroke-color': COLORS.cams, 'circle-stroke-width': 1.3, 'circle-radius': ['step', ['get', 'point_count'], 11, 20, 15, 100, 20, 500, 26] } });
  map.addLayer({ id: 'cams-count', type: 'symbol', source: 'cams', filter: ['has', 'point_count'], layout: { visibility: 'none', 'text-field': ['get', 'point_count_abbreviated'], 'text-font': FONT_BOLD, 'text-size': 10, 'text-allow-overlap': true }, paint: { 'text-color': '#b2ebf2' } });
  map.addLayer({
    id: 'cams', type: 'symbol', source: 'cams', filter: ['!', ['has', 'point_count']],
    layout: { visibility: 'none', 'icon-image': 'camera', 'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.5, 10, 0.8], 'icon-allow-overlap': true },
    paint: { 'icon-color': ['case', ['get', 'live'], '#00e676', ['==', ['get', 'src'], 'windy'], '#b2ebf2', COLORS.cams] },
  });
  registerInteractive('cams-cluster', {
    tip: (f) => `<b>${f.properties.point_count} cameras</b><small>Click to zoom in</small>`,
    click: async (f) => {
      const z = await map.getSource('cams').getClusterExpansionZoom(f.properties.cluster_id);
      flyTo(f.geometry.coordinates[0], f.geometry.coordinates[1], Math.min(z + 0.5, 14));
    },
  });
  registerInteractive('cams', {
    tip: (f) => `<b>${esc(f.properties.name)}</b><small>${esc(CAM_SOURCES[f.properties.src]?.label || f.properties.src)}${f.properties.live ? ' · LIVE VIDEO' : ''}</small>`,
    click: (f) => openCam(cams[f.properties.i]),
  });
  onInspectorClose(stopMedia);
  bus.on('data:cams', (d) => {
    cams = d.cams || [];
    map.getSource('cams').setData(fc(cams.map((c, i) => pt(c[2], c[3], { i, src: c[1], name: c[4], live: !!c[7] }))));
  });
}

export function setVisible(id, on) {
  showLayers(['cams', 'cams-cluster', 'cams-count'], on);
}

function stopMedia() {
  clearInterval(refreshTimer);
  refreshTimer = null;
  if (hls) { try { hls.destroy(); } catch {} hls = null; }
}

async function loadHls() {
  if (window.Hls) return window.Hls;
  await new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'vendor/hls.min.js';
    s.onload = res;
    s.onerror = rej;
    document.head.appendChild(s);
  });
  return window.Hls;
}

export function openCam(c) {
  if (!c) return;
  stopMedia();
  const [id, src, lon, lat, name, img, video, hlsUrl, player, link] = c;
  const srcInfo = CAM_SOURCES[src] || { label: src };
  let media;
  if (hlsUrl) media = `<div class="media"><video id="cam-video" muted autoplay playsinline controls></video><span class="live-badge">● LIVE</span></div>`;
  else if (video) media = `<div class="media"><video id="cam-video" src="${esc(safeUrl(video))}" muted autoplay loop playsinline poster="${esc(safeUrl(img))}"></video><span class="live-badge img">RECENT CLIP</span></div>`;
  else if (player) media = `<div class="media"><iframe src="${esc(safeUrl(player))}" allow="autoplay; fullscreen" loading="lazy" referrerpolicy="no-referrer"></iframe></div>`;
  else if (img) media = `<div class="media"><img id="cam-img" src="${esc(safeUrl(img))}" alt="${esc(name)}" referrerpolicy="no-referrer"/><span class="live-badge img">SNAPSHOT · AUTO-REFRESH</span></div>`;
  else media = '<div class="media"><div class="media-msg">No image available</div></div>';

  openInspector({
    kind: 'PUBLIC CAMERA · ' + srcInfo.label.toUpperCase(),
    accent: hlsUrl ? '#00e676' : COLORS.cams,
    title: name,
    lonlat: [lon, lat],
    zoom: 12,
    html: `
      ${media}
      <dl class="kv" style="margin-top:10px">
        <dt>Operator</dt><dd>${esc(srcInfo.label)}</dd>
        <dt>Feed</dt><dd>${hlsUrl ? 'Live video stream' : video ? 'Short recent clip (updates every few minutes)' : player ? 'Webcam player (Windy.com)' : 'Still image, refreshed every 30 s'}</dd>
        <dt>Location</dt><dd>${lat.toFixed(4)}, ${lon.toFixed(4)}</dd>
      </dl>
      <div class="insp-links">
        ${safeUrl(link) ? `<a class="btn" href="${esc(safeUrl(link))}" target="_blank" rel="noopener">${src === 'windy' ? 'View on Windy.com' : 'Operator site'} ↗</a>` : ''}
        ${img && !player ? `<a class="btn" href="${esc(safeUrl(img))}" target="_blank" rel="noopener">Open image ↗</a>` : ''}
      </div>
      ${src === 'windy' ? '<p class="muted" style="font-size:11px">Webcam provided by <a href="https://www.windy.com/" target="_blank" rel="noopener">windy.com</a>.</p>' : ''}
      <p class="muted" style="font-size:11px">Cameras are published openly by their operators (transport agencies and webcam networks). Images are fetched directly from the operator.</p>`,
  });

  const v = document.getElementById('cam-video');
  if (hlsUrl && v) {
    if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = hlsUrl;
    } else {
      loadHls().then((Hls) => {
        if (!Hls?.isSupported()) { v.outerHTML = '<div class="media-msg">This browser cannot play the live stream.</div>'; return; }
        hls = new Hls({ lowLatencyMode: true, maxBufferLength: 10 });
        hls.loadSource(hlsUrl);
        hls.attachMedia(v);
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal && img) { stopMedia(); v.parentElement.innerHTML = `<img src="${esc(safeUrl(img))}" alt=""/><span class="live-badge img">STREAM OFFLINE · SNAPSHOT</span>`; }
        });
      }).catch(() => {});
    }
  }
  const im = document.getElementById('cam-img');
  if (im) {
    im.onerror = () => { im.replaceWith(Object.assign(document.createElement('div'), { className: 'media-msg', textContent: 'Image currently unavailable from the operator.' })); };
    refreshTimer = setInterval(() => {
      const u = new URL(img);
      u.searchParams.set('_t', Date.now());
      im.src = u.href;
    }, 30_000);
  }
}

export const getCams = () => cams;
