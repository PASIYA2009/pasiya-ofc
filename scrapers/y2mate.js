// YouTube MP3 / MP4 through y2mate (analyze -> convert). Pure fetch(), so it runs on Cloudflare Workers (no axios, no yt-dlp).
// Flow:  analyzeV2 (video info + format keys `k`)  ->  convertV2 (vid + k  ->  direct `dlink`).
// Used as (1) the main source of /api/ytmp3, /api/ytmp4, /api/ytdl and (2) an extra backup for /api/yt/mp3-dl, /api/yt/mp4-dl and /api/scraper/youtube/download.
// Optional env: Y2MATE_HOSTS = comma separated mirrors, e.g. "https://www.y2mate.com,https://v48.www-y2mate.com" (tried in order).
import { HttpError, fetchT, param } from '../system/util.js';
import { UA } from './_web.js';
import { ytId } from './download.js';

const DEFAULT_HOSTS = ['https://www.y2mate.com'];
const hostsOf = (env = {}) => String(env.Y2MATE_HOSTS || '').split(',').map((h) => h.trim().replace(/\/+$/, '')).filter(Boolean).concat(DEFAULT_HOSTS).filter((h, i, a) => a.indexOf(h) === i);

const headers = (host) => ({
  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
  'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest', Accept: '*/*',
  Origin: host, Referer: host + '/'
});

async function post(host, path, body, ms = 20000) {
  const r = await fetchT(host + path, { method: 'POST', headers: headers(host), body: new URLSearchParams(body) }, ms);
  if (r.status === 403 || r.status === 429 || r.status === 503) throw new HttpError(503, `y2mate refused this server (${r.status}).`);
  if (!r.ok) throw new HttpError(502, `y2mate answered ${r.status}.`);
  const text = await r.text();
  try { return JSON.parse(text); } catch { throw new HttpError(502, 'y2mate sent an unreadable answer (it may be showing a bot-check page).'); }
}

const num = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
const sizeOf = (s) => String(s || '').trim() || null;

// y2mate sometimes answers `links` as { mp4: { "18": {...} } } and sometimes with arrays: both are handled.
const rows = (o) => (Array.isArray(o) ? o : Object.values(o || {})).filter((x) => x && x.k);

export function shapeAnalyze(d, id) {
  const links = d.links || {};
  const mp4 = rows(links.mp4).map((x) => ({ quality: (num(x.q || x.q_text || x.fquality) || 0) + 'p', height: num(x.q || x.q_text || x.fquality), size: sizeOf(x.size), k: x.k }))
    .filter((x) => x.height).sort((a, b) => a.height - b.height);
  const mp3 = rows(links.mp3 || links.mp3128 || {}).map((x) => ({ quality: (num(x.q || x.q_text || x.fquality) || 128) + 'kbps', bitrate: num(x.q || x.q_text || x.fquality) || 128, size: sizeOf(x.size), k: x.k }))
    .sort((a, b) => a.bitrate - b.bitrate);
  return { vid: d.vid || id, title: d.title || null, thumbnail: `https://i.ytimg.com/vi/${d.vid || id}/hqdefault.jpg`, mp4, mp3 };
}

export async function y2Analyze(env, id) {
  let last;
  for (const host of hostsOf(env)) {
    try {
      const d = await post(host, '/mates/analyzeV2/ajax', { k_query: 'https://www.youtube.com/watch?v=' + id, k_page: 'home', hl: 'en', q_auto: '0' });
      if (d.status !== 'ok' || !d.links) throw new HttpError(404, d.mess || 'y2mate could not read this video (private, removed or age-restricted).');
      const info = shapeAnalyze(d, id);
      if (!info.mp4.length && !info.mp3.length) throw new HttpError(404, 'y2mate returned no formats for this video.');
      return { ...info, host };
    } catch (e) { if (e?.status === 404) throw e; last = e; }
  }
  throw last || new HttpError(502, 'y2mate is not reachable.');
}

export async function y2Convert(env, host, vid, k) {
  const hs = [host, ...hostsOf(env)].filter((h, i, a) => h && a.indexOf(h) === i);
  let last;
  for (const h of hs) {
    try {
      const d = await post(h, '/mates/convertV2/ajax', { vid, k }, 40000);
      if (d.status === 'ok' && d.dlink) return String(d.dlink);
      last = new HttpError(502, d.mess || 'y2mate could not create the download link.');
    } catch (e) { last = e; }
  }
  throw last;
}

