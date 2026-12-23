// YouTube downloads scraped from app.ytsave.to (no key). Uses plain fetch, so it needs no axios / cheerio.
import { HttpError, fetchT, param, stripHtml, decodeEntities } from '../system/util.js';
import { ytId } from './download.js';

const BASE = 'https://app.ytsave.to';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
  'X-Requested-With': 'XMLHttpRequest',
  Origin: BASE,
  Referer: BASE + '/en4/'
};

// POST /ajax/search first, then the GET fallback.
export async function search(url) {
  const tries = [
    () => fetchT(BASE + '/ajax/search', { method: 'POST', headers: HEADERS, body: new URLSearchParams({ query: url, vt: 'home' }) }, 20000),
    () => fetchT(BASE + '/api/ajax/search?query=' + encodeURIComponent(url), { headers: HEADERS }, 20000)
  ];
  let why = '';
  for (const go of tries) {
    try {
      const r = await go();
      if (r.ok) return await r.text();
      why ||= 'HTTP ' + r.status;
    } catch (e) { why ||= e.message; }
  }
  throw new HttpError(502, 'ytsave is not answering (' + why + ').');
}

const attr = (tag, name) => decodeEntities(tag.match(new RegExp('\\s' + name + '\\s*=\\s*(["\'])([\\s\\S]*?)\\1', 'i'))?.[2] || '');
const byClass = (html, cls) => stripHtml(html.match(new RegExp('<(\\w+)[^>]*class\\s*=\\s*["\'](?:[^"\']*\\s)?(?:' + cls + ')(?:\\s[^"\']*)?["\'][^>]*>([\\s\\S]*?)</\\1>', 'i'))?.[2]);
// A link only counts when it (or its table row / list item) names a format or quality, so menu and ad links are skipped.
const MEDIA = /\b(mp4|mp3|m4a|webm|audio)\b|\d{3,4}p\b|\d{2,3}\s?kbps/i;

export function parse(body) {
  let html = body, data = null;
  try { data = JSON.parse(body); html = [data.html, data.data, data].find((x) => typeof x === 'string') || ''; } catch { /* plain HTML */ }

  const formats = [], seen = new Set();
  const blocks = html.match(/<(tr|li)\b[\s\S]*?<\/\1>|<(a|button)\b[\s\S]*?<\/\2>/gi) || [];
  for (const block of blocks) {
    const row = stripHtml(block);
    for (const [, , open, inner] of block.matchAll(/(<(a|button)\b([^>]*)>)([\s\S]*?)<\/\2>/gi).map((m) => [m[0], m[2], m[1], m[4]])) {
      let url = attr(open, 'href');
      if (!/^(https?:)?\/\//i.test(url)) url = attr(open, 'data-href');
      if (url.startsWith('//')) url = 'https:' + url;
      if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
      const text = stripHtml(inner);
      const label = MEDIA.test(text) ? text : row;
      if (!MEDIA.test(label + ' ' + url)) continue;
      const hint = (label + ' ' + url).toLowerCase();
      const audio = /mp3|m4a|audio|kbps/.test(label.toLowerCase()) || /mp3|m4a/.test(url.toLowerCase());
      seen.add(url);
      formats.push({
        quality: label.match(/\d{3,4}p|\d{2,3}\s?kbps/i)?.[0] || (audio ? 'audio' : 'video'),
        height: audio ? 0 : parseInt(label.match(/(\d{3,4})p/i)?.[1] || '0', 10),
        type: audio ? 'audio' : 'video',
        ext: audio ? (hint.includes('m4a') ? 'm4a' : 'mp3') : (hint.includes('webm') ? 'webm' : 'mp4'),
        url
      });
    }
  }
  return {
    title: byClass(html, 'title|video-title') || stripHtml(html.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1]) || (typeof data?.title === 'string' ? data.title : ''),
    duration: byClass(html, 'duration|time'),
    thumbnail: attr(html.match(/<img\b[^>]*>/i)?.[0] || '', 'src'),
    formats,
    keys: data && typeof data === 'object' ? Object.keys(data) : []
  };
}

async function load(p) {
  const id = ytId(p.url);
  const info = parse(await search('https://www.youtube.com/watch?v=' + id));
  if (!info.formats.length) throw new HttpError(502, 'ytsave returned no download links' + (info.keys.length ? ' (reply fields: ' + info.keys.join(', ') + ')' : '') + '.');
  return { id, ...info, title: info.title || null, thumbnail: info.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
}

// Highest video at or below the wanted height; if there is none, the smallest one above it.
function pick(list, want) {
  const sorted = [...list].sort((a, b) => b.height - a.height);
  return !want ? sorted[0] : sorted.find((f) => f.height <= want) || sorted.at(-1);
}

async function get(p, type, want) {
  const v = await load(p);
  const list = v.formats.filter((f) => f.type === type);
  if (!list.length) throw new HttpError(404, `ytsave has no ${type} link for this video.`);
  const f = type === 'audio' ? list.find((x) => x.ext === 'mp3') || list[0] : pick(list, want);
  const safe = String(v.title || 'youtube').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || 'youtube';
  return {
    platform: 'youtube',
    download: { title: v.title, filename: `${safe}.${f.ext}`, type, ext: f.ext, quality: f.quality, filesize: null, url: f.url, expiresInSec: null },
    thumbnail: v.thumbnail, duration: v.duration || null, via: 'ytsave'
  };
}

async function all(p) {
  const v = await load(p);
  return { platform: 'youtube', id: v.id, title: v.title, duration: v.duration || null, thumbnail: v.thumbnail, formats: v.formats.map(({ height, ...f }) => f), via: 'ytsave' };
}

const num = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
export const ytmp3 = (p) => get(p, 'audio', 0);
export const ytmp4 = (p) => get(p, 'video', num(p.quality));
export const ytAny = (p) => (p.type === 'audio' ? ytmp3(p) : ytmp4(p));
const ytdl = (p) => (p.type ? ytAny(p) : all(p));

const URL_P = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link (watch / youtu.be / shorts)');
const Q = param('quality', '720', 'Wanted height, e.g. 360, 720, 1080 (empty = best)', false);

export default [
  { path: '/api/yt/quality', category: 'Social', name: 'YouTube All Qualities', cost: 1, isNew: true, noProbe: true, desc: 'All download links for a public YouTube video', params: [URL_P], run: all },
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3', cost: 2, isNew: true, noProbe: true, desc: 'Audio download link for a public YouTube video', params: [URL_P], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4', cost: 2, isNew: true, noProbe: true, desc: 'Video download link for a public YouTube video', params: [URL_P, Q], run: ytmp4 },
  { path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, isNew: true, noProbe: true, desc: 'No type = list all links, type=audio|video = one link', params: [URL_P, param('type', 'video', 'audio or video (empty = list)', false), Q], run: ytdl }
];
