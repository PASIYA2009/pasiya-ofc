// YouTube downloads through the y4dl conversion endpoint supplied by the project owner.
// This replaces the previous Apify-backed YouTube downloader. No API key is assumed.
import { HttpError, fetchT, param } from '../system/util.js';
import { ytId } from './download.js';

const ENDPOINT = 'https://www.y4dl.com/api/convert';
const HEIGHTS = [144, 240, 360, 480, 720, 1080, 1440, 2160];
const clean = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || 'youtube';
const num = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
const qualityNum = (s) => num(s);

async function convert(url) {
  let r;
  try {
    r = await fetchT(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://www.y4dl.com/'
      },
      body: JSON.stringify({ url })
    }, 30000);
  } catch {
    throw new HttpError(502, 'YouTube converter is not reachable right now.');
  }
  const data = await r.json().catch(() => null);
  if (!r.ok || !data) {
    throw new HttpError(r.status === 404 ? 404 : 502, data?.message || data?.error || `YouTube converter returned HTTP ${r.status}.`);
  }
  if (data.error || data.success === false) throw new HttpError(502, data.message || data.error || 'YouTube conversion failed.');
  return data.data && typeof data.data === 'object' ? data.data : data;
}

function normalize(data) {
  const videos = (Array.isArray(data.videos) ? data.videos : Array.isArray(data.formats) ? data.formats.filter(x => String(x.mimeType || x.format || '').includes('video') || x.type === 'video') : [])
    .filter(x => x && x.url)
    .map(x => ({
      quality: String(x.quality || (x.height ? `${x.height}p` : 'Unknown')),
      height: num(x.height || x.quality),
      format: String(x.format || x.ext || 'mp4').replace(/^\./, ''),
      url: x.url,
      filesize: x.filesize || x.size || null,
      hasAudio: x.hasAudio ?? true
    }));
  const audios = (Array.isArray(data.audio) ? data.audio : Array.isArray(data.audios) ? data.audios : Array.isArray(data.formats) ? data.formats.filter(x => String(x.mimeType || x.format || '').includes('audio') || x.type === 'audio') : [])
    .filter(x => x && x.url)
    .map(x => ({
      quality: String(x.quality || (x.bitrate ? `${x.bitrate} kbps` : 'Original')),
      format: String(x.format || x.ext || 'mp3').replace(/^\./, ''),
      url: x.url,
      filesize: x.filesize || x.size || null
    }));
  return { title: data.title || data.videoTitle || null, duration: data.duration || null, thumbnail: data.thumbnail || data.thumbnailUrl || null, videos, audios };
}

async function get(p, type, requestedQuality = 0) {
  const id = ytId(p.url);
  const data = normalize(await convert(`https://www.youtube.com/watch?v=${id}`));
  const list = type === 'audio' ? data.audios : data.videos;
  if (!list.length) throw new HttpError(404, `No ${type === 'audio' ? 'audio' : 'video'} download links were returned by the converter.`);
  let selected;
  if (type === 'audio') {
    selected = [...list].sort((a,b) => num(b.quality) - num(a.quality))[0];
  } else if (requestedQuality > 0) {
    selected = list.find(x => qualityNum(x.quality) === requestedQuality)
      || [...list].filter(x => x.height <= requestedQuality).sort((a,b) => b.height-a.height)[0]
      || [...list].sort((a,b) => b.height-a.height)[0];
  } else {
    selected = [...list].sort((a,b) => b.height-a.height)[0];
  }
  const ext = selected.format || (type === 'audio' ? 'mp3' : 'mp4');
  return {
    platform: 'youtube',
    download: {
      title: data.title,
      filename: `${clean(data.title)}.${ext}`,
      type,
      ext,
      quality: selected.quality,
      filesize: selected.filesize || null,
      size: selected.filesize || null,
      url: selected.url,
      expiresInSec: null,
      hasAudio: selected.hasAudio ?? type === 'audio'
    },
    thumbnail: data.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    via: 'y4dl'
  };
}

export const ytmp3 = (p) => get(p, 'audio');
export const ytmp4 = (p) => get(p, 'video', num(p.quality));
export const ytAny = (p) => p.type === 'audio' ? ytmp3(p) : ytmp4(p);

const URL_P = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link (watch / youtu.be / shorts)');
const Q = param('quality', '720', 'Preferred quality: 144, 240, 360, 480, 720, 1080 or higher', false);

export default [
  { path: '/api/yt/quality', category: 'Social', name: 'YouTube All Qualities', cost: 0, isNew: true, desc: 'Available direct download qualities', params: [URL_P], run: async (p) => {
    const id = ytId(p.url), d = normalize(await convert(`https://www.youtube.com/watch?v=${id}`));
    if (!d.videos.length && !d.audios.length) throw new HttpError(404, 'No download formats returned by the converter.');
    return { platform: 'youtube', id, title: d.title, thumbnail: d.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, video: d.videos.map(({quality,format,filesize,hasAudio}) => ({quality,ext:format,filesize,hasAudio})), audio: d.audios.map(({quality,format,filesize}) => ({quality,ext:format,filesize})), via: 'y4dl' };
  }},
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3', cost: 2, isNew: true, noProbe: true, desc: 'Direct audio link for a public YouTube video', params: [URL_P], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4', cost: 2, isNew: true, noProbe: true, desc: 'Direct video link for a public YouTube video', params: [URL_P, Q], run: ytmp4 },
  { path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, isNew: true, noProbe: true, desc: 'Direct YouTube MP4 / MP3 download links', params: [URL_P, param('type', 'video', 'audio or video', false), Q], run: ytAny }
];
