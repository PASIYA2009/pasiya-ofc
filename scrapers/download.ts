// Download links for public videos, with NO key and NO yt-dlp, straight from the platforms' public data.
// Each endpoint returns a direct link to the file on the platform's own CDN (Vercel never streams the video itself).
// Best effort: sites change, and YouTube may refuse Vercel's datacenter IPs. For maximum reliability, host the separate
// yt-dlp service (pasiya-scraper-api) and set SCRAPER_URL + SCRAPER_SHARED_SECRET: when set, it answers these instead.
import { HttpError, fetchT, cached, param, errMsg } from '../system/util.js';
import { UA, safeUrl, ogDetails, page } from './_web.js';
import { jsonAfter } from './youtube.js';
import { ytdlpStreams } from './ytdlp.js';

import type { Env, Params } from '../system/types.js';
const truthy = (v: any) => v === true || v === 'true' || v === '1' || v === 1;
export const guard = (p: Params) => { if (!truthy(p.rightsConfirmed)) throw new HttpError(400, 'Set rightsConfirmed=true only if you own the media or have permission to download it.'); return p.type === 'audio' ? 'audio' : 'video'; };
// YouTube endpoints need no rightsConfirmed flag (same as the plain scraper): only type=audio / video is read.
export const ytGuard = (p: Params) => (p.type === 'audio' ? 'audio' : 'video');
const safeName = (s: string | null | undefined) => String(s || 'media').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'media';
export const out = (platform: string, title: string | null | undefined, type: string, ext: string, url: string): any => ({ platform, download: { title: title || null, filename: `${safeName(title)}.${ext}`, type, ext, filesize: null, url, expiresInSec: null } });

