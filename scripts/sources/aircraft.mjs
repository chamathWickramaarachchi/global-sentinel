// Air traffic: OpenSky Network (global civil picture), adsb.lol (military + emergency squawks).
// If OpenSky is unavailable, a regional picture is assembled from adsb.lol point queries.
import { get, getJSON, sleep, round, pool } from '../lib/util.mjs';

// OpenSky quotas: anonymous 400 credits/day, an API client 4,000/day; a global query costs 4.
// With an API client we query every run (5 min = 1,152 credits/day). Anonymously we query at
// most every 15 min (≈ 384/day) and re-use that picture in between — the browser's motion
// estimate keeps aircraft moving. The adsb.lol fallback sweep is likewise limited to every 10 min.
const OPENSKY_ANON_EVERY_MIN = 15;
const SWEEP_EVERY_MIN = 10;

const OPENSKY_TOKEN_URL = 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
const ADSB = 'https://api.adsb.lol/v2';

// Busy airspace sample points for the fallback (lat, lon) — 250 nm radius each.
const HUBS = [
  [40.7, -74.0], [33.9, -118.4], [41.9, -87.9], [32.9, -97.0], [25.8, -80.3], [47.5, -122.3], [39.8, -104.7], [33.6, -84.4], [37.6, -122.4], [36.1, -115.2],
  [45.5, -73.6], [43.7, -79.6], [49.2, -123.2], [19.4, -99.1], [-23.5, -46.6], [4.7, -74.1], [-12.0, -77.1], [-34.8, -58.5],
  [51.5, -0.4], [48.9, 2.5], [50.0, 8.6], [52.3, 4.8], [41.3, 2.1], [40.5, -3.6], [45.6, 9.0], [41.9, 12.5], [52.4, 13.5], [48.1, 16.5], [59.6, 17.9], [55.6, 12.6], [60.3, 25.0], [52.2, 21.0],
  [41.3, 28.8], [55.9, 37.4], [37.9, 23.9], [25.3, 55.4], [25.3, 51.6], [24.9, 46.7], [30.1, 31.4], [32.0, 34.9], [35.7, 51.3],
  [19.1, 72.9], [28.6, 77.1], [13.2, 77.7], [7.2, 79.9], [22.3, 113.9], [31.1, 121.8], [40.1, 116.6], [30.6, 104.0], [35.6, 139.8], [34.4, 135.2], [37.5, 126.4], [25.1, 121.2],
  [1.4, 104.0], [13.7, 100.7], [3.1, 101.6], [-6.1, 106.7], [14.5, 121.0], [21.2, 105.8], [-33.9, 151.2], [-37.7, 144.8], [-27.4, 153.1], [-31.9, 116.0], [-37.0, 174.8],
  [-26.1, 28.2], [6.6, 3.3], [-1.3, 36.9], [9.0, 38.8], [33.4, -7.6], [21.3, -157.9], [61.2, -150.0], [64.1, -21.9],
];

async function openskyToken(id, secret) {
  const r = await get(OPENSKY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
    retries: 1,
  });
  return (await r.json()).access_token;
}

const FT = 0.3048, KT = 0.514444, FPM = 0.00508;
const CAT = { A1: 2, A2: 3, A3: 4, A4: 5, A5: 6, A6: 7, A7: 8, B1: 9, B2: 10, B4: 12, B6: 14 };

function fromAdsb(a) {
  const alt = a.alt_geom ?? (typeof a.alt_baro === 'number' ? a.alt_baro : null);
  return {
    hex: a.hex,
    flight: (a.flight || '').trim(),
    reg: a.r || '',
    type: a.t || '',
    lon: round(a.lon, 3),
    lat: round(a.lat, 3),
    alt: alt === null ? null : Math.round(alt * FT),
    spd: a.gs ? Math.round(a.gs * KT) : 0,
    trk: Math.round(a.track ?? a.true_heading ?? 0),
    vr: a.baro_rate ? round(a.baro_rate * FPM, 1) : 0,
    squawk: a.squawk || '',
    cat: CAT[a.category] || 0,
    age: Math.round(a.seen_pos ?? a.seen ?? 0),
    ground: a.alt_baro === 'ground',
    mil: (a.dbFlags & 1) === 1,
  };
}

