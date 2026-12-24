// PASIYA API - YouTube Downloader using Y4DL
import { HttpError, fetchT, param } from '../system/util.js';

const BASE = 'https://www.y4dl.com/wp-json/ytc/v1';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';
const QUALITIES = [144, 240, 360, 480, 720, 1080];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getVideoId(input) {
  try {
    const u = new URL(input);
    let id = '';
    if (u.hostname === 'youtu.be' || u.hostname.endsWith('.youtu.be')) {
      id = u.pathname.split('/').filter(Boolean)[0];
    } else if (u.hostname === 'youtube.com' || u.hostname.endsWith('.youtube.com')) {
      id = u.searchParams.get('v') || u.pathname.match(/\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] || '';
    }
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) throw new Error('Invalid YouTube video ID');
    return id;
  } catch {
    throw new HttpError(400, 'Invalid YouTube URL.');
  }
}

async function y4dlRequest(endpoint, payload) {
  const response = await fetchT(`${BASE}/${endpoint}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Origin: 'https://www.y4dl.com',
      Referer: 'https://www.y4dl.com/',
      'User-Agent': UA
    },
    body: JSON.stringify(payload)
  }, 20000);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data !== 'object') {
    throw new HttpError(response.status >= 400 && response.status < 500 ? response.status : 502,
      data?.message || `Y4DL API error: HTTP ${response.status}`);
  }
  if (data.error) throw new HttpError(502, String(data.error));
  return data;
}

function cleanFilename(name) {
  return String(name || 'youtube.mp4').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 180);
}

function makeResult(data, id, format, quality) {
  const downloadUrl = data.download_url;
  if (!downloadUrl) throw new HttpError(502, 'Y4DL did not return a download URL.');
  let parsed;
  try { parsed = new URL(downloadUrl); }
  catch { throw new HttpError(502, 'Invalid Y4DL download URL.'); }
  if (parsed.protocol !== 'https:' || !(parsed.hostname === 'yt4dl.net' || parsed.hostname.endsWith('.yt4dl.net'))) {
    throw new HttpError(502, 'Unexpected Y4DL download host.');
  }
  const filename = cleanFilename(data.filename || `youtube_${id}.${format}`);
  const size = Number(data.size) || 0;
  const exp = Number(parsed.searchParams.get('exp'));
  return {
    platform: 'youtube',
    download: {
      title: filename.replace(/\.[^.]+$/, ''), filename,
      type: format === 'mp3' ? 'audio' : 'video', ext: format,
      quality: format === 'mp3' ? 'MP3' : `${quality}p`,
      filesize: size || null, size: size ? `${(size / 1048576).toFixed(2)} MB` : null,
      url: downloadUrl, hasAudio: true,
      expiresInSec: Number.isFinite(exp) ? Math.max(0, exp - Math.floor(Date.now() / 1000)) : null
    },
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    via: 'y4dl'
  };
}

async function download(p, format) {
  const id = getVideoId(p.url);
  const quality = format === 'mp3' ? String(p.quality || '320') : String(p.quality || '720');
  if (format === 'mp4' && !QUALITIES.includes(Number(quality))) {
    throw new HttpError(400, `Supported qualities: ${QUALITIES.join(', ')}`);
  }
  let job = String(p.job || '').trim();
  let node = Number(p.node || 1);
  if (p.job && !/^[a-zA-Z0-9_-]{6,80}$/.test(job)) throw new HttpError(400, 'Invalid job ID.');
  if (!Number.isInteger(node) || node < 1 || node > 20) throw new HttpError(400, 'Invalid node.');

  if (!job) {
    const converted = await y4dlRequest('convert', {
      url: `https://www.youtube.com/watch?v=${id}`, format, quality, node
    });
    job = String(converted.job_id || '');
    node = Number(converted.node || node);
    if (!/^[a-zA-Z0-9_-]{6,80}$/.test(job)) throw new HttpError(502, 'Y4DL did not return a valid job ID.');
  }

  let state;
  for (let attempt = 0; attempt < 25; attempt++) {
    state = await y4dlRequest('job', { job, node });
    if ((state.status === 'done' || state.status === 'completed') && state.download_url) {
      return makeResult(state, id, format, quality);
    }
    if (state.status === 'error' || state.status === 'failed') {
      throw new HttpError(502, state.error || 'Y4DL conversion failed.');
    }
    if (attempt < 24) await sleep(1500);
  }
  return {
    platform: 'youtube', status: 'processing', job, node,
    progress: Number(state?.progress) || 0,
    retry: { url: `/api/${format === 'mp3' ? 'ytmp3' : 'ytmp4'}`, job, node },
    via: 'y4dl'
  };
}

export const ytmp3 = (p) => download(p, 'mp3');
export const ytmp4 = (p) => download(p, 'mp4');
export async function ytQuality(p) {
  const id = getVideoId(p.url);
  return {
    platform: 'youtube', id,
    video: QUALITIES.map((q) => ({ quality: `${q}p`, format: 'mp4' })),
    audio: [{ quality: 'MP3', format: 'mp3' }],
    via: 'y4dl'
  };
}
export const ytAny = (p) => p.type === 'audio' ? ytmp3(p) : ytmp4(p);

const URL_PARAM = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube video URL');
const QUALITY_PARAM = param('quality', '720', 'Video quality: 144, 240, 360, 480, 720, 1080', false);
const JOB_PARAM = param('job', '', 'Resume an existing Y4DL job', false);
const NODE_PARAM = param('node', '1', 'Y4DL processing node', false);

export default [
  { path: '/api/yt/quality', category: 'Social', name: 'YouTube Qualities', cost: 0, params: [URL_PARAM], run: ytQuality },
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3 Downloader', cost: 2, noProbe: true, params: [URL_PARAM, JOB_PARAM, NODE_PARAM], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4 Downloader', cost: 2, noProbe: true, params: [URL_PARAM, QUALITY_PARAM, JOB_PARAM, NODE_PARAM], run: ytmp4 },
  {
    path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, noProbe: true,
    params: [URL_PARAM, param('type', 'video', 'video or audio', false), QUALITY_PARAM, JOB_PARAM, NODE_PARAM],
    run: async (p) => p.type === 'audio' ? ytmp3(p) : p.type === 'video' ? ytmp4(p) : ytQuality(p)
  }
];