// ---- TikTok: public tikwm.com lookup (free, no key) ----
export async function tiktok(p: Params) {
  const type = guard(p), url = safeUrl(p.url, ['tiktok.com']);
  const d = await cached('dl:tt:' + url, 600, async () => {
    const r = await fetchT('https://www.tikwm.com/api/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA }, body: new URLSearchParams({ url, hd: '1' }) }, 20000);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.code !== 0 || !j.data) throw new HttpError(404, 'Video not found, private, or the lookup service refused it.');
    return j.data;
  });
  const file = type === 'audio' ? d.music : d.hdplay || d.play;
  if (!file) throw new HttpError(404, 'No downloadable file found for this video.');
  return out('tiktok', d.title, type, type === 'audio' ? 'mp3' : 'mp4', file.startsWith('http') ? file : 'https://www.tikwm.com' + file);
}

// ---- Facebook / Instagram: the public video file named in the page's own preview tags ----
export const social = (platform: any, label: string, hosts: any) => async (p: Params) => {
  const type = guard(p), url = safeUrl(p.url, hosts);
  const info = await cached('dl:' + platform + ':' + url, 600, () => ogDetails(url, label));
  if (!info.video) throw new HttpError(404, 'No public video file found (private post, photo post, or login required).');
  if (type === 'audio') throw new HttpError(400, 'Audio-only is not available for this platform. Use type=video.');
  return out(platform, info.title, 'video', 'mp4', info.video);
};

// ---- YouTube: the app-client player API returns direct stream links for most public videos ----
export function ytId(raw: unknown): string {
  const u = new URL(safeUrl(raw, ['youtube.com', 'youtu.be']));
  const id = u.hostname.endsWith('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1];
  if (!/^[\w-]{11}$/.test(id || '')) throw new HttpError(400, 'Could not find a video id in this YouTube link.');
  return id as string;
}
// YouTube blocks datacenter IPs for some app clients, so several official app clients are tried one after the other (the first one that gives playable links wins).
const YT_CLIENTS = [
  { id: '28', ver: '1.60.19', ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip', ctx: { clientName: 'ANDROID_VR', clientVersion: '1.60.19', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L', hl: 'en', gl: 'US' } },
  { id: '5', ver: '19.45.4', ua: 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)', ctx: { clientName: 'IOS', clientVersion: '19.45.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.1.0.22B83', hl: 'en', gl: 'US' } },
  { id: '3', ver: '19.09.37', ua: 'com.google.android.youtube/19.09.37 (Linux; U; Android 11) gzip', ctx: { clientName: 'ANDROID', clientVersion: '19.09.37', androidSdkVersion: 30, hl: 'en', gl: 'US' } }
];
const hasLinks = (d: any) => [...(d.streamingData?.formats || []), ...(d.streamingData?.adaptiveFormats || [])].some((f) => f.url);
// Extra source: the public watch page embeds the same player data (ytInitialPlayerResponse). Only plain `url` formats are used;
// signatureCipher formats are skipped because they need YouTube's player-JS decipher step and the bare url 403s without it.
// Never used after a 403 / 429 / login / age restriction (those errors are thrown before we get here).
async function ytWatchPage(id: string) {
  const html = await page('https://www.youtube.com/watch?v=' + id + '&hl=en&bpctr=9999999999&has_verified=1');
  const d = jsonAfter(html, 'ytInitialPlayerResponse');
  return d?.playabilityStatus?.status === 'OK' && hasLinks(d) ? d : null;
}
export const ytPlayer = (id: string) => cached('dl:yt:' + id, 600, async () => {
  let blocked = null;
  for (const c of YT_CLIENTS) {
    try {
      // Retry only transient upstream failures. Never retry 403/429: respect YouTube access
      // restrictions and rate limits instead of rotating identities or hammering the endpoint.
      let r: Response | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        r = await fetchT('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': c.ua, 'X-YouTube-Client-Name': c.id, 'X-YouTube-Client-Version': c.ver },
          body: JSON.stringify({ videoId: id, contentCheckOk: true, racyCheckOk: true, context: { client: c.ctx } })
        }, 9000);
        if (r.status < 500 || attempt === 1) break;
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      if (!r) continue;
      if (r.status === 403 || r.status === 429) {
        const err = new HttpError(503, r.status === 429
          ? 'YouTube rate-limited this request. Please wait and try again later.'
          : 'YouTube refused this server request. This restriction cannot be bypassed from this Worker.');
        (err as HttpError & { code?: string }).code = 'YOUTUBE_ACCESS_RESTRICTED';
        throw err;
      }
      if (!r.ok) continue;
      const d = await r.json();
      if (d.playabilityStatus?.status === 'OK' && hasLinks(d)) return d;
      if (d.playabilityStatus?.status === 'ERROR' || d.playabilityStatus?.status === 'UNPLAYABLE') return d;
      if (d.playabilityStatus?.status === 'LOGIN_REQUIRED' || d.playabilityStatus?.status === 'AGE_CHECK_REQUIRED') {
        const err = new HttpError(503, 'YouTube requires sign-in or age verification for this video.');
        (err as HttpError & { code?: string }).code = 'YOUTUBE_ACCESS_RESTRICTED';
        throw err;
      }
      blocked = blocked || d;
    } catch (e) { if ((e as { code?: string })?.code === 'YOUTUBE_ACCESS_RESTRICTED') throw e; /* next client on transient failure */ }
  }
  try { const w = await ytWatchPage(id); if (w) return w; } catch { /* page not readable: use the backups */ }
  if (blocked) return blocked;
  throw new HttpError(502, 'YouTube is not answering right now.');
});
// Backup answer in the same shape as the direct one (used when YouTube refuses this server: see ytFallback below).
async function ytBackupDownload(env: Env, id: string, type: string) {
  const f = await ytFallback(env, id, type);
  if (f.mirrors) {
    const m = f.mirrors;
    const pick = type === 'audio'
      ? [...m.audio].sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0]
      : [...m.video].sort((a, b) => (b.height || 0) - (a.height || 0))[0];
    if (!pick) throw new HttpError(503, type === 'audio' ? 'No audio stream was available from the backup service.' : 'No video-with-sound stream was available from the backup service.');
    const o = out('youtube', m.title, type, type === 'audio' ? 'm4a' : 'mp4', pick.url);
    o.download.filesize = pick.filesize || null; o.via = 'backup';
    return o;
  }
  const o = out('youtube', f.title, type, type === 'audio' ? 'mp3' : 'mp4', f.url);
  o.download.filesize = f.filesize || null; o.via = 'backup downloader';
  return o;
}
export async function youtube(p: Params, env: Env = {}) {
  const type = ytGuard(p), id = ytId(p.url);
  let direct = null, why = null;
  try {
    const d = await ytPlayer(id);
    const st = d.playabilityStatus?.status;
    if (st === 'ERROR' || st === 'UNPLAYABLE') throw new HttpError(404, 'Video not found or not available.');
    const sd = d.streamingData || {}, title = d.videoDetails?.title;
    let pick;
    if (type === 'audio') pick = (sd.adaptiveFormats || []).filter((f: any) => f.url && /^audio\/mp4/.test(f.mimeType || '')).sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0))[0];
    else pick = (sd.formats || []).filter((f: any) => f.url && /^video\/mp4/.test(f.mimeType || '')).sort((a: any, b: any) => (b.height || 0) - (a.height || 0))[0];
    if (pick) { direct = out('youtube', title, type, type === 'audio' ? 'm4a' : 'mp4', pick.url); direct.download.filesize = Number(pick.contentLength) || null; }
    else why = new HttpError(503, 'YouTube did not provide a directly usable stream URL for this video.');
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) throw e; // a really missing video is not a reason to try the backup
    why = e;
  }
  if (direct) return direct;
  // YouTube refuses most datacenter servers (Vercel / Cloudflare): fall back to yt-dlp (run inside this function), then public mirrors.
  try { return await ytBackupDownload(env, id, type); }
  catch (e) { throw new HttpError(503, `${(why as Error | undefined)?.message || 'YouTube refused this server.'} Backup: ${errMsg(e)}`); }
}

