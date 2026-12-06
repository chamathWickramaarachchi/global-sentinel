// Pure normalisers shared by the Node data fetcher (scripts/) and the browser's
// direct-fetch fallback. Every function takes a raw API response and returns the
// compact shape the dashboard renders. No DOM or Node APIs in here.

export const SEV_RANK = { critical: 4, high: 3, moderate: 2, low: 1 };

const r3 = (n) => Math.round(n * 1000) / 1000;
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/* ------------------------------------------------------------------ hazards */

export function normUSGS(geo) {
  return (geo.features || []).map((f) => {
    const p = f.properties;
    const mag = p.mag ?? 0;
    let sev = mag >= 7 ? 'critical' : mag >= 6 ? 'high' : mag >= 5 ? 'moderate' : 'low';
    if (p.alert === 'red') sev = 'critical';
    else if (p.alert === 'orange' && sev !== 'critical') sev = 'high';
    if (p.tsunami && SEV_RANK[sev] < 3) sev = 'high';
    return {
      id: 'usgs:' + f.id,
      kind: 'quake',
      title: `M${mag.toFixed(1)} earthquake — ${p.place || 'unknown location'}`,
      sev,
      lon: r3(f.geometry.coordinates[0]),
      lat: r3(f.geometry.coordinates[1]),
      depth: f.geometry.coordinates[2],
      mag,
      tsunami: !!p.tsunami,
      time: new Date(p.time).toISOString(),
      src: 'USGS',
      url: p.url,
    };
  });
}

const GDACS_KIND = { EQ: 'quake', TC: 'cyclone', FL: 'flood', VO: 'volcano', DR: 'drought', WF: 'wildfire', TS: 'tsunami' };
const GDACS_SEV = { Red: 'critical', Orange: 'high', Green: 'low' };

export function normGDACS(geo) {
  return (geo.features || [])
    .filter((f) => f.geometry && f.geometry.type === 'Point')
    .map((f) => {
      const p = f.properties;
      const sevData = p.severitydata || {};
      return {
        id: `gdacs:${p.eventtype}:${p.eventid}`,
        kind: GDACS_KIND[p.eventtype] || 'hazard',
        title: p.name || p.description || `${p.eventtype} event`,
        sev: GDACS_SEV[p.alertlevel] || 'low',
        level: p.alertlevel,
        lon: r3(f.geometry.coordinates[0]),
        lat: r3(f.geometry.coordinates[1]),
        country: p.country || '',
        detail: /^\s*magnitude 0\b/i.test(sevData.severitytext || '') ? p.htmldescription || '' : sevData.severitytext || p.htmldescription || '',
        time: (p.fromdate ? p.fromdate + 'Z' : p.datemodified + 'Z').replace('ZZ', 'Z'),
        to: p.todate ? p.todate + 'Z' : null,
        current: p.iscurrent === 'true' || p.iscurrent === true,
        src: 'GDACS',
        url: p.url?.report || `https://www.gdacs.org/report.aspx?eventid=${p.eventid}&eventtype=${p.eventtype}`,
      };
    });
}

const EONET_KIND = { wildfires: 'wildfire', severeStorms: 'storm', volcanoes: 'volcano', floods: 'flood', earthquakes: 'quake', landslides: 'landslide', drought: 'drought', dustHaze: 'dust', tempExtremes: 'heat', seaLakeIce: 'ice', snow: 'snow', manmade: 'manmade', waterColor: 'water' };

export function normEONET(json) {
  const out = [];
  for (const e of json.events || []) {
    const cat = e.categories?.[0]?.id || 'event';
    if (cat === 'seaLakeIce' || cat === 'waterColor') continue;
    const g = (e.geometry || []).filter((x) => x.type === 'Point').at(-1);
    if (!g) continue;
    const kind = EONET_KIND[cat] || 'hazard';
    const mag = g.magnitudeValue;
    let sev = 'low';
    if (kind === 'storm') sev = mag >= 96 ? 'critical' : mag >= 64 ? 'high' : 'moderate';
    else if (kind === 'volcano') sev = 'moderate';
    else if (kind === 'wildfire') sev = mag && mag > 50000 ? 'high' : 'low';
    out.push({
      id: 'eonet:' + e.id,
      kind,
      title: e.title,
      sev,
      lon: r3(g.coordinates[0]),
      lat: r3(g.coordinates[1]),
      detail: mag ? `${mag} ${g.magnitudeUnit || ''}`.trim() : '',
      time: g.date,
      src: 'NASA EONET',
      url: e.sources?.[0]?.url || e.link,
    });
  }
  return out;
}

function roundGeom(c) {
  return typeof c[0] === 'number' ? [r3(c[0]), r3(c[1])] : c.map(roundGeom);
}

