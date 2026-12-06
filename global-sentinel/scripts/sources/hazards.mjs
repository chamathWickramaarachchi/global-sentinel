// Critical natural hazards & severe weather:
// GDACS (UN/EC global disaster alerts), USGS earthquakes, NASA EONET, NOAA NWS (US warnings).
import { getJSON } from '../lib/util.mjs';
import { normGDACS, normUSGS, normEONET, normNWS, SEV_RANK } from '../../site/js/shared/normalize.js';

const ymd = (d) => d.toISOString().slice(0, 10);

export async function run({ log }) {
  const items = new Map();
  const notes = [];
  let polygons = { type: 'FeatureCollection', features: [] };
  const add = (arr) => arr.forEach((x) => items.set(x.id, x));

  const now = new Date();
  const from = new Date(Date.now() - 21 * 864e5);
  const tasks = {
    gdacsCurrent: () => getJSON('https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP', { timeout: 40000 }).then((j) => add(normGDACS(j))),
    gdacsAlerts: () => getJSON(`https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ;TC;FL;VO;DR;WF&alertlevel=Orange;Red&fromDate=${ymd(from)}&toDate=${ymd(now)}`, { timeout: 40000 })
      .then((j) => add(normGDACS(j).filter((x) => x.current || !x.to || Date.parse(x.to) > Date.now() - 7 * 864e5))),
    usgsDay: () => getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson').then((j) => add(normUSGS(j))),
    usgsSig: () => getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson').then((j) => add(normUSGS(j))),
    eonet: () => getJSON('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=14&limit=400', { timeout: 45000 }).then((j) => add(normEONET(j))),
    nws: () => getJSON('https://api.weather.gov/alerts/active?status=actual&severity=Extreme,Severe', { headers: { Accept: 'application/geo+json' } }).then((j) => {
      const r = normNWS(j);
      add(r.items);
      polygons = r.polygons;
    }),
  };
  const res = await Promise.allSettled(Object.entries(tasks).map(([k, fn]) => fn().catch((e) => { notes.push(`${k}: ${e.message}`); throw e; })));
  const okCount = res.filter((r) => r.status === 'fulfilled').length;

  const list = [...items.values()].sort((a, b) => SEV_RANK[b.sev] - SEV_RANK[a.sev] || (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0));
  log(`hazards: ${list.length} items (${okCount}/${res.length} feeds)${notes.length ? ' — ' + notes.join('; ') : ''}`);
  return { file: 'hazards.json', data: { generated: new Date().toISOString(), items: list, polygons, notes }, ok: okCount >= 2, count: list.length, note: notes[0] };
}