const DL = (ex: any) => [param('url', ex, 'Public video link'), param('rightsConfirmed', 'true', 'Must be true: you own the media or have permission to download it'), param('type', 'video', 'video or audio', false)];
const QUALITY = param('quality', '720', 'Optional: 144, 240, 360, 480, 720 or 1080 (empty = best). 480p+ may be video-only', false);
const dl = (site: any, name: string, ex: any, what: any, run: any) => ({ path: `/api/scraper/${site}/download`, remote: `${site}/download`, category: 'Social', name: `${name} download`, cost: 2, desc: `Download link for ${what}`, params: DL(ex), run });

export default [
  { ...dl('youtube', 'YouTube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'a public video (video or audio, or a chosen quality)', (p: Params, env: Env) => import('./yt_quality.js').then((m) => m.ytDownload(p, env))), params: [param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link'), param('type', 'video', 'video or audio', false), QUALITY] },
  dl('tiktok', 'TikTok', 'https://www.tiktok.com/@scout2015/video/6718335390845095173', 'a public TikTok video (video or audio)', tiktok),
  dl('facebook', 'Facebook', 'https://www.facebook.com/watch/?v=10153231379946729', 'a public Facebook video', social('facebook', 'Facebook', ['facebook.com', 'fb.watch'])),
  dl('instagram', 'Instagram', 'https://www.instagram.com/p/fA9uwTtkSN/', 'a public Instagram reel / video', social('instagram', 'Instagram', ['instagram.com']))
];

// ---- backup when YouTube refuses this server: yt-dlp first (see ytdlp.js), then public Piped mirrors ----
// Returns { mirrors: { title, video[], videoOnly[], audio[] } }.
const PIPED_HOSTS = ['https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de', 'https://api.piped.private.coffee'];
export async function ytFallback(env: Env = {}, id: string, type = 'video'): Promise<any> {
  let ytdlpErr: any = null;
  try { return { mirrors: await ytdlpStreams(env, id) }; }
  catch (e) { if ((e as HttpError)?.status === 404) throw e; ytdlpErr = e; }
  // public mirrors are asked all at once with a short timeout, so a dead mirror cannot eat the 30 s function limit
  const tryHost = async (h: any) => {
    const r = await fetchT(`${h}/streams/${id}`, { headers: { 'user-agent': UA } }, 5000);
    if (!r.ok) throw new Error('mirror ' + r.status);
    const d = await r.json();
    const map = (s: any) => ({ quality: s.quality || (s.height ? s.height + 'p' : 'audio'), height: s.height || 0, mime: s.mimeType || '', hasAudio: !s.videoOnly, bitrate: s.bitrate || 0, filesize: Number(s.contentLength) > 0 ? Number(s.contentLength) : null, url: s.url });
    const vs = (d.videoStreams || []).filter((s: any) => s.url && /^video\/mp4/.test(s.mimeType || '')).map(map);
    const audio = (d.audioStreams || []).filter((s: any) => s.url && /^audio\/mp4/.test(s.mimeType || '')).map(map);
    if (!vs.length && !audio.length) throw new Error('no streams');
    return { mirrors: { title: d.title || null, video: vs.filter((x: any) => x.hasAudio), videoOnly: vs.filter((x: any) => !x.hasAudio), audio } };
  };
  
  try { return await Promise.any(PIPED_HOSTS.map(tryHost)); } catch { /* no mirror answered */ }
  throw new HttpError(503, `yt-dlp: ${ytdlpErr?.message || 'not available'}; no public mirror answered either.`);
}
