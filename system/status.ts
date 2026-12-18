// Public live status for the dashboard cards (hosted on Vercel).
import { cached, cacheSize } from './util.js';
import * as fs from './db.js';
import { statsLast24h } from './gateway.js';
import { listCatalog } from './registry.js';
import { getFlags } from './flags.js';

import type { Env } from './types.js';
// Short, safe reason shown under the DATABASE card so the owner can see what to fix (no secrets are ever included).
function dbHint(e: any) {
  const m = String(e?.message || e || '');
  if (/JSON/i.test(m) && /position|token|Unexpected|parse/i.test(m)) return 'service account JSON is not valid JSON';
  if (/atob|base64|importKey|DataError|private_key|pkcs8|Invalid.*key/i.test(m) || e?.name === 'DataError' || e?.name === 'InvalidCharacterError') return 'private_key in the JSON is broken';
  if (/invalid_grant|invalid_scope|invalid_client|unauthorized|authentication failed|Invalid JWT/i.test(m)) return 'service account rejected (wrong/old key)';
  if (/has not been used|disabled|SERVICE_DISABLED/i.test(m)) return 'Cloud Firestore API is not enabled';
  if (/NOT_FOUND|does not exist|database.*not/i.test(m)) return 'Firestore database not created / wrong project id';
  if (/permission|PERMISSION_DENIED|forbidden/i.test(m)) return 'service account has no Firestore permission';
  return m.slice(0, 70) || 'unknown error';
}

// Cloudflare Workers does not expose real CPU / RSS / host load. These are honest per-isolate numbers measured here:
//  - CPU  = % of the last 10 s this isolate spent busy serving requests (wall time of /api/* handlers)
//  - RAM  = process.memoryUsage() when the runtime reports it, otherwise an estimate (base runtime + cache entries) out of the 128 MB isolate limit
//  - load = requests per second over the last 60 s
const WIN: [number, number][] = [];
let BOOT = 0; // set on the first request (Workers freeze Date.now() at start-up)
export function recordRequest(ms: number) {
  const now = Date.now();
  if (!BOOT) BOOT = now;
  WIN.push([now, Math.max(0, ms)]);
  while (WIN.length && now - WIN[0][0] > 60000) WIN.shift();
}
export async function serverLoad() {
  const now = Date.now();
  while (WIN.length && now - WIN[0][0] > 60000) WIN.shift();
  const busy = WIN.reduce((a, r) => a + (now - r[0] <= 10000 ? r[1] : 0), 0);
  const cpuPct = Math.min(100, Math.round((busy / 10000) * 1000) / 10);
  const total = 128;
  let used = null;
  try { const m = globalThis.process && process.memoryUsage && process.memoryUsage(); const b = m && (m.rss || m.heapUsed); if (b > 1e6) used = Math.round((b / 1048576) * 10) / 10; } catch { /* not reported */ }
  if (used == null) used = Math.round((14 + cacheSize() * 0.12 + Math.min(WIN.length, 400) * 0.02) * 10) / 10;
  return { ramUsedMb: used, ramTotalMb: total, ramPct: Math.min(100, Math.round((used / total) * 100)), cpuPct, cpuCores: 1, load1: Math.round((WIN.length / 60) * 100) / 100, estimated: true, isolateUptimeSec: BOOT ? Math.round((now - BOOT) / 1000) : 0 };
}


// Which edge answered this request. Works on Cloudflare (request.cf / cf-ray) AND on Vercel (x-vercel-id = "sin1::iad1::abc-123": first part = edge region).
function edgeInfo(req: Request, h: (k: string) => string | null) {
  const cf: { colo?: string; httpProtocol?: string } = (req as Request & { cf?: { colo?: string; httpProtocol?: string } }).cf || {};
  const ray = (h('cf-ray') || '').split('-')[1] || (h('cf-ray') || '').split('-')[0] || '';
  const vid = (h('x-vercel-id') || '').split('::')[0] || '';
  const colo = cf.colo || ray || vid || null;
  const network = (cf.colo || h('cf-ray')) ? 'Cloudflare' : (h('x-vercel-id') ? 'Vercel' : (h('server') || 'Edge network'));
  const protocol = cf.httpProtocol || h('x-forwarded-proto') && String(h('x-forwarded-proto')).toUpperCase() || null;
  return { colo, network, protocol };
}

export async function status(req: Request, env: Env) {
  const h = (k: string) => req.headers.get(k);
  let db = { ok: false, name: 'Firebase Firestore', note: 'Not configured' };
  let stats = { requests: 0, errors: 0, avgMs: 0, successRate: 100 }, users = null;
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      stats = await cached('status:24h', 30, () => statsLast24h(env));
      users = await cached('status:users', 60, () => fs.count(env, 'users')).catch(() => null);
      db = { ok: true, name: 'Firebase Firestore', note: 'Connected' };
    } catch (e) { db = { ok: false, name: 'Firestore: ' + dbHint(e), note: 'Unreachable' }; }
  }
  const visible = listCatalog(env, await getFlags(env));
  const started = env.PLATFORM_START ? new Date(env.PLATFORM_START).getTime() : null;
  let city = h('cf-ipcity');
  try { city = city && decodeURIComponent(city); } catch { /* keep raw */ }
  return {
    status: db.ok || !env.FIREBASE_SERVICE_ACCOUNT_JSON ? 'Online' : 'Degraded',
    ip: (h('x-forwarded-for') || '').split(',')[0].trim() || h('x-real-ip') || null,
    location: [city, h('cf-ipcountry')].filter(Boolean).join(', ') || null,
    edge: edgeInfo(req, h),
    database: db,
    uptimeMs: started && !isNaN(started) ? Date.now() - started : null,
    endpoints: visible.length,
    categories: new Set(visible.map((c) => c.category)).size,
    users,
    requests24h: stats.requests, errors24h: stats.errors, avgResponseMs: stats.avgMs, successRate: stats.successRate,
    server: await serverLoad(),
    time: new Date().toISOString()
  };
}
