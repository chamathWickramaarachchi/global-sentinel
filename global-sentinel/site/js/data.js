// Data loading. Normal mode reads the JSON snapshots that the scheduled job publishes in
// ./data/. If those are missing (e.g. you opened the site before the first job ran),
// "direct mode" pulls the feeds that allow browser access straight from their APIs.
import { DATA_BASE, META_POLL_MS } from './config.js';
import { bus } from './util.js';
import * as N from './shared/normalize.js';

export const store = {
  meta: null,
  mode: 'snapshot', // or 'direct'
  static: {},
  aircraft: null,
  ships: null,
  hazards: null,
  conflict: null,
  news: null,
  cyber: null,
  cams: null,
  markets: null,
  satellites: null,
  starlink: null,
};

const FILES = {
  aircraft: 'aircraft.json',
  ships: 'ships.json',
  hazards: 'hazards.json',
  conflict: 'conflict.json',
  news: 'news.json',
  cyber: 'cyber.json',
  cams: 'cams.json',
  markets: 'markets.json',
  satellites: 'satellites.json',
};

async function getJSON(url, opts = {}) {
  const r = await fetch(url, { cache: 'no-cache', ...opts, signal: AbortSignal.timeout(opts.timeout || 30000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

export async function loadStatic() {
  const names = ['bases', 'chokepoints', 'nuclear', 'airports', 'ports', 'capitals', 'exchanges', 'theaters', 'country-index'];
  const res = await Promise.allSettled(names.map((n) => getJSON(`${DATA_BASE}static/${n}.json`)));
  names.forEach((n, i) => (store.static[n] = res[i].status === 'fulfilled' ? res[i].value : null));
  try { store.static.countries = await getJSON(`${DATA_BASE}static/countries.geojson`); } catch { store.static.countries = null; }
  return store.static;
}

const loadedStamp = {};

async function loadSource(key, stamp) {
  try {
    const data = await getJSON(`${DATA_BASE}${FILES[key]}?v=${encodeURIComponent(stamp || Date.now())}`, { timeout: 60000 });
    store[key] = data;
    loadedStamp[key] = stamp;
    bus.emit('data:' + key, data);
  } catch (e) {
    console.warn('load', key, e.message);
  }
}

export async function loadStarlink() {
  if (store.starlink) return store.starlink;
  try {
    store.starlink = await getJSON(`${DATA_BASE}satellites-starlink.json`, { timeout: 60000 });
  } catch {
    // direct fallback
    const txt = await fetch('https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=tle').then((r) => r.text());
    store.starlink = { groups: { starlink: N.parseTLE(txt) } };
  }
  return store.starlink;
}

/** Poll meta.json; reload only the sources that changed. */
export async function startPolling() {
  let meta;
  try {
    meta = await getJSON(`${DATA_BASE}meta.json?t=${Date.now()}`);
  } catch {
    meta = null;
  }
  if (!meta) {
    store.mode = 'direct';
    bus.emit('mode', 'direct');
    await directLoad();
    setInterval(directLoad, 10 * 60_000);
    return;
  }
  await applyMeta(meta);
  setInterval(async () => {
    try {
      const m = await getJSON(`${DATA_BASE}meta.json?t=${Date.now()}`);
      if (m.generated !== store.meta?.generated) await applyMeta(m);
      else bus.emit('meta', store.meta);
    } catch {
      bus.emit('meta-error');
    }
  }, META_POLL_MS);
}

async function applyMeta(meta) {
  store.meta = meta;
  store.mode = 'snapshot';
  bus.emit('meta', meta);
  const jobs = Object.keys(FILES).map((key) => {
    const s = meta.sources?.[key];
    const stamp = s?.updated || meta.generated;
    if (loadedStamp[key] === stamp) return null;
    return loadSource(key, stamp);
  });
  await Promise.all(jobs);
}

/* ------------------------------------------------------------ direct mode */
async function directLoad() {
  const now = Math.floor(Date.now() / 1000);
  const meta = { generated: new Date().toISOString(), direct: true, sources: {} };
  const mark = (k, ok, count, note) => (meta.sources[k] = { ok, updated: meta.generated, count, note });

  const tasks = {
    hazards: async () => {
      const items = [];
      let polygons = { type: 'FeatureCollection', features: [] };
      const r = await Promise.allSettled([
        getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson').then((j) => items.push(...N.normUSGS(j))),
        getJSON('https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP').then((j) => items.push(...N.normGDACS(j))),
        getJSON('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=14&limit=300').then((j) => items.push(...N.normEONET(j))),
        getJSON('https://api.weather.gov/alerts/active?status=actual&severity=Extreme,Severe').then((j) => { const x = N.normNWS(j); items.push(...x.items); polygons = x.polygons; }),
      ]);
      store.hazards = { generated: meta.generated, items, polygons };
      mark('hazards', r.some((x) => x.status === 'fulfilled'), items.length);
    },
    cyber: async () => {
      const out = { ransomware: [], c2: [], kev: [], outages: [] };
      await Promise.allSettled([
        getJSON(`https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events?from=${now - 172800}&until=${now}&entityType=country&format=codf`).then((j) => (out.outages = N.normIODAEvents(j, store.static['country-index'] || {}))),
        getJSON('https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json').then((j) => (out.kev = N.normKEV(j))),
      ]);
      store.cyber = { generated: meta.generated, ...out };
      mark('cyber', true, out.outages.length, 'Ransomware & C2 feeds need the scheduled data job');
    },
    cams: async () => {
      const cams = [];
      await Promise.allSettled([
        getJSON('https://api.tfl.gov.uk/Place/Type/JamCam').then((j) => cams.push(...N.normTfl(j))),
        getJSON('https://tie.digitraffic.fi/api/weathercam/v1/stations').then((j) => cams.push(...N.normDigitrafficCams(j))),
        fetch('https://static.data.gov.hk/td/traffic-snapshot-images/code/Traffic_Camera_Locations_En.xml').then((r) => r.text()).then((t) => cams.push(...N.normHK(t))),
        getJSON('https://api.data.gov.sg/v1/transport/traffic-images').then((j) => cams.push(...N.normSingapore(j))),
        ...[4, 7, 11, 12].map((d) => getJSON(`https://cwwp2.dot.ca.gov/data/d${d}/cctv/cctvStatusD${String(d).padStart(2, '0')}.json`).then((j) => cams.push(...N.normCaltrans(j)))),
      ]);
      store.cams = { generated: meta.generated, cams };
      mark('cams', cams.length > 0, cams.length);
    },
    ships: async () => {
      const j = await getJSON('https://meri.digitraffic.fi/api/ais/v1/locations', { timeout: 45000 });
      const ships = N.normDigitrafficAIS(j, []);
      store.ships = { generated: meta.generated, source: 'Digitraffic (Baltic Sea) — direct mode', ships };
      mark('ships', true, ships.length, 'Baltic only in direct mode');
    },
    satellites: async () => {
      const groups = {};
      for (const g of ['stations', 'military', 'gps-ops', 'weather', 'visual']) {
        try { groups[g] = N.parseTLE(await fetch(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=tle`).then((r) => r.text())); } catch {}
      }
      store.satellites = { generated: meta.generated, groups };
      mark('satellites', Object.keys(groups).length > 0, Object.values(groups).reduce((a, b) => a + b.length, 0));
    },
    news: async () => {
      const q = encodeURIComponent('(airstrike OR "missile strike" OR "drone strike" OR shelling OR escalation) sourcelang:english');
      const j = await getJSON(`https://api.gdeltproject.org/api/v2/doc/doc?query=${q}&mode=ArtList&format=json&maxrecords=50&timespan=12h&sort=DateDesc`, { timeout: 45000 });
      store.news = { generated: meta.generated, conflict: N.normGdeltDoc(j, 'conflict'), maritime: [], cyber: [], security: [] };
      mark('news', true, store.news.conflict.length);
    },
  };
  await Promise.allSettled(Object.entries(tasks).map(([k, fn]) => fn().then(() => bus.emit('data:' + k, store[k])).catch((e) => mark(k, false, 0, e.message))));
  for (const k of ['aircraft', 'markets', 'conflict']) mark(k, false, 0, 'Needs the scheduled data job (GitHub Actions)');
  store.meta = meta;
  bus.emit('meta', meta);
}
