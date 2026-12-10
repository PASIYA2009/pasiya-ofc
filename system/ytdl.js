// YouTube via ytdl-core INSIDE this Vercel project (no separate server).
// 1) the API makes a signed link  /api/yt-file?t=...   (ytLink)
// 2) api/yt-file.js verifies it and streams the file (readLink + loadYtdl)
import { HttpError } from './util.js';
import { ytdlpEnabled, ytdlpTitle } from './ytdlp.js';

const enc = new TextEncoder();
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const secretOf = (env) => {
  const s = env.YT_LINK_SECRET || env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!s) throw new HttpError(503, 'Set YT_LINK_SECRET (any long random text) in the Vercel environment variables.');
  return s;
};
async function hmac(env, body) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secretOf(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(body)));
}

export const LINK_TTL_SEC = 600;
export async function makeToken(env, data) {
  const body = b64u(JSON.stringify({ ...data, e: Date.now() + LINK_TTL_SEC * 1000 }));
  return body + '.' + (await hmac(env, body));
}
export async function readToken(env, t) {
  const [body, sig] = String(t || '').split('.');
  if (!body || !sig || sig !== (await hmac(env, body))) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url').toString()); return d.e > Date.now() ? d : null; } catch { return null; }
}

// tests can put a fake in globalThis.__ytdl
export async function loadYtdl() {
  if (globalThis.__ytdl) return globalThis.__ytdl;
  process.env.YTDL_NO_UPDATE = '1';   // skip ytdl-core's own update check (extra network call)
  try { const m = await import('@distube/ytdl-core'); return m.default || m; }
  catch { throw new HttpError(503, 'ytdl-core is not installed on this server.'); }
}

export const cleanName = (t) => (String(t || 'video').replace(/[^\p{L}\p{M}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80)) || 'video';

// Result in the same shape as every other download endpoint. Engine order: yt-dlp (system/ytdlp.js) -> ytdl-core.
export async function ytLink(p, env, origin, type) {
  const url = String(p.url || '').trim();
  const height = parseInt(String(p.quality || '').replace(/\D/g, ''), 10) || 0;
  let title = null, engine = null, why = null;
  if (ytdlpEnabled(env)) {
    try { title = await ytdlpTitle(url, env); engine = 'ytdlp'; }
    catch (e) { if (e?.status === 400) throw e; why = e; }
  }
  if (!engine) {
    const ytdl = await loadYtdl().catch((e) => { throw why || e; });
    if (!url || !ytdl.validateURL(url)) throw new HttpError(400, 'url must be a valid YouTube link.');
    try { title = (await ytdl.getBasicInfo(url)).videoDetails?.title || null; engine = 'ytdl'; }
    catch (e) { throw new HttpError(502, why ? why.message : 'YouTube lookup failed: ' + String(e?.message || e).slice(0, 140)); }
  }
  const ext = type === 'audio' ? 'm4a' : 'mp4';
  return { platform: 'youtube', via: engine === 'ytdlp' ? 'yt-dlp' : 'ytdl-core', download: { title, filename: `${cleanName(title)}.${ext}`, type, ext, filesize: null, url: origin + '/api/yt-file?t=' + (await makeToken(env, { u: url, y: type, h: height, g: engine })), expiresInSec: LINK_TTL_SEC } };
}
