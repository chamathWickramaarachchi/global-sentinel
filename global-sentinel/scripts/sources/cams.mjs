// Public cameras published by their operators:
//  - Transport for London JamCams (image + short video clip)
//  - Caltrans (California DOT) CCTV — many with live HLS video
//  - Hong Kong Transport Department traffic snapshots
//  - Fintraffic / Digitraffic road weather cameras (Finland)
//  - Singapore LTA traffic cameras
//  - NYC DOT traffic cameras
//  - Windy.com webcams worldwide (optional free API key)
import { getJSON, getText, pool, sleep } from '../lib/util.mjs';
import { normTfl, normCaltrans, normHK, normDigitrafficCams, normSingapore, normWindy } from '../../site/js/shared/normalize.js';

export const EVERY_MIN = 30; // camera locations change slowly; images/video stream live in the browser
export const FILES = ['cams.json'];

const WINDY_REFRESH_H = 3;
const WINDY_PLAN = [['EU', 5], ['NA', 4], ['AS', 4], ['OC', 2], ['SA', 2], ['AF', 2], ['AN', 1]]; // continent, pages of 50

async function windy(key, log) {
  const cams = [];
  for (const [cont, pages] of WINDY_PLAN) {
    for (let p = 0; p < pages; p++) {
      const base = `https://api.windy.com/webcams/api/v3/webcams?lang=en&limit=50&offset=${p * 50}&continents=${cont}&include=location,images,player,urls`;
      try {
        let j;
        try {
          j = await getJSON(base + '&sortKey=popularity&sortDirection=desc', { headers: { 'x-windy-api-key': key }, timeout: 30000, retries: 1 });
        } catch (e) {
          if (!/HTTP 400/.test(e.message)) throw e;
          j = await getJSON(base, { headers: { 'x-windy-api-key': key }, timeout: 30000, retries: 1 });
        }
        const got = normWindy(j);
        cams.push(...got);
        if (got.length < 50) break;
      } catch (e) {
        log('cams: windy', cont, p, e.message);
        if (/HTTP 40[13]/.test(e.message)) return cams; // bad key / quota
        break;
      }
      await sleep(300);
    }
  }
  return cams;
}

async function nyc() {
  const list = await getJSON('https://webcams.nyctmc.org/api/cameras', { timeout: 30000, retries: 1 });
  return (Array.isArray(list) ? list : [])
    .filter((c) => c.latitude && c.longitude && String(c.isOnline ?? 'true') !== 'false')
    .map((c) => ['nyc:' + c.id, 'nycdot', Math.round(c.longitude * 1000) / 1000, Math.round(c.latitude * 1000) / 1000, c.name || 'NYC DOT camera', c.imageUrl || `https://webcams.nyctmc.org/api/cameras/${c.id}/image`, '', '', '', 'https://webcams.nyctmc.org/']);
}

export async function run({ env, state, log }) {
  const bySrc = {};
  const notes = [];
  const jobs = {
    tfl: () => getJSON('https://api.tfl.gov.uk/Place/Type/JamCam', { timeout: 40000 }).then(normTfl),
    caltrans: async () => {
      const ds = Array.from({ length: 12 }, (_, i) => i + 1);
      const r = await pool(ds, 4, (d) => getJSON(`https://cwwp2.dot.ca.gov/data/d${d}/cctv/cctvStatusD${String(d).padStart(2, '0')}.json`, { timeout: 40000, retries: 1 }).then(normCaltrans));
      const ok = r.filter(Array.isArray);
      if (!ok.length) throw new Error(String(r[0]?.message || 'all districts failed'));
      return ok.flat();
    },
    hk: () => getText('https://static.data.gov.hk/td/traffic-snapshot-images/code/Traffic_Camera_Locations_En.xml', { timeout: 30000 }).then(normHK),
    digitraffic: () => getJSON('https://tie.digitraffic.fi/api/weathercam/v1/stations', { timeout: 30000, headers: { 'Digitraffic-User': 'GlobalSentinel' } }).then(normDigitrafficCams),
    lta: () => getJSON('https://api.data.gov.sg/v1/transport/traffic-images', { timeout: 30000 }).then(normSingapore),
    nycdot: nyc,
  };
  await Promise.all(Object.entries(jobs).map(async ([k, fn]) => {
    try { bySrc[k] = await fn(); } catch (e) { notes.push(`${k}: ${e.message}`); bySrc[k] = []; }
  }));

  // Windy: refresh every few hours (list changes slowly; free-tier image links expire anyway)
  if (env.WINDY_API_KEY) {
    const age = Date.now() - (state.windyAt || 0);
    if (!state.windy?.length || age > WINDY_REFRESH_H * 3600e3) {
      const w = await windy(env.WINDY_API_KEY, log);
      if (w.length) { state.windy = w; state.windyAt = Date.now(); }
      else notes.push('windy: no webcams returned (check WINDY_API_KEY)');
    }
    bySrc.windy = state.windy || [];
  }

  const seen = new Set();
  const cams = [];
  for (const list of Object.values(bySrc)) {
    for (const c of list) {
      if (seen.has(c[0])) continue;
      seen.add(c[0]);
      cams.push(c);
    }
  }
  const counts = Object.fromEntries(Object.entries(bySrc).map(([k, v]) => [k, v.length]));
  log('cams:', JSON.stringify(counts), notes.length ? '— ' + notes.join('; ') : '');
  return { file: 'cams.json', data: { generated: new Date().toISOString(), counts, cams, notes }, ok: cams.length > 100, count: cams.length, note: notes[0] };
}
