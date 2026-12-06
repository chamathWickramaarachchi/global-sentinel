#!/usr/bin/env node
// Builds the reference layers that come from Natural Earth (public domain):
// capitals, major airports, major ports, country outlines and
// a country index (ISO-2 code -> name + label point).
// Run once (or whenever you want to refresh): node scripts/build-static.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'site', 'data', 'static');
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const LOCAL = process.env.NE_DIR; // optional folder with pre-downloaded files

async function load(name) {
  if (LOCAL) {
    try { return JSON.parse(await fs.readFile(path.join(LOCAL, name + '.geojson'), 'utf8')); } catch {}
  }
  const r = await fetch(NE + name + '.geojson');
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json();
}

const r4 = (n) => Math.round(n * 1e4) / 1e4;
const r2 = (n) => Math.round(n * 100) / 100;

function roundCoords(c) {
  if (typeof c[0] === 'number') return [r2(c[0]), r2(c[1])];
  const out = c.map(roundCoords);
  // drop consecutive duplicates created by rounding
  if (typeof out[0][0] === 'number') {
    const ded = out.filter((p, i) => i === 0 || p[0] !== out[i - 1][0] || p[1] !== out[i - 1][1]);
    return ded.length >= 4 ? ded : out;
  }
  return out;
}

const iso2 = (p) => {
  const v = p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.ISO_A2;
  return v && v !== '-99' ? v : null;
};

async function main() {
  await fs.mkdir(OUT, { recursive: true });

  // Capitals
  const pp = await load('ne_110m_populated_places_simple');
  const capitals = pp.features
    .filter((f) => /Admin-0 capital/.test(f.properties.featurecla))
    .map((f) => ({
      name: f.properties.name,
      country: f.properties.adm0name,
      iso2: f.properties.iso_a2 !== '-99' ? f.properties.iso_a2 : null,
      lat: r4(f.properties.latitude),
      lon: r4(f.properties.longitude),
      pop: f.properties.pop_max,
      alt: /alt/.test(f.properties.featurecla) || undefined,
    }))
    .sort((a, b) => b.pop - a.pop);
  await write('capitals.json', { source: 'Natural Earth', capitals });

  // Airports
  const ap = await load('ne_10m_airports');
  const airports = [];
  for (const f of ap.features) {
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    if (/major/.test(p.type || '') && p.scalerank <= 3) {
      airports.push({ name: p.name_en || p.name, iata: p.iata_code || '', icao: p.gps_code || '', lat: r4(lat), lon: r4(lon), rank: p.scalerank });
    }
  }
  await write('airports.json', { source: 'Natural Earth', airports });

  // Ports
  const po = await load('ne_10m_ports');
  const ports = po.features
    .filter((f) => f.properties.scalerank <= 4)
    .map((f) => ({ name: f.properties.name, lat: r4(f.geometry.coordinates[1]), lon: r4(f.geometry.coordinates[0]), rank: f.properties.scalerank }));
  await write('ports.json', { source: 'Natural Earth', ports });

  // Country outlines (110m) and index (50m label points)
  const c110 = await load('ne_110m_admin_0_countries');
  const countries = {
    type: 'FeatureCollection',
    features: c110.features.map((f) => ({
      type: 'Feature',
      properties: { iso2: iso2(f.properties), name: f.properties.NAME },
      geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
    })),
  };
  await write('countries.geojson', countries);

  const c50 = await load('ne_50m_admin_0_countries');
  const index = {};
  for (const f of c50.features) {
    const p = f.properties;
    const code = iso2(p);
    if (!code) continue;
    index[code] = { name: p.NAME, a3: p.ADM0_A3, lon: r2(p.LABEL_X), lat: r2(p.LABEL_Y), region: p.CONTINENT, pop: p.POP_EST };
  }
  // A few codes used by threat feeds that Natural Earth folds into other countries
  index.HK ??= { name: 'Hong Kong', a3: 'HKG', lon: 114.17, lat: 22.32, region: 'Asia' };
  index.MO ??= { name: 'Macao', a3: 'MAC', lon: 113.55, lat: 22.19, region: 'Asia' };
  index.SG ??= { name: 'Singapore', a3: 'SGP', lon: 103.82, lat: 1.35, region: 'Asia' };
  index.XK ??= { name: 'Kosovo', a3: 'KOS', lon: 20.9, lat: 42.6, region: 'Europe' };
  await write('country-index.json', index);

  console.log(`capitals ${capitals.length}, airports ${airports.length}, ports ${ports.length}, countries ${countries.features.length}, index ${Object.keys(index).length}`);
}

async function write(name, obj) {
  await fs.writeFile(path.join(OUT, name), JSON.stringify(obj));
}

main().catch((e) => { console.error(e); process.exit(1); });
