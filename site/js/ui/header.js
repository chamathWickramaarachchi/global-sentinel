// Top bar (clocks, headline stats, activity index, data status) and the market ticker.
import { CLOCKS, COLORS, SEV_COLOR } from '../config.js';
import { $, esc, fmtNum, fmtPrice, fmtPct, sparkSvg, timeAgo, bus } from '../util.js';
import { store } from '../data.js';

const stats = { aircraft: null, ships: null, sats: null, alerts: null, conflict: null, ransom: null, cams: null };

export function initHeader() {
  // clocks
  const clocks = $('#clocks');
  clocks.innerHTML = CLOCKS.map((c) => `<div class="clock ${c.cls || ''}" data-tz="${c.tz}"><span>${c.label}</span><b>--:--</b></div>`).join('');
  const tickClocks = () => {
    const now = new Date();
    clocks.querySelectorAll('.clock').forEach((el) => {
      const tz = el.dataset.tz;
      const hh = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
      el.querySelector('b').textContent = now.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: tz === 'UTC' ? '2-digit' : undefined, hour12: false });
      if (tz !== 'UTC') el.classList.toggle('night', hh < 6 || hh >= 20);
    });
  };
  tickClocks();
  setInterval(tickClocks, 1000);

  bus.on('traffic:counts', (c) => { stats.aircraft = c.aircraft + c.military; stats.ships = c.ships; renderStats(); });
  bus.on('sats:counts', (c) => { stats.sats = c.sats + (c.starlink || 0); renderStats(); });
  bus.on('data:hazards', (d) => { stats.alerts = (d.items || []).filter((h) => h.sev === 'critical' || h.sev === 'high').length; renderStats(); updateIndex(); });
  bus.on('data:conflict', (d) => { stats.conflict = d.events ?? null; renderStats(); updateIndex(); });
  bus.on('data:cyber', (d) => { stats.ransom = (d.ransomware || []).length || null; renderStats(); updateIndex(); });
  bus.on('data:cams', (d) => { stats.cams = (d.cams || []).length; renderStats(); });
  bus.on('data:markets', () => { renderTicker(); updateIndex(); });
  bus.on('data:aircraft', updateIndex);
  bus.on('static', () => { renderTicker(); updateIndex(); });
  bus.on('meta', renderStatus);
  bus.on('meta-error', () => { $('#status').className = 'status error'; $('#status-text').textContent = 'CONNECTION LOST'; });
  setInterval(() => store.meta && renderStatus(store.meta), 15_000);
  renderStats();
}

function renderStats() {
  const def = [
    ['aircraft', 'Aircraft', COLORS.aircraft],
    ['ships', 'Vessels', COLORS.ships],
    ['alerts', 'Major alerts', SEV_COLOR.high],
    ['conflict', 'Conflict 24h', COLORS.conflict],
    ['ransom', 'Ransomware', COLORS.cyber],
    ['sats', 'Satellites', COLORS.sats],
    ['cams', 'Cameras', COLORS.cams],
  ];
  $('#stats').innerHTML = def.map(([k, label, color]) => `<div class="stat"><div class="v"><i style="color:${color}"></i>${stats[k] == null ? '—' : fmtNum(stats[k])}</div><div class="k">${label}</div></div>`).join('');
}

function renderStatus(meta) {
  const el = $('#status');
  const sub = $('#status-sub');
  if (meta.direct) {
    el.className = 'status';
    $('#status-text').textContent = 'DIRECT MODE';
    sub.textContent = 'scheduled job not run yet';
    el.title = 'Showing feeds the browser can reach directly. Air traffic, markets and conflict events appear after the GitHub Actions data job runs.';
    return;
  }
  const age = Date.now() - Date.parse(meta.generated);
  const interval = (meta.intervalMin || 5) * 60000;
  // GitHub can delay scheduled runs by several minutes at busy times, so allow some slack
  const stale = age > Math.max(interval * 3, 20 * 60000);
  el.className = 'status ' + (stale ? 'error' : 'live');
  $('#status-text').textContent = stale ? 'DATA DELAYED' : 'LIVE';
  sub.textContent = `updated ${timeAgo(meta.generated)}`;
  const failed = Object.entries(meta.sources || {}).filter(([, s]) => !s.ok).map(([k]) => k);
  el.title = `New snapshot every ${meta.intervalMin || 5} min · last ${meta.generated}${failed.length ? '\nUnavailable / stale: ' + failed.join(', ') : '\nAll feeds OK'}`;
}

