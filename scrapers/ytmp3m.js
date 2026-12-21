// YouTube MP3 / MP4: ytmp3m.yt first (ported from scraper.ts to plain fetch, so it also runs on Workers), then the built-in sources
// (player API -> yt-dlp -> public mirrors) if ytmp3m.yt gives nothing.
// NOTE: the ytmp3m.yt endpoint below is NOT verified against the live site. Optional env YTMP3M_API = the real search URL.
import { HttpError, param } from '../system/util.js';
import { UA } from './_web.js';
import { ytId } from './download.js';
import { ytDownload } from './yt_quality.js';
import ytQualityEndpoints from './yt_quality.js';

const SITE = 'https://ytmp3m.yt';
const num = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;

async function search(env, id) {
  const r = await fetch(env.YTMP3M_API || SITE + '/api/ajax/search', {
    method: 'POST',
    headers: { 'User-Agent': UA, Origin: SITE, Referer: SITE + '/', 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: new URLSearchParams({ query: 'https://www.youtube.com/watch?v=' + id }),
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) throw new HttpError(502, `ytmp3m.yt answered ${r.status}.`);
  const data = await r.json().catch(() => null);
  const items = [];
  for (const [key, group] of Object.entries(data?.links || {})) {
    for (const x of Object.values(group || {})) {
      if (!/^https?:\/\//.test(x?.url || '')) continue;
      const audio = /mp3|m4a/i.test(x.ext || '') || /audio|mp3/i.test(key);
      items.push({ type: audio ? 'audio' : 'video', ext: x.ext || (audio ? 'mp3' : 'mp4'), quality: String(x.q || key), size: x.size || null, url: x.url });
    }
  }
  if (!items.length) throw new HttpError(502, 'ytmp3m.yt returned no download links.');
  return { title: data.title || null, items };
}

// exact quality, else the next lower one, else the lowest; no wanted value = best
function pick(items, type, want) {
  const list = items.filter((x) => x.type === type && (type === 'audio' || x.ext === 'mp4')).sort((a, b) => num(a.quality) - num(b.quality));
  if (!want) return list.at(-1);
  return [...list].reverse().find((x) => num(x.quality) <= want) || list[0];
}

async function get(p, env, type, want) {
  const id = ytId(p.url);
  let why;
  try {
    const info = await search(env, id);
    const f = pick(info.items, type, want);
    if (!f) throw new HttpError(502, `ytmp3m.yt has no ${type} format.`);
    const safe = String(info.title || 'youtube').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || 'youtube';
    return {
      platform: 'youtube',
      download: { title: info.title, filename: `${safe}.${f.ext}`, type, ext: f.ext, quality: f.quality, filesize: null, size: f.size, url: f.url, expiresInSec: null },
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, via: 'ytmp3m'
    };
  } catch (e) { why = e; }
  try {
    const res = await ytDownload({ url: p.url, type, quality: type === 'video' && want ? String(want) : '' }, env);
    return { ...res, via: 'built-in' };
  } catch (e) { throw new HttpError(e.status || 503, `ytmp3m: ${why.message} | built-in: ${e.message}`); }
}

export const ytmp3 = (p, env = {}) => get(p, env, 'audio', num(p.bitrate || p.quality));
export const ytmp4 = (p, env = {}) => get(p, env, 'video', num(p.quality));
export const ytAny = (p, env = {}) => (p.type === 'audio' ? ytmp3(p, env) : ytmp4(p, env));

async function ytdl(p, env = {}) {
  if (p.type === 'audio') return ytmp3(p, env);
  if (p.type === 'video') return ytmp4(p, env);
  const id = ytId(p.url);
  try {
    const { title, items } = await search(env, id);
    return { platform: 'youtube', id, title, video: items.filter((x) => x.type === 'video'), audio: items.filter((x) => x.type === 'audio'), via: 'ytmp3m' };
  } catch { return ytQualityEndpoints[0].run(p, env); }
}

const URL_P = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link (watch / youtu.be / shorts)');

export default [
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3', cost: 2, isNew: true, desc: 'Audio download link for a public YouTube video', params: [URL_P, param('bitrate', '128', 'Wanted kbps (empty = best)', false)], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4', cost: 2, isNew: true, desc: 'MP4 download link for a public YouTube video', params: [URL_P, param('quality', '720', '144 - 1080 (empty = best)', false)], run: ytmp4 },
  { path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, isNew: true, desc: 'No type = list formats, type=audio|video = download link', params: [URL_P, param('type', 'video', 'audio or video (empty = list)', false), param('quality', '720', 'Video height or audio kbps', false)], run: ytdl }
];
