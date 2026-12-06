// Headline streams from the GDELT DOC 2.0 API (worldwide news, English).
// Requests are spaced out because GDELT asks for at most one request every ~5 seconds.
import { getText, sleep } from '../lib/util.mjs';
import { normGdeltDoc } from '../../site/js/shared/normalize.js';

export const EVERY_MIN = 15; // GDELT publishes every 15 minutes
export const FILES = ['news.json'];

const QUERIES = {
  conflict: '(airstrike OR "missile strike" OR "drone strike" OR shelling OR "military offensive" OR "armed clashes" OR escalation OR "ceasefire") sourcelang:english',
  maritime: '("Strait of Hormuz" OR "Red Sea" OR "South China Sea" OR "Black Sea" OR "Taiwan Strait" OR tanker OR warship OR "naval mine" OR piracy) sourcelang:english',
  cyber: '(cyberattack OR ransomware OR "data breach" OR "zero-day" OR DDoS OR "state-sponsored hackers") sourcelang:english',
  security: '("terror attack" OR "state of emergency" OR coup OR "mass shooting" OR explosion OR evacuation) sourcelang:english',
};

function safeParse(text) {
  try { return JSON.parse(text); } catch {}
  // GDELT occasionally emits raw control characters inside strings
  return JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' '));
}

export async function run({ log }) {
  const out = { generated: new Date().toISOString() };
  const notes = [];
  let first = true;
  for (const [cat, q] of Object.entries(QUERIES)) {
    if (!first) await sleep(6000);
    first = false;
    try {
      const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=ArtList&format=json&maxrecords=60&timespan=12h&sort=DateDesc`;
      let txt;
      try {
        txt = await getText(url, { timeout: 45000, retries: 0 });
      } catch (e) {
        if (!/HTTP 429/.test(e.message)) throw e;
        await sleep(15000); // GDELT rate limit: wait, then one more try
        txt = await getText(url, { timeout: 45000, retries: 0 });
      }
      const seen = new Set();
      out[cat] = normGdeltDoc(safeParse(txt), cat).filter((a) => {
        const k = a.title.toLowerCase().slice(0, 60);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    } catch (e) {
      out[cat] = [];
      notes.push(`${cat}: ${e.message}`);
    }
  }
  const n = Object.values(out).filter(Array.isArray).reduce((a, b) => a + b.length, 0);
  log(`news: ${n} headlines${notes.length ? ' — ' + notes.join('; ') : ''}`);
  return { file: 'news.json', data: { ...out, notes }, ok: n > 0, count: n, note: notes[0] };
}