export function normNWS(geo) {
  const items = [];
  const polys = [];
  for (const f of geo.features || []) {
    const p = f.properties;
    if (!f.geometry) continue;
    const sev = p.severity === 'Extreme' ? 'critical' : p.severity === 'Severe' ? 'high' : 'moderate';
    const ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
    let sx = 0, sy = 0;
    for (const [x, y] of ring) { sx += x; sy += y; }
    const id = 'nws:' + (p.id || f.id).split(':').pop();
    items.push({
      id,
      kind: 'weather',
      title: `${p.event} — ${p.areaDesc?.split(';').slice(0, 2).join(';')}`,
      sev,
      lon: r3(sx / ring.length),
      lat: r3(sy / ring.length),
      detail: p.headline || '',
      time: p.sent || p.effective,
      to: p.expires,
      src: 'NOAA NWS',
      url: 'https://alerts.weather.gov/',
    });
    polys.push({ type: 'Feature', properties: { id, event: p.event, sev }, geometry: { type: f.geometry.type, coordinates: roundGeom(f.geometry.coordinates) } });
  }
  return { items, polygons: { type: 'FeatureCollection', features: polys } };
}

/* ------------------------------------------------------------------- cyber */

export function normIODAEvents(json, countryIndex = {}) {
  // IODA signals: 'bgp' (routing), 'ping-slash24' (active probing) and 'gtr' (Google traffic)
  // are the outage indicators; 'merit-nt' (darknet telescope) alone is noisy and stays 'low'.
  // Very long anomalies (> 4 days) are usually measurement artefacts, so they are rated one level lower.
  const RANK = ['low', 'moderate', 'high'];
  const byCc = new Map();
  for (const e of json.data || []) {
    const [type, cc] = String(e.location || '').split('/');
    if (type !== 'country' || !cc) continue;
    const cur = byCc.get(cc) || { cc, name: e.location_name || countryIndex[cc]?.name || cc, score: 0, rank: 0, start: e.start, end: e.start + (e.duration || 0), sources: new Set() };
    cur.score = Math.max(cur.score, e.score || 0);
    if (e.datasource !== 'merit-nt') {
      let r = e.score > 5000 ? 2 : e.score > 500 ? 1 : 0;
      if ((e.duration || 0) > 96 * 3600 && r > 0) r--;
      cur.rank = Math.max(cur.rank, r);
    }
    cur.start = Math.min(cur.start, e.start);
    cur.end = Math.max(cur.end, e.start + (e.duration || 0));
    cur.sources.add(e.datasource);
    byCc.set(cc, cur);
  }
  return [...byCc.values()].map(({ rank, ...o }) => ({ ...o, sources: [...o.sources], sev: RANK[rank] }));
}

export function normRansomware(list) {
  return (Array.isArray(list) ? list : []).map((v) => ({
    victim: v.victim || v.post_title || v.domain || 'Unknown',
    group: v.group || v.group_name || '',
    country: (v.country || '').toUpperCase(),
    sector: v.activity || v.sector || '',
    time: v.discovered || v.attackdate || v.published,
    attackdate: v.attackdate || null,
    domain: v.domain || '',
    url: /^https:\/\/www\.ransomware\.live\//.test(v.url || '') ? v.url : '',
  }));
}

export function normFeodo(list) {
  const cutoff = Date.now() - 30 * 864e5;
  return (Array.isArray(list) ? list : [])
    .filter((x) => x.status === 'online' || (x.last_online && Date.parse(x.last_online) > cutoff))
    .map((x) => ({ ip: x.ip_address, port: x.port, malware: x.malware, country: x.country, asn: x.as_name, status: x.status, lastOnline: x.last_online, firstSeen: x.first_seen }));
}

export function normKEV(json, n = 25) {
  return (json.vulnerabilities || [])
    .slice()
    .sort((a, b) => (a.dateAdded < b.dateAdded ? 1 : -1))
    .slice(0, n)
    .map((v) => ({ cve: v.cveID, vendor: v.vendorProject, product: v.product, name: v.vulnerabilityName, date: v.dateAdded, due: v.dueDate, ransomware: v.knownRansomwareCampaignUse === 'Known' }));
}

export function normGdeltDoc(json, cat) {
  return (json.articles || []).map((a) => ({
    cat,
    title: a.title,
    url: a.url,
    domain: a.domain,
    country: a.sourcecountry || '',
    lang: a.language,
    time: gdeltTime(a.seendate),
    image: a.socialimage || '',
  }));
}

