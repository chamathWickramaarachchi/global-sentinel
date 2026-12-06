// War / escalation events from the GDELT 2.0 Event Database (15-minute updates, media-derived).
// Keeps a rolling 24-hour window in the run cache and clusters events geographically.
// CAMEO root codes used: 14 protest, 15 force posture, 17 coerce, 18 assault, 19 fight, 20 mass violence.
import { getText, getBuffer, unzip, pool } from '../lib/util.mjs';

const BASE = 'http://data.gdeltproject.org/gdeltv2/';
const KEEP_ROOTS = new Set(['14', '15', '17', '18', '19', '20']);
const WINDOW = 96; // 96 x 15 min = 24 h
const MAX_CLUSTERS = 3000;

const pad = (n) => String(n).padStart(2, '0');
const stampToMs = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14));
const msToStamp = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`; };

function parseExport(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const c = line.split('\t');
    if (c.length < 61) continue;
    const root = c[28];
    if (!KEEP_ROOTS.has(root)) continue;
    const geoType = c[51];
    if (!geoType || geoType === '1' || geoType === '2') continue; // skip country / US-state centroids
    const lat = Number(c[56]), lon = Number(c[57]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    const sources = Number(c[32]) || 0, articles = Number(c[33]) || 0;
    if (sources < 2 && articles < 3) continue; // light quality filter
    out.push([
      Math.round(lon * 100) / 100,
      Math.round(lat * 100) / 100,
      root,
      c[26],                 // CAMEO event code
      articles,
      Number(c[30]) || 0,    // Goldstein scale (-10 … +10)
      c[52],                 // place name
      c[59],                 // date added (YYYYMMDDHHMMSS)
      c[60],                 // source URL
      c[6] || '',            // actor 1
      c[16] || '',           // actor 2
    ]);
  }
  return out;
}

export async function run({ state, log }) {
  state.files ||= {};
  const last = await getText(BASE + 'lastupdate.txt', { timeout: 20000 });
  const m = /(\d{14})\.export\.CSV\.zip/.exec(last);
  if (!m) throw new Error('GDELT lastupdate.txt not understood');
  const latestMs = stampToMs(m[1]);
  const stamps = Array.from({ length: WINDOW }, (_, i) => msToStamp(latestMs - i * 15 * 60000));
  const keep = new Set(stamps);
  for (const k of Object.keys(state.files)) if (!keep.has(k)) delete state.files[k];

  const missing = stamps.filter((s) => !state.files[s]);
  let fetched = 0;
  await pool(missing, 6, async (s) => {
    try {
      const buf = await getBuffer(`${BASE}${s}.export.CSV.zip`, { timeout: 30000, retries: 1 });
      const files = unzip(buf);
      const name = Object.keys(files)[0];
      state.files[s] = parseExport(files[name].toString('utf8'));
      fetched++;
    } catch (e) {
      if (/HTTP 404/.test(e.message)) state.files[s] = []; // GDELT occasionally skips a slot
    }
  });

  // cluster ~0.1° cells per root code
  const cells = new Map();
  let total = 0;
  for (const s of stamps) {
    for (const e of state.files[s] || []) {
      total++;
      const key = `${Math.round(e[0] * 10)},${Math.round(e[1] * 10)},${e[2]}`;
      let c = cells.get(key);
      if (!c) {
        c = { lon: e[0], lat: e[1], root: e[2], n: 0, art: 0, gold: 10, place: e[6], last: e[7], urls: new Set(), actors: new Set(), codes: new Map() };
        cells.set(key, c);
      }
      c.n++;
      c.art += e[4];
      c.gold = Math.min(c.gold, e[5]);
      if (e[7] > c.last) c.last = e[7];
      if (c.urls.size < 4 && e[8]) c.urls.add(e[8]);
      if (c.actors.size < 4) { if (e[9]) c.actors.add(e[9]); if (e[10]) c.actors.add(e[10]); }
      c.codes.set(e[3], (c.codes.get(e[3]) || 0) + 1);
    }
  }
  const clusters = [...cells.values()]
    .sort((a, b) => b.art - a.art)
    .slice(0, MAX_CLUSTERS)
    .map((c) => {
      const topCode = [...c.codes.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const t = c.last;
      return [c.lon, c.lat, c.root, c.n, c.art, Math.round(c.gold * 10) / 10, c.place, `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(8, 10)}:${t.slice(10, 12)}:00Z`, [...c.urls], [...c.actors].map((a) => a.slice(0, 40)), topCode];
    });

  const loaded = stamps.filter((s) => state.files[s]).length;
  log(`conflict: ${fetched} new GDELT files, ${loaded}/${WINDOW} in window, ${total} events -> ${clusters.length} clusters`);
  return {
    file: 'conflict.json',
    data: { generated: new Date().toISOString(), window: `${(loaded / 4).toFixed(1)}h`, latest: new Date(latestMs).toISOString(), events: total, clusters },
    ok: clusters.length > 0,
    count: clusters.length,
    note: `GDELT ${loaded}/${WINDOW} quarter-hours`,
  };
}
