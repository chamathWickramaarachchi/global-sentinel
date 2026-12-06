import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA_DIR = path.join(ROOT, 'site', 'data');
export const CACHE_DIR = path.join(ROOT, '.cache');
export const UA = 'GlobalSentinel/1.0 (open-source dashboard; +https://github.com/)';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** fetch with timeout + retries. Returns the Response (ok) or throws. */
export async function get(url, { timeout = 30000, retries = 2, headers = {}, method = 'GET', body } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const r = await fetch(url, {
        method,
        body,
        headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
        signal: AbortSignal.timeout(timeout),
        redirect: 'follow',
      });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (!r.ok) {
        const err = new Error(`HTTP ${r.status}`);
        err.status = r.status;
        err.fatal = true;
        throw err;
      }
      return r;
    } catch (e) {
      lastErr = e;
      if (e.fatal || attempt === retries) break;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw new Error(`${shortUrl(url)}: ${lastErr?.message || lastErr}`);
}

export const getJSON = async (url, opts) => (await get(url, opts)).json();
export const getText = async (url, opts) => (await get(url, opts)).text();
export const getBuffer = async (url, opts) => Buffer.from(await (await get(url, opts)).arrayBuffer());

export function shortUrl(u) {
  try { const x = new URL(u); return x.host + x.pathname.slice(0, 40); } catch { return String(u).slice(0, 60); }
}

/** Run async fns with limited concurrency. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx], idx); } catch (e) { out[idx] = e; }
    }
  });
  await Promise.all(workers);
  return out;
}

export async function readJSON(file, fallback = null) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

export async function writeJSON(file, obj) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(obj));
  await fs.rename(tmp, file);
}

/** Minimal ZIP reader (stored + deflate entries) — enough for GDELT export files. */
export function unzip(buf) {
  const files = {};
  // find End Of Central Directory record
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip: no EOCD');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: bad central dir');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(start, start + csize);
    files[name] = method === 0 ? data : method === 8 ? zlib.inflateRawSync(data) : null;
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

export function log(...a) {
  console.log(new Date().toISOString().slice(11, 19), ...a);
}

/** Load KEY=VALUE pairs from .env (local development only). */
export async function loadDotEnv() {
  try {
    const txt = await fs.readFile(path.join(ROOT, '.env'), 'utf8');
    for (const line of txt.split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {}
}

export const round = (n, d = 3) => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