export function gdeltTime(s) {
  // 20261206T013000Z -> ISO
  if (!s) return null;
  const m = /^(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : s;
}

/* ------------------------------------------------------------------ cameras */
// camera tuple: [id, src, lon, lat, name, img, video, hls, player, link]

export function normTfl(list) {
  const out = [];
  for (const c of list || []) {
    const props = Object.fromEntries((c.additionalProperties || []).map((p) => [p.key, p.value]));
    if (props.available === 'false') continue;
    out.push(['tfl:' + c.id, 'tfl', r3(c.lon), r3(c.lat), c.commonName, props.imageUrl || '', props.videoUrl || '', '', '', 'https://tfl.gov.uk/traffic/status/']);
  }
  return out;
}

export function normCaltrans(json) {
  const out = [];
  for (const row of json.data || []) {
    const c = row.cctv;
    if (!c || c.inService !== 'true') continue;
    const lat = num(c.location?.latitude), lon = num(c.location?.longitude);
    if (!lat || !lon) continue;
    const img = c.imageData?.static?.currentImageURL || '';
    const hls = c.imageData?.streamingVideoURL || '';
    if (!img && !hls) continue;
    out.push([`ct:${c.location.district}:${c.index}`, 'caltrans', r3(lon), r3(lat), c.location.locationName || c.location.nearbyPlace, img, '', hls, '', 'https://quickmap.dot.ca.gov/']);
  }
  return out;
}

export function normHK(xml) {
  const out = [];
  const re = /<image>([\s\S]*?)<\/image>/g;
  const get = (s, t) => (new RegExp(`<${t}>([^<]*)</${t}>`).exec(s) || [])[1];
  let m;
  while ((m = re.exec(xml))) {
    const s = m[1];
    const lat = num(get(s, 'latitude')), lon = num(get(s, 'longitude'));
    if (!lat || !lon) continue;
    out.push(['hk:' + get(s, 'key'), 'hk', r3(lon), r3(lat), (get(s, 'description') || '').replace(/\s*\[[^\]]+\]$/, ''), get(s, 'url') || '', '', '', '', 'https://www.td.gov.hk/en/transport_in_hong_kong/its/intelligent_transport_systems/traffic_snapshot_images/index.html']);
  }
  return out;
}

export function normDigitrafficCams(geo) {
  const out = [];
  for (const f of geo.features || []) {
    const p = f.properties;
    if (p.collectionStatus && p.collectionStatus !== 'GATHERING') continue;
    const preset = (p.presets || []).find((x) => x.inCollection !== false);
    if (!preset) continue;
    out.push(['fi:' + p.id, 'digitraffic', r3(f.geometry.coordinates[0]), r3(f.geometry.coordinates[1]), (p.name || p.id).replace(/^\w+_/, '').replace(/_/g, ' '), `https://weathercam.digitraffic.fi/${preset.id}.jpg`, '', '', '', 'https://www.digitraffic.fi/en/road-traffic/']);
  }
  return out;
}

export function normSingapore(json) {
  const cams = json.items?.[0]?.cameras || [];
  return cams.map((c) => ['sg:' + c.camera_id, 'lta', r3(c.location.longitude), r3(c.location.latitude), 'Singapore traffic camera ' + c.camera_id, c.image, '', '', '', 'https://onemotoring.lta.gov.sg/']);
}

export function normWindy(json) {
  return (json.webcams || [])
    .filter((w) => w.location && w.status !== 'inactive')
    .map((w) => [
      'windy:' + w.webcamId,
      'windy',
      r3(w.location.longitude),
      r3(w.location.latitude),
      [w.title, w.location.city, w.location.country].filter(Boolean).join(' · ').slice(0, 120),
      w.images?.current?.preview || w.images?.current?.thumbnail || '',
      '',
      '',
      w.player?.day || w.player?.live || '',
      w.urls?.detail || `https://www.windy.com/webcams/${w.webcamId}`,
    ]);
}

/* -------------------------------------------------------------------- ships */
// ship tuple: [mmsi, lon, lat, sog, cog, hdg, type, name, dest, navStatus, timeMs]

export function normDigitrafficAIS(locGeo, vessels = []) {
  const meta = new Map((vessels || []).map((v) => [v.mmsi, v]));
  return (locGeo.features || []).map((f) => {
    const p = f.properties;
    const v = meta.get(f.mmsi) || {};
    return [f.mmsi, r3(f.geometry.coordinates[0]), r3(f.geometry.coordinates[1]), p.sog, p.cog, p.heading === 511 ? null : p.heading, v.shipType || 0, (v.name || '').trim(), (v.destination || '').trim(), p.navStat, p.timestampExternal || Date.now()];
  });
}

/* ---------------------------------------------------------------- satellites */

export function parseTLE(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const out = [];
  for (let i = 0; i + 2 < lines.length + 1; i++) {
    if (lines[i + 1]?.startsWith('1 ') && lines[i + 2]?.startsWith('2 ')) {
      const norad = Number(lines[i + 1].slice(2, 7));
      out.push([lines[i].trim(), norad, lines[i + 1], lines[i + 2]]);
      i += 2;
    }
  }
  return out;
}
