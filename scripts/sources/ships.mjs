// Naval / maritime traffic from AIS.
// Primary: aisstream.io global WebSocket (free API key, server-side only).
// Positions are merged with the previous run so coverage builds up over time.
// Fallback (no key): Finnish Transport Infrastructure Agency (Digitraffic) — Baltic Sea.
import { getJSON, log as _log } from '../lib/util.mjs';
import { normDigitrafficAIS } from '../../site/js/shared/normalize.js';

const KEEP_MIN = 90;          // drop positions older than this
const STATIC_KEEP_DAYS = 14;  // keep ship names/types this long

function parseAisTime(s) {
  // "2026-12-06 02:00:00.123456789 +0000 UTC"
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec(s || '');
  return m ? Date.parse(`${m[1]}T${m[2]}Z`) : Date.now();
}

function collect(apiKey, seconds, log) {
  return new Promise((resolve) => {
    const pos = new Map();
    const stat = new Map();
    let msgs = 0, error = null;
    let ws;
    try {
      ws = new WebSocket('wss://stream.aisstream.io/v0/stream');
    } catch (e) {
      return resolve({ pos, stat, msgs, error: e.message });
    }
    ws.binaryType = 'arraybuffer';
    const dec = new TextDecoder();
    const finish = () => {
      try { ws.close(); } catch {}
      resolve({ pos, stat, msgs, error });
    };
    const timer = setTimeout(finish, seconds * 1000);
    ws.onopen = () => {
      ws.send(JSON.stringify({
        APIKey: apiKey,
        BoundingBoxes: [[[-90, -180], [90, 180]]],
        FilterMessageTypes: ['PositionReport', 'StandardClassBPositionReport', 'ExtendedClassBPositionReport', 'ShipStaticData', 'StaticDataReport'],
      }));
    };
    ws.onerror = (e) => { error = 'websocket error ' + (e?.message || ''); };
    ws.onclose = () => { clearTimeout(timer); resolve({ pos, stat, msgs, error }); };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : dec.decode(ev.data)); } catch { return; }
      if (m.error) { error = m.error; log('ships: aisstream error —', m.error); return finish(); }
      msgs++;
      const meta = m.MetaData || {};
      const mmsi = meta.MMSI;
      if (!mmsi) return;
      const t = m.MessageType;
      const body = m.Message?.[t];
      if (!body) return;
      if (t === 'PositionReport' || t === 'StandardClassBPositionReport' || t === 'ExtendedClassBPositionReport') {
        const lat = body.Latitude ?? meta.latitude, lon = body.Longitude ?? meta.longitude;
        if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return;
        pos.set(mmsi, {
          lon: Math.round(lon * 1000) / 1000,
          lat: Math.round(lat * 1000) / 1000,
          sog: body.Sog >= 102.3 ? null : body.Sog,
          cog: body.Cog >= 360 ? null : Math.round(body.Cog),
          hdg: body.TrueHeading === 511 ? null : body.TrueHeading,
          st: body.NavigationalStatus ?? null,
          t: parseAisTime(meta.time_utc),
          name: (meta.ShipName || '').trim(),
        });
        if (t === 'ExtendedClassBPositionReport' && body.Type) stat.set(mmsi, { ...(stat.get(mmsi) || {}), type: body.Type, name: (body.Name || '').trim() });
      } else if (t === 'ShipStaticData') {
        const d = body.Dimension || {};
        stat.set(mmsi, {
          type: body.Type || 0,
          name: (body.Name || meta.ShipName || '').trim(),
          dest: (body.Destination || '').trim(),
          call: (body.CallSign || '').trim(),
          imo: body.ImoNumber || 0,
          len: (d.A || 0) + (d.B || 0) || 0,
          draught: body.MaximumStaticDraught || 0,
        });
      } else if (t === 'StaticDataReport') {
        const cur = stat.get(mmsi) || {};
        if (body.ReportA?.Valid) cur.name = (body.ReportA.Name || '').trim() || cur.name;
        if (body.ReportB?.Valid) { cur.type = body.ReportB.ShipType || cur.type; cur.call = (body.ReportB.CallSign || '').trim() || cur.call; }
        stat.set(mmsi, cur);
      }
    };
  });
}

export async function run({ env, state, log = _log }) {
  const now = Date.now();
  const out = { generated: new Date().toISOString(), source: '', ships: [], notes: [] };
  state.pos ||= {};
  state.static ||= {};

  if (env.AISSTREAM_API_KEY) {
    const seconds = Number(env.AIS_COLLECT_SECONDS || 45);
    const r = await collect(env.AISSTREAM_API_KEY, seconds, log);
    log(`ships: aisstream ${r.msgs} msgs, ${r.pos.size} positions, ${r.stat.size} static${r.error ? ' (' + r.error + ')' : ''}`);
    if (r.error && !r.pos.size) out.notes.push('AISStream: ' + r.error);
    for (const [mmsi, p] of r.pos) state.pos[mmsi] = [p.lon, p.lat, p.sog, p.cog, p.hdg, p.st, p.t, p.name];
    for (const [mmsi, s] of r.stat) state.static[mmsi] = { ...(state.static[mmsi] || {}), ...s, seen: now };
    // expire
    for (const [k, v] of Object.entries(state.pos)) if (now - v[6] > KEEP_MIN * 60000) delete state.pos[k];
    for (const [k, v] of Object.entries(state.static)) if (now - (v.seen || 0) > STATIC_KEEP_DAYS * 864e5) delete state.static[k];
    for (const [mmsi, p] of Object.entries(state.pos)) {
      const s = state.static[mmsi] || {};
      out.ships.push([Number(mmsi), p[0], p[1], p[2], p[3], p[4], s.type || 0, s.name || p[7] || '', s.dest || '', p[5], p[6], s.call || '', s.imo || 0, s.len || 0]);
    }
    out.source = 'AISStream.io (terrestrial AIS network)';
  }

  if (!out.ships.length) {
    try {
      const [loc, vessels] = await Promise.all([
        getJSON('https://meri.digitraffic.fi/api/ais/v1/locations', { headers: { 'Accept-Encoding': 'gzip', 'Digitraffic-User': 'GlobalSentinel' }, timeout: 45000 }),
        getJSON('https://meri.digitraffic.fi/api/ais/v1/vessels', { headers: { 'Accept-Encoding': 'gzip', 'Digitraffic-User': 'GlobalSentinel' }, timeout: 45000 }).catch(() => []),
      ]);
      out.ships = normDigitrafficAIS(loc, vessels).filter((s) => now - s[10] < KEEP_MIN * 60000);
      out.source = 'Digitraffic (Finland) — Baltic Sea only' + (env.AISSTREAM_API_KEY ? '' : '. Add AISSTREAM_API_KEY for global coverage.');
      log(`ships: digitraffic ${out.ships.length}`);
    } catch (e) {
      out.notes.push('Digitraffic: ' + e.message);
    }
  }

  return { file: 'ships.json', data: out, ok: out.ships.length > 0, count: out.ships.length, note: out.source || out.notes[0] };
}