export async function run({ env, log, state = {} }) {
  const out = { generated: new Date().toISOString(), source: '', time: Date.now(), states: [], military: [], emergencies: [], notes: [] };
  const authed = !!(env.OPENSKY_CLIENT_ID && env.OPENSKY_CLIENT_SECRET);
  let attempted = false;

  // ---- 1. OpenSky global state vectors
  const cached = state.opensky;
  if (!authed && cached?.states?.length && Date.now() - cached.at < OPENSKY_ANON_EVERY_MIN * 60000 - 30000) {
    Object.assign(out, { states: cached.states, time: cached.time, source: cached.source });
    log(`aircraft: re-using OpenSky picture from ${Math.round((Date.now() - cached.at) / 60000)} min ago (anonymous quota)`);
  } else try {
    attempted = true;
    const headers = {};
    if (authed) {
      headers.Authorization = 'Bearer ' + (await openskyToken(env.OPENSKY_CLIENT_ID, env.OPENSKY_CLIENT_SECRET));
    }
    const j = await getJSON('https://opensky-network.org/api/states/all?extended=1', { headers, timeout: 60000, retries: 1 });
    out.time = (j.time || Date.now() / 1000) * 1000;
    for (const s of j.states || []) {
      const [icao, cs, country, tpos, last, lon, lat, baro, ground, vel, trk, vr, , geo, sq, , , cat] = s;
      if (lon === null || lat === null || ground) continue;
      const age = Math.max(0, Math.round(j.time - (tpos ?? last ?? j.time)));
      if (age > 300) continue;
      out.states.push([icao, (cs || '').trim(), country || '', round(lon, 3), round(lat, 3), Math.round(geo ?? baro ?? 0), Math.round(vel ?? 0), Math.round(trk ?? 0), round(vr ?? 0, 1), sq || '', cat || 0, age]);
    }
    out.source = headers.Authorization ? 'OpenSky Network (authenticated)' : 'OpenSky Network';
    if (out.states.length >= 500) state.opensky = { at: Date.now(), time: out.time, states: out.states, source: out.source };
    log(`aircraft: OpenSky ${out.states.length}`);
  } catch (e) {
    out.notes.push('OpenSky unavailable: ' + e.message);
    log('aircraft: OpenSky failed —', e.message);
  }

  // ---- 2. Fallback: regional picture from adsb.lol (only when OpenSky really failed)
  if (out.states.length < 500 && state.sweep?.states?.length && Date.now() - state.sweep.at < SWEEP_EVERY_MIN * 60000 - 30000) {
    Object.assign(out, { states: state.sweep.states, time: state.sweep.time, source: 'adsb.lol (regional coverage)' });
  } else if (out.states.length < 500 && attempted) {
    const seen = new Map();
    const results = await pool(HUBS, 3, async ([lat, lon]) => {
      const j = await getJSON(`${ADSB}/point/${lat}/${lon}/250`, { timeout: 20000, retries: 1 });
      await sleep(250);
      return j.ac || [];
    });
    for (const list of results) {
      if (!Array.isArray(list)) continue;
      for (const a of list) {
        if (a.lat == null || a.lon == null || seen.has(a.hex)) continue;
        const x = fromAdsb(a);
        if (x.ground || x.age > 120) continue;
        seen.set(a.hex, [x.hex, x.flight, '', x.lon, x.lat, x.alt ?? 0, x.spd, x.trk, x.vr, x.squawk, x.cat, x.age]);
      }
    }
    if (seen.size) {
      out.states = [...seen.values()];
      out.time = Date.now();
      out.source = 'adsb.lol (regional coverage)';
      out.notes.push('Using adsb.lol regional coverage (OpenSky unavailable).');
      state.sweep = { at: Date.now(), time: out.time, states: out.states };
      log(`aircraft: adsb.lol fallback ${out.states.length}`);
    }
  }

  // ---- 3. Military aircraft
  try {
    const j = await getJSON(`${ADSB}/mil`, { timeout: 30000 });
    for (const a of j.ac || []) {
      if (a.lat == null || a.lon == null) continue;
      const x = fromAdsb(a);
      if (x.age > 600) continue;
      out.military.push([x.hex, x.flight, x.reg, x.type, x.lon, x.lat, x.alt ?? 0, x.spd, x.trk, x.squawk, x.age, x.ground ? 1 : 0]);
    }
    log(`aircraft: military ${out.military.length}`);
  } catch (e) {
    out.notes.push('Military feed unavailable: ' + e.message);
  }

  // ---- 4. Emergency squawks (7500 hijack, 7600 radio failure, 7700 general emergency)
  const SQ = { 7500: 'Unlawful interference (hijack)', 7600: 'Radio failure', 7700: 'General emergency' };
  for (const code of [7700, 7600, 7500]) {
    try {
      const j = await getJSON(`${ADSB}/squawk/${code}`, { timeout: 20000, retries: 1 });
      for (const a of j.ac || []) {
        if (a.lat == null || a.lon == null) continue;
        const x = fromAdsb(a);
        if (x.age > 900) continue;
        out.emergencies.push({ hex: x.hex, flight: x.flight, reg: x.reg, type: x.type, squawk: String(code), meaning: SQ[code], lon: x.lon, lat: x.lat, alt: x.alt, spd: x.spd, trk: x.trk, ground: x.ground, time: new Date(Date.now() - x.age * 1000).toISOString() });
      }
      await sleep(300);
    } catch (e) {
      out.notes.push(`Squawk ${code} feed unavailable: ${e.message}`);
    }
  }

  const ok = out.states.length > 0 || out.military.length > 0;
  return { file: 'aircraft.json', data: out, ok, count: out.states.length + out.military.length, note: out.source || out.notes[0] };
}
