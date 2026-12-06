#!/usr/bin/env node
// Fetches every live feed, normalises it and writes compact JSON into site/data/.
// Runs every 5 minutes in GitHub Actions (see .github/workflows/deploy.yml) and can be
// run locally:   node scripts/fetch-data.mjs            (all sources)
//                node scripts/fetch-data.mjs ships cams (only some)
// API keys are read from environment variables (or a local .env file).
import path from 'node:path';
import { DATA_DIR, CACHE_DIR, readJSON, writeJSON, loadDotEnv, log } from './lib/util.mjs';

import * as aircraft from './sources/aircraft.mjs';
import * as ships from './sources/ships.mjs';
import * as markets from './sources/markets.mjs';
import * as hazards from './sources/hazards.mjs';
import * as conflict from './sources/conflict.mjs';
import * as news from './sources/news.mjs';
import * as cyber from './sources/cyber.mjs';
import * as cams from './sources/cams.mjs';
import * as satellites from './sources/satellites.mjs';

const SOURCES = { aircraft, ships, markets, hazards, conflict, news, cyber, cams, satellites };
// A source module can export EVERY_MIN (minimum minutes between runs) and FILES (its outputs).
// Between runs the last good output is re-published, so slow-changing feeds aren't hammered
// every 5 minutes. Pass --force to ignore this.
const SOURCE_TIMEOUT = 4 * 60 * 1000; // keep each run well inside the 5-minute cycle

function withTimeout(p, ms, name) {
  let t;
  const timer = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${name} timed out`)), ms); });
  return Promise.race([p, timer]).finally(() => clearTimeout(t));
}

async function main() {
  await loadDotEnv();
  const env = process.env;
  const only = process.argv.slice(2).filter((a) => SOURCES[a]);
  const force = process.argv.includes('--force');
  const names = only.length ? only : Object.keys(SOURCES);
  const countryIndex = await readJSON(path.join(DATA_DIR, 'static', 'country-index.json'), {});
  const metaFile = path.join(DATA_DIR, 'meta.json');
  const prevMeta = (await readJSON(metaFile)) || (await readJSON(path.join(CACHE_DIR, 'last', 'meta.json'))) || { sources: {} };
  const meta = { generated: new Date().toISOString(), intervalMin: Number(env.UPDATE_INTERVAL_MIN || 5), sources: { ...prevMeta.sources } };
  const started = Date.now();

  log(`fetching: ${names.join(', ')}`);
  await Promise.all(
    names.map(async (name) => {
      const stateFile = path.join(CACHE_DIR, 'state', `${name}.json`);
      const state = (await readJSON(stateFile)) || {};
      const mod = SOURCES[name];
      const every = Number(mod.EVERY_MIN || 0);
      if (!force && every && state.__lastOk && Date.now() - state.__lastOk < every * 60000 - 30000) {
        const reused = await Promise.all((mod.FILES || [`${name}.json`]).map(async (f) => {
          const prev = await readJSON(path.join(CACHE_DIR, 'last', f));
          if (prev) await writeJSON(path.join(DATA_DIR, f), prev);
          return !!prev;
        }));
        if (reused.every(Boolean)) {
          log(`${name}: fresh enough (every ${every} min) — re-using last snapshot`);
          return;
        }
      }
      let results;
      try {
        results = await withTimeout(mod.run({ env, state, log, countryIndex }), SOURCE_TIMEOUT, name);
      } catch (e) {
        log(`${name}: FAILED — ${e.message}`);
        results = [{ file: `${name}.json`, ok: false, error: e.message }];
      }
      if (!Array.isArray(results)) results = [results];
      if (results.every((r) => r.ok)) state.__lastOk = Date.now();
      for (const r of results) {
        const key = r.key || name;
        const out = path.join(DATA_DIR, r.file);
        const lastGood = path.join(CACHE_DIR, 'last', r.file);
        if (r.ok && r.data) {
          await writeJSON(out, r.data);
          await writeJSON(lastGood, r.data);
          meta.sources[key] = { ok: true, stale: false, updated: meta.generated, count: r.count ?? null, note: r.note || '' };
        } else {
          // keep serving the last good snapshot, flagged as stale
          const prev = await readJSON(lastGood);
          const fallback = prev || r.data;
          if (fallback) await writeJSON(out, { ...fallback, stale: true });
          const pm = meta.sources[key] || {};
          meta.sources[key] = { ok: false, stale: !!prev, updated: prev ? pm.updated || prev.generated : meta.generated, count: prev ? pm.count ?? null : r.count ?? 0, note: r.error || r.note || 'no data' };
        }
      }
      await writeJSON(stateFile, state);
    })
  );
  meta.tookSec = Math.round((Date.now() - started) / 1000);
  await writeJSON(metaFile, meta);
  await writeJSON(path.join(CACHE_DIR, 'last', 'meta.json'), meta);
  const summary = Object.entries(meta.sources).map(([k, v]) => `${v.ok ? '✓' : v.stale ? '~' : '✗'} ${k}${v.count != null ? ' ' + v.count : ''}`).join('  ');
  log(`done in ${meta.tookSec}s  ${summary}`);
  process.exit(0); // don't wait on lingering sockets
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