/* ----------------------------------------------------- activity index */
const LEVELS = [
  [80, 'SEVERE', '#ff1f4b'],
  [65, 'HIGH', '#ff6d00'],
  [50, 'ELEVATED', '#ffc400'],
  [35, 'GUARDED', '#40c4ff'],
  [0, 'LOW', '#00e676'],
];

function updateIndex() {
  const parts = [];
  const hz = store.hazards?.items || [];
  const crit = hz.filter((h) => h.sev === 'critical').length;
  const high = hz.filter((h) => h.sev === 'high').length;
  parts.push(['Natural hazards', Math.min(15, crit * 4 + high * 1.2), `${crit} critical · ${high} high`]);

  const th = store.static.theaters?.theaters || [];
  const W = { critical: 5, high: 2, elevated: 0.8, watch: 0.3 };
  parts.push(['Active wars & flashpoints', Math.min(20, th.reduce((a, t) => a + (W[t.level] || 0), 0) * 0.5), `${th.filter((t) => t.level === 'critical').length} critical theatres`]);

  const clusters = store.conflict?.clusters || [];
  const violent = clusters.filter((c) => c[2] === '19' || c[2] === '20').reduce((a, c) => a + c[3], 0);
  parts.push(['Armed-violence reporting', clusters.length ? Math.min(20, Math.sqrt(violent) / 4) : 0, clusters.length ? `${fmtNum(violent)} fight / mass-violence events 24h` : 'no data']);

  const cy = store.cyber || {};
  const rw24 = (cy.ransomware || []).filter((v) => Date.now() - Date.parse(v.time) < 864e5).length;
  const outages = (cy.outages || []).filter((o) => o.sev !== 'low').length;
  parts.push(['Cyber & internet', Math.min(15, rw24 * 0.25 + outages * 1.5), `${rw24} ransomware claims 24h · ${outages} outages`]);

  const emg = store.aircraft?.emergencies || [];
  parts.push(['Aviation emergencies', Math.min(8, emg.filter((e) => e.squawk !== '7600').length * 3 + emg.length), `${emg.length} active squawks`]);

  const vix = store.markets?.quotes?.['^VIX']?.price;
  parts.push(['Market stress (VIX)', vix ? Math.min(12, Math.max(0, vix - 12) * 0.6) : 0, vix ? `VIX ${vix.toFixed(1)}` : 'no data']);

  const score = Math.round(Math.min(100, 10 + parts.reduce((a, p) => a + p[1], 0)));
  const [, label, color] = LEVELS.find(([min]) => score >= min);
  $('#threat-num').textContent = score;
  $('#threat-level').textContent = label;
  $('#threat-level').style.color = color;
  const arc = $('#threat-arc');
  arc.style.strokeDasharray = `${score} 100`;
  arc.style.stroke = color;
  arc.style.color = color;
  $('#threat-pop').innerHTML = `
    <div style="font:700 11px var(--display);letter-spacing:.18em;color:var(--cyan);margin-bottom:6px">COMPOSITE ACTIVITY INDEX · ${score}/100</div>
    ${parts.map(([k, v, d]) => `<div class="row"><span>${k}<br><small class="muted">${esc(d)}</small></span><b>+${v.toFixed(1)}</b></div>`).join('')}
    <div class="row"><span>Baseline</span><b>+10.0</b></div>
    <p>A heuristic summary of how much is happening across the live feeds. It is not an official threat level or a forecast.</p>`;
}

/* ---------------------------------------------------------------- ticker */
function renderTicker() {
  const list = store.static.exchanges?.ticker || [];
  const q = store.markets?.quotes || {};
  const cells = list.map((t) => {
    const x = q[t.sym];
    if (!x) return '';
    const cls = x.pct >= 0 ? 'up' : 'down';
    return `<span class="tk" title="${esc(x.name)} · ${timeAgo(x.time)}"><span class="s">${esc(t.label)}</span><span class="p">${fmtPrice(x.price)}</span><span class="${cls}">${x.pct >= 0 ? '▲' : '▼'} ${fmtPct(x.pct)}</span>${sparkSvg(x.spark)}</span>`;
  }).join('');
  const inner = $('#ticker-inner');
  if (!cells) {
    inner.innerHTML = `<span class="tk"><span class="s">MARKET DATA</span><span class="muted">${store.mode === 'direct' ? 'available after the scheduled data job runs' : 'loading…'}</span></span>`;
    inner.style.animation = 'none';
    return;
  }
  inner.style.animation = '';
  inner.innerHTML = cells + cells; // duplicated for a seamless loop
  inner.style.animationDuration = Math.max(40, list.length * 5) + 's';
}
