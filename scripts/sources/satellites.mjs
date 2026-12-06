// Orbital elements (TLE) from CelesTrak. Positions are propagated live in the browser,
// so this only needs refreshing a few times a day (CelesTrak asks users not to poll often).
import { getText, sleep } from '../lib/util.mjs';
import { parseTLE } from '../../site/js/shared/normalize.js';

const REFRESH_H = 6;
// priority order: a satellite listed in several groups is kept in the first one
const GROUPS = ['stations', 'military', 'gps-ops', 'glo-ops', 'galileo', 'beidou', 'weather', 'resource', 'science', 'geo', 'visual'];

export async function run({ state, log }) {
  const fresh = state.updated && Date.now() - state.updated < REFRESH_H * 3600e3 && state.groups;
  if (!fresh) {
    const groups = {};
    const notes = [];
    for (const g of [...GROUPS, 'starlink']) {
      try {
        const txt = await getText(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=tle`, { timeout: 45000, retries: 1 });
        groups[g] = parseTLE(txt);
      } catch (e) {
        notes.push(`${g}: ${e.message}`);
        if (state.groups?.[g]) groups[g] = state.groups[g]; // keep previous elements
      }
      await sleep(500);
    }
    if (Object.keys(groups).length) {
      state.groups = groups;
      state.updated = Date.now();
      state.notes = notes;
    }
    log(`satellites: refreshed ${Object.keys(groups).length} groups${notes.length ? ' — ' + notes.join('; ') : ''}`);
  }
  const seen = new Set();
  const main = {};
  for (const g of GROUPS) {
    main[g] = (state.groups?.[g] || []).filter((s) => !seen.has(s[1]) && seen.add(s[1]));
  }
  const count = Object.values(main).reduce((a, b) => a + b.length, 0);
  const meta = { generated: new Date().toISOString(), elementsUpdated: new Date(state.updated || Date.now()).toISOString(), source: 'CelesTrak' };
  return [
    { file: 'satellites.json', data: { ...meta, groups: main }, ok: count > 0, count, note: state.notes?.[0] },
    { file: 'satellites-starlink.json', data: { ...meta, groups: { starlink: state.groups?.starlink || [] } }, ok: (state.groups?.starlink || []).length > 0, count: (state.groups?.starlink || []).length, key: 'starlink' },
  ];
}
