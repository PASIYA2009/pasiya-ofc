// YouTube on its OWN server (Render, see the separate pasiya-yt-server project).
// When YT_SERVER_URL + YT_SERVER_SECRET are set, every YouTube download / search / details API is answered by that server.
// When they are NOT set, the old built-in code runs exactly as before. Nothing else on this site changes.
import { HttpError, fetchT } from './util.js';

export const ytServerOn = (env) => !!(String(env.YT_SERVER_URL || '').trim() && String(env.YT_SERVER_SECRET || '').trim());
const isYouTubeUrl = (u) => { try { const h = new URL(String(u || '').trim()).hostname.replace(/^(www|m|music)\./, ''); return h === 'youtube.com' || h === 'youtu.be'; } catch { return false; } };

// public API path -> [path on the Render server, extra params, optional "only when" test]
export const YT_ROUTES = {
  '/api/scraper/youtube/search':   ['/v1/youtube/search'],
  '/api/scraper/youtube/details':  ['/v1/youtube/details'],
  '/api/scraper/youtube/download': ['/v1/youtube/download'],
  '/api/yt/mp4-dl':                ['/v1/youtube/download', { type: 'video' }],
  '/api/yt/mp3-dl':                ['/v1/youtube/download', { type: 'audio' }],
  '/api/yt/quality':               ['/v1/youtube/quality'],
  '/api/video/hd':                 ['/v1/youtube/hd', {}, (p) => isYouTubeUrl(p.url)]   // TikTok / Facebook / ... links stay on this site
};

async function call(env, upstream, body) {
  const url = String(env.YT_SERVER_URL).trim().replace(/\/+$/, '') + upstream;
  let last;
  // Render free servers sleep: the first call wakes them (up to ~50 s). One retry covers a 502/503 "waking up" answer.
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try {
      r = await fetchT(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': String(env.YT_SERVER_SECRET).trim() }, body: JSON.stringify(body) }, attempt ? 25000 : 50000);
    } catch {
      last = new HttpError(504, 'YouTube server did not answer (it may be waking up). Try again in a moment.');
      continue;
    }
    const d = await r.json().catch(() => null);
    if (!d && [502, 503, 504].includes(r.status) && attempt === 0) { last = new HttpError(503, 'YouTube server is waking up.'); continue; }
    if (!d) throw new HttpError(502, 'YouTube server sent an unreadable answer.');
    if (r.status === 401) throw new HttpError(502, 'YouTube server refused the secret. YT_SERVER_SECRET here must equal SHARED_SECRET on Render.');
    if (!r.ok || d.success === false) throw new HttpError(r.status >= 400 && r.status < 600 ? r.status : 502, d.error || 'YouTube server request failed.');
    const { success, ...rest } = d;
    return rest;
  }
  throw last;
}

// Wraps one endpoint definition: Render server when configured, the old code otherwise.
export function withYtServer(def) {
  const rule = YT_ROUTES[def.path];
  if (!rule) return def;
  const [upstream, extra = {}, only] = rule, own = def.run;
  return { ...def, run: (p, env, req) => (ytServerOn(env) && (!only || only(p)) ? call(env, upstream, { ...p, ...extra }) : own(p, env, req)) };
}
