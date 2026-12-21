// YouTube downloads through ytmp3m.yt ONLY (ported from scraper.ts to plain fetch, so it also runs on Workers). No fallback sources.
// NOTE: the search endpoint comes from scraper.ts and is NOT verified against the live site. Optional env YTMP3M_API = the real URL.
import { HttpError, param } from '../system/util.js';
import { UA } from './_web.js';
import { ytId } from './download.js';

const SITE = 'https://ytmp3m.yt';
const num = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;

async function search(env, id) {
  let r;
  try {
    r = await fetch(env.YTMP3M_API || SITE + '/api/ajax/search', {
    method: 'POST',
    headers: { 'User-Agent': UA, Origin: SITE, Referer: SITE + '/', 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: new URLSearchParams({ query: 'https://www.youtube.com/watch?v=' + id }),
    signal: AbortSignal.timeout(20000)
    });
  } catch (e) { throw new HttpError(502, `Could not reach ytmp3m.yt (${e?.cause?.code || e?.name || 'network error'}).`); }
  const text = await r.text();
  const seen = text.slice(0, 120).replace(/\s+/g, ' ');
  if (!r.ok) throw new HttpError(502, `ytmp3m.yt answered ${r.status}: ${seen}`);
  let data; try { data = JSON.parse(text); } catch { throw new HttpError(502, `ytmp3m.yt sent a non-JSON answer: ${seen}`); }
  const items = [];
  for (const [key, group] of Object.entries(data?.links || {})) {
    for (const x of Object.values(group || {})) {
      if (!/^https?:\/\//.test(x?.url || '')) continue;
      const audio = /mp3|m4a/i.test(x.ext || '') || /audio|mp3/i.test(key);
      items.push({ type: audio ? 'audio' : 'video', ext: x.ext || (audio ? 'mp3' : 'mp4'), quality: String(x.q || key), size: x.size || null, url: x.url });
    }
  }
  if (!items.length) throw new HttpError(502, `ytmp3m.yt returned no download links: ${seen}`);
  return { title: data.title || null, items };
}

// exact quality, else the next lower one, else the lowest; no wanted value = best
function pick(items, type, want) {
  const list = items.filter((x) => x.type === type && (type === 'audio' || x.ext === 'mp4')).sort((a, b) => num(a.quality) - num(b.quality));
  if (!want) return list.at(-1);
  return [...list].reverse().find((x) => num(x.quality) <= want) || list[0];
}

async function get(p, env, type, want) {
  const id = ytId(p.url), info = await search(env, id);
  const f = pick(info.items, type, want);
  if (!f) throw new HttpError(502, `ytmp3m.yt has no ${type} format.`);
  const safe = String(info.title || 'youtube').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || 'youtube';
  return {
    platform: 'youtube',
    download: { title: info.title, filename: `${safe}.${f.ext}`, type, ext: f.ext, quality: f.quality, filesize: null, size: f.size, url: f.url, expiresInSec: null },
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, via: 'ytmp3m'
  };
}

// every format of one video (also used by /api/yt/quality, /api/ytdl and /api/video/hd)
export async function ytmList(p, env = {}) {
  const id = ytId(p.url), { title, items } = await search(env, id);
  return { id, title, items };
}
async function formats(p, env = {}) {
  const { id, title, items } = await ytmList(p, env);
  return { platform: 'youtube', id, title, video: items.filter((x) => x.type === 'video'), audio: items.filter((x) => x.type === 'audio'), via: 'ytmp3m' };
}

export const ytmp3 = (p, env = {}) => get(p, env, 'audio', num(p.bitrate || p.quality));
export const ytmp4 = (p, env = {}) => get(p, env, 'video', num(p.quality));
export const ytAny = (p, env = {}) => (p.type === 'audio' ? ytmp3(p, env) : ytmp4(p, env));

async function ytdl(p, env = {}) {
  if (p.type === 'audio') return ytmp3(p, env);
  if (p.type === 'video') return ytmp4(p, env);
  return formats(p, env);
}

const URL_P = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link (watch / youtu.be / shorts)');

export default [
  { path: '/api/yt/quality', category: 'Social', name: 'YouTube All Qualities', cost: 2, isNew: true, desc: 'Every format of a public YouTube video', params: [URL_P], run: formats },
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3', cost: 2, isNew: true, desc: 'Audio download link for a public YouTube video', params: [URL_P, param('bitrate', '128', 'Wanted kbps (empty = best)', false)], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4', cost: 2, isNew: true, desc: 'MP4 download link for a public YouTube video', params: [URL_P, param('quality', '720', '144 - 1080 (empty = best)', false)], run: ytmp4 },
  { path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, isNew: true, desc: 'No type = list formats, type=audio|video = download link', params: [URL_P, param('type', 'video', 'audio or video (empty = list)', false), param('quality', '720', 'Video height or audio kbps', false)], run: ytdl }
];
