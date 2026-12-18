// Shared helpers for the whole project (system + scrapers). Dependency-free.
import type { ParamDoc } from './types.js';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export const CREATOR = 'Pasidu Eshan';
export const SITE = 'PASIYA API';
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-API-Key',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Max-Age': '86400'
};
export const json = (data: any, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS, ...extra } });

/** Message of anything that was thrown (Error or not). */
export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e ?? ''));

export const stamp = () => new Date().toISOString();
const enc = new TextEncoder();
export const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export const randomHex = (bytes = 24) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
export const clamp = (n: unknown, lo: number, hi: number, d?: any) => { const x = Number(n); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.trunc(x))) : d; };

// ---- endpoint description helpers (used by every scraper file) ----
export const param = (name: string, example: string, desc: string, required = true): ParamDoc => ({ name, example, desc, required });

// ---- text helpers ----
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
export function decodeEntities(s: string) {
  return String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}
export const stripHtml = (s: string) => decodeEntities(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// ---- fetch with timeout ----
export async function fetchT(url: string | URL, opts: RequestInit = {}, ms = 12000): Promise<Response> {
  try {
    return await fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new HttpError(504, 'Upstream service took too long to answer.');
    throw new HttpError(502, 'Could not reach the upstream service.');
  }
}

// ---- cache with "stale if error" (per server instance memory) ----
// Fresh copy lives `ttlSec`. If the 3rd-party site is down, the last good copy (up to 7 days) is served instead.
const mem = new Map<string, { v: any; exp: number; stale: number }>();
const MEM_MAX = 300;
export const cacheSize = () => mem.size;
const STALE_MS = 7 * 86400_000;
export async function cached<T = any>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = mem.get(key);
  if (hit && hit.exp > now) return hit.v;
  let v: T;
  try { v = await fn(); }
  catch (e) {
    // Only upstream/network failures fall back to old data; "not found" / bad input must still reach the caller.
    if (e instanceof HttpError && e.status >= 400 && e.status < 500 && e.status !== 429) throw e;
    if (hit && hit.stale > now) return hit.v;
    throw e;
  }
  if (mem.size >= MEM_MAX) mem.delete(mem.keys().next().value as string);
  mem.set(key, { v, exp: now + ttlSec * 1000, stale: now + STALE_MS });
  return v;
}

// ---- YouTube link -> 11-character video id (accepts watch, youtu.be, shorts, embed, music.youtube.com links or a bare id) ----
export function ytId(input: string) {
  const t = String(input || '').trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  let u; try { u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t); } catch { return null; }
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (h === 'youtu.be') id = u.pathname.split('/')[1];
  else if (h === 'youtube.com' || h === 'youtube-nocookie.com') id = u.pathname === '/watch' ? u.searchParams.get('v') : (u.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/) || [])[1];
  return /^[\w-]{11}$/.test(id || '') ? id : null;
}