// closest wanted quality: exact match, else the next lower one, else the lowest available
function pickMp4(list, want) {
  if (!list.length) return null;
  if (!want) return list[list.length - 1];
  return [...list].reverse().find((x) => x.height <= want) || list[0];
}
function pickMp3(list, want) {
  if (!list.length) return null;
  if (!want) return list[list.length - 1];
  return list.find((x) => x.bitrate >= want) || list[list.length - 1];
}

// type: 'audio' | 'video'; want: bitrate (audio) or height (video), 0 = best
export async function y2Download(env, id, type, want = 0) {
  const info = await y2Analyze(env, id);
  const pick = type === 'audio' ? pickMp3(info.mp3, want) : pickMp4(info.mp4, want);
  if (!pick) throw new HttpError(404, `y2mate has no ${type === 'audio' ? 'MP3' : 'MP4'} format for this video.`);
  const url = await y2Convert(env, info.host, info.vid, pick.k);
  const ext = type === 'audio' ? 'mp3' : 'mp4';
  const safe = String(info.title || 'youtube').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'youtube';
  return {
    platform: 'youtube',
    download: { title: info.title, filename: `${safe}.${ext}`, type, ext, quality: pick.quality, filesize: null, size: pick.size, hasAudio: true, url, expiresInSec: null },
    thumbnail: info.thumbnail, via: 'y2mate'
  };
}

const URL_P = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link (watch / youtu.be / shorts)');

async function ytmp3(p, env = {}) {
  const id = ytId(p.url), want = num(p.bitrate || p.quality);
  try { return await y2Download(env, id, 'audio', want); }
  catch (e) {
    if (e?.status === 404) throw e;
    const { youtube } = await import('./download.js'); // built-in sources as backup
    try { const r = await youtube({ ...p, type: 'audio' }, env); return { ...r, via: r.via || 'backup' }; }
    catch (e2) { throw new HttpError(503, `y2mate: ${e.message} | backup: ${e2.message}`); }
  }
}

async function ytmp4(p, env = {}) {
  const id = ytId(p.url), want = num(p.quality);
  try { return await y2Download(env, id, 'video', want); }
  catch (e) {
    if (e?.status === 404) throw e;
    const { ytDownload } = await import('./yt_quality.js');
    try { const r = await ytDownload({ ...p, type: 'video' }, env); return { ...r, via: 'backup' }; }
    catch (e2) { throw new HttpError(503, `y2mate: ${e.message} | backup: ${e2.message}`); }
  }
}

// No type  -> list of every MP3 / MP4 format (title, thumbnail, sizes).  type=audio|video -> the final download link, same as /ytmp3 or /ytmp4.
async function ytdl(p, env = {}) {
  if (p.type === 'audio') return ytmp3(p, env);
  if (p.type === 'video') return ytmp4(p, env);
  const id = ytId(p.url), info = await y2Analyze(env, id);
  return {
    platform: 'youtube', id, title: info.title, thumbnail: info.thumbnail,
    video: info.mp4.map(({ k, ...x }) => x), audio: info.mp3.map(({ k, ...x }) => x),
    usage: 'Add type=video&quality=720 (144 / 240 / 360 / 480 / 720 / 1080) or type=audio&bitrate=128 (64 / 128 / 192 / 256 / 320) to get the download link.'
  };
}

export default [
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3', cost: 2, isNew: true, desc: 'MP3 download link for a public YouTube video (bitrate 64 / 128 / 192 / 256 / 320 kbps)',
    params: [URL_P, param('bitrate', '128', '64, 128, 192, 256 or 320 (empty = best available)', false)], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4', cost: 2, isNew: true, desc: 'MP4 (video + sound) download link for a public YouTube video (144p - 1080p)',
    params: [URL_P, param('quality', '720', '144, 240, 360, 480, 720 or 1080 (empty = best available)', false)], run: ytmp4 },
  { path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, isNew: true, desc: 'All-in-one: no type = list every MP3 / MP4 format, type=audio|video = the download link',
    params: [URL_P, param('type', 'video', 'audio or video (empty = just list the formats)', false), param('quality', '720', 'Video height, or audio bitrate when type=audio', false)], run: ytdl }
];
