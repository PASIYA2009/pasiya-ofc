// YouTube downloads from app.ytsave.to: POST /proxy.php lists the formats, then an SSE stream on the same
// path returns the direct link of one format. Uses plain fetch, so it needs no axios / eventsource.
import { HttpError, fetchT, param } from '../system/util.js';
import { ytId } from './download.js';

const BASE = 'https://app.ytsave.to';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';
const HEADERS = (env = {}) => ({
  'User-Agent': UA,
  Origin: BASE,
  Referer: BASE + '/en4/',
  ...(env.YTSAVE_COOKIE ? { Cookie: String(env.YTSAVE_COOKIE) } : {})
});
const TOKEN = /\b\d{10}\.[0-9a-f]{8}\.[0-9a-f]{32}\b/i;

// Prefer an explicitly configured token; otherwise obtain a fresh token from YTSAVE.
// Never ship an expired token or a browser clearance cookie inside the source code.
export async function token(env = {}) {
  if (env.YTSAVE_DT) return String(env.YTSAVE_DT).trim();
  const r = await fetchT(BASE + '/en4/', { headers: HEADERS(env) }, 10000);
  const dt = r.ok ? (await r.text()).match(TOKEN)?.[0] : null;
  if (!dt) throw new HttpError(502, 'Could not obtain a fresh YTSAVE token. Check YTSAVE availability or configure YTSAVE_DT.');
  return dt;
}

const height = (m) => {
  const q = String(m.mediaQuality || '').match(/(\d{3,4})p/i);
  if (q) return Number(q[1]);
  const r = String(m.mediaRes || '').match(/(\d+)\s*[x×]\s*(\d+)/i);
  return r ? Math.min(Number(r[1]), Number(r[2])) : 0;
};

export async function search(url, dt, env = {}) {
  const r = await fetchT(BASE + '/proxy.php', {
    method: 'POST',
    headers: { ...HEADERS(env), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ url, dt })
  }, 20000);
  if (!r.ok) throw new HttpError(502, `ytsave is not answering (HTTP ${r.status}).`);
  const api = (await r.json().catch(() => null))?.api;
  if (!api?.mediaItems?.length) throw new HttpError(502, 'ytsave returned no media items (the dt token may have expired).');
  return {
    title: api.title || null,
    thumbnail: api.imagePreviewUrl || null,
    channel: api.userInfo?.name || null,
    duration: api.mediaItems[0].mediaDuration || null,
    formats: api.mediaItems.map((m) => {
      const type = String(m.type).toLowerCase() === 'audio' ? 'audio' : 'video';
      return {
        type,
        quality: m.mediaQuality || null,
        height: type === 'audio' ? 0 : height(m),
        ext: String(m.mediaExtension || (type === 'audio' ? 'mp3' : 'mp4')).toLowerCase(),
        filesize: m.mediaFileSize || null,
        mediaId: m.mediaId
      };
    })
  };
}

// Reads the event stream until it reports status "completed" with a fileUrl.
export async function resolve(mediaId, dt, ms = 45000, env = {}) {
  const r = await fetchT(`${BASE}/proxy.php?id=${encodeURIComponent(mediaId)}&dt=${encodeURIComponent(dt)}`,
    { headers: { ...HEADERS(env), Accept: 'text/event-stream' } }, ms);
  if (!r.ok || !r.body) throw new HttpError(502, `ytsave could not prepare the link (HTTP ${r.status}).`);
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buf += done ? '\n' : value;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        let d; try { d = JSON.parse(line.slice(5)); } catch { continue; }
        if (d?.status === 'completed' && d.fileUrl) return d.fileUrl;
      }
      if (done) break;
    }
  } catch {
    throw new HttpError(504, 'ytsave took too long to prepare the file.');
  } finally {
    reader.cancel().catch(() => {});
  }
  throw new HttpError(502, 'ytsave closed the stream without a download link.');
}

async function load(p, env) {
  const id = ytId(p.url);
  const dt = await token(env);
  const info = await search('https://www.youtube.com/watch?v=' + id, dt, env);
  return { id, dt, ...info, thumbnail: info.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
}

// Highest video at or below the wanted height; if there is none, the smallest one above it.
function pick(list, want) {
  const sorted = [...list].sort((a, b) => b.height - a.height);
  return !want ? sorted[0] : sorted.find((f) => f.height <= want) || sorted.at(-1);
}

async function get(p, env, type, want) {
  const v = await load(p, env);
  // mp4 first, so that at equal height it wins over webm.
  const list = v.formats.filter((f) => f.type === type).sort((a, b) => (b.ext === 'mp4') - (a.ext === 'mp4'));
  if (!list.length) throw new HttpError(404, `ytsave has no ${type} link for this video.`);
  const f = type === 'audio' ? list.find((x) => x.ext === 'mp3') || list[0] : pick(list, want);
  const url = await resolve(f.mediaId, v.dt, 45000, env);
  const safe = String(v.title || 'youtube').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || 'youtube';
  return {
    platform: 'youtube',
    download: { title: v.title, filename: `${safe}.${f.ext}`, type, ext: f.ext, quality: f.quality, filesize: f.filesize, url, expiresInSec: null },
    thumbnail: v.thumbnail, duration: v.duration || null, via: 'ytsave'
  };
}

// Listing does not resolve links: each one is a separate slow stream. Ask /api/ytmp4?quality= or /api/ytmp3 for the link.
async function all(p, env) {
  const v = await load(p, env);
  return { platform: 'youtube', id: v.id, title: v.title, duration: v.duration || null, thumbnail: v.thumbnail, formats: v.formats.map(({ height, mediaId, ...f }) => f), via: 'ytsave' };
}

const num = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
export const ytmp3 = (p, env) => get(p, env, 'audio', 0);
export const ytmp4 = (p, env) => get(p, env, 'video', num(p.quality));
export const ytAny = (p, env) => (p.type === 'audio' ? ytmp3(p, env) : ytmp4(p, env));
const ytdl = (p, env) => (p.type ? ytAny(p, env) : all(p, env));

const URL_P = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link (watch / youtu.be / shorts)');
const Q = param('quality', '720', 'Wanted height, e.g. 360, 720, 1080 (empty = best)', false);

export default [
  // Backwards-compatible legacy route; the old generic YouTube downloader implementation was removed.
  { path: '/api/scraper/youtube/download', category: 'Social', name: 'YouTube download', cost: 2, noProbe: true, desc: 'Legacy route backed by the YTSAVE downloader', params: [URL_P, param('type', 'video', 'video or audio', false), Q], run: (p, env) => ytAny({ ...p, type: p.type || 'video' }, env) },
  { path: '/api/yt/quality', category: 'Social', name: 'YouTube All Qualities', cost: 1, isNew: true, noProbe: true, desc: 'All available qualities for a public YouTube video (no links)', params: [URL_P], run: all },
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3', cost: 2, isNew: true, noProbe: true, desc: 'Audio download link for a public YouTube video', params: [URL_P], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4', cost: 2, isNew: true, noProbe: true, desc: 'Video download link for a public YouTube video', params: [URL_P, Q], run: ytmp4 },
  { path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, isNew: true, noProbe: true, desc: 'No type = list all qualities, type=audio|video = one link', params: [URL_P, param('type', 'video', 'audio or video (empty = list)', false), Q], run: ytdl }
];
