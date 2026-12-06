// Floating "intel card" that shows details for whatever was clicked.
import { esc } from '../util.js';

const closeHandlers = new Set();
let current = null;
let flyFn = null;
let fromMapClick = false;

/** Run a map-click handler: the user is already looking at the spot, so don't fly. */
export function fromMap(fn) {
  fromMapClick = true;
  try { return fn(); } finally { fromMapClick = false; }
}

export function setFly(fn) { flyFn = fn; }
export function onInspectorClose(fn) { closeHandlers.add(fn); }

export function openInspector({ kind, title, html, accent = '#00e5ff', lonlat, zoom, fly = true }) {
  const el = document.getElementById('inspector');
  closeHandlers.forEach((fn) => fn('replace'));
  el.innerHTML = `
    <div class="insp-head" style="--accent:${accent}">
      <div>
        <div class="kind">${esc(kind)}</div>
        <h3>${esc(title)}</h3>
      </div>
      ${lonlat ? '<button class="icon-btn" data-act="locate" title="Fly to" aria-label="Fly to location">⌖</button>' : ''}
      <button class="icon-btn close" data-act="close" aria-label="Close">✕</button>
    </div>
    <div class="insp-body">${html}</div>`;
  el.style.borderColor = accent + '99';
  el.classList.remove('hidden');
  el.scrollTop = 0;
  current = { lonlat, zoom };
  el.querySelector('[data-act=close]').onclick = closeInspector;
  const loc = el.querySelector('[data-act=locate]');
  if (loc) loc.onclick = () => flyFn?.(lonlat[0], lonlat[1], zoom || 6);
  if (fly && !fromMapClick && lonlat && flyFn && !isVisible(lonlat)) flyFn(lonlat[0], lonlat[1], zoom ? Math.min(zoom, 5) : 4);
}

let visCheck = () => true;
export function setVisibilityCheck(fn) { visCheck = fn; }
const isVisible = (ll) => visCheck(ll);

export function closeInspector() {
  document.getElementById('inspector').classList.add('hidden');
  current = null;
  closeHandlers.forEach((fn) => fn('close'));
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current) closeInspector();
});
