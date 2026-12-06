// Cyber threat picture:
//  - ransomware.live   — organisations newly listed on ransomware leak sites (with country)
//  - abuse.ch Feodo    — active botnet command-and-control servers (with country)
//  - CISA KEV          — newest known-exploited vulnerabilities
//  - IODA (Georgia Tech) — country-level internet outages / shutdowns
import { getJSON } from '../lib/util.mjs';
import { normRansomware, normFeodo, normKEV, normIODAEvents } from '../../site/js/shared/normalize.js';

const KEV_EVERY_MIN = 60; // the KEV catalogue changes a few times a week; it's a ~2 MB download

export async function run({ log, countryIndex, state }) {
  const out = { generated: new Date().toISOString(), ransomware: [], c2: [], kev: [], outages: [], notes: [] };
  const now = Math.floor(Date.now() / 1000);
  const tasks = [
    ['ransomware', () => getJSON('https://api.ransomware.live/v2/recentvictims', { timeout: 40000 }).then((j) => (out.ransomware = normRansomware(j)))],
    ['c2', () => getJSON('https://feodotracker.abuse.ch/downloads/ipblocklist.json', { timeout: 40000 }).then((j) => (out.c2 = normFeodo(j)))],
    ['kev', async () => {
      if (state.kev?.length && Date.now() - (state.kevAt || 0) < KEV_EVERY_MIN * 60000) return (out.kev = state.kev);
      const j = await getJSON('https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json', { timeout: 40000 })
        .catch(() => getJSON('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', { timeout: 40000 }));
      out.kev = state.kev = normKEV(j);
      state.kevAt = Date.now();
    }],
    ['outages', () => getJSON(`https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events?from=${now - 2 * 86400}&until=${now}&entityType=country&format=codf`, { timeout: 40000 })
      .then((j) => (out.outages = normIODAEvents(j, countryIndex)))],
  ];
  const res = await Promise.allSettled(tasks.map(([k, fn]) => fn().catch((e) => { out.notes.push(`${k}: ${e.message}`); throw e; })));
  const ok = res.filter((r) => r.status === 'fulfilled').length;
  log(`cyber: ransomware ${out.ransomware.length}, c2 ${out.c2.length}, kev ${out.kev.length}, outages ${out.outages.length}${out.notes.length ? ' — ' + out.notes.join('; ') : ''}`);
  return { file: 'cyber.json', data: out, ok: ok >= 2, count: out.ransomware.length + out.c2.length + out.outages.length, note: out.notes[0] };
}
