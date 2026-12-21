// YouTube downloads through an Apify actor, so nothing heavy runs on Vercel. Env: APIFY_TOKEN.
// The actor saves the file in Apify storage and returns a normal download link.
// Slow downloads answer 202 with a job id; calling again with &job=<id> picks up the same run.
import { HttpError, fetchT, param } from '../system/util.js';
import { ytId } from './download.js';

const ACTOR = 'confidential_gnat~youtube-video-downloader';
const HEIGHTS = [360, 480, 720, 1080];
const running = new Map(); // fast path: same request on the same instance reuses its run
const KEEP_MS = 20 * 3600_000; // retentionDays is 1, so a finished file stays valid ~20h
let storeId = null;

// Serverless instances do NOT share memory, so "which run belongs to this video" is also kept in a tiny Apify
// key-value store. Without this every retry started a NEW run (new credits, queued behind the old one, 202 again).
async function kv(env, op, key, value) {
  try {
    if (!storeId) storeId = (await api(env, 'key-value-stores?name=pasiya-yt-jobs', { method: 'POST' })).data.id;
    const url = `https://api.apify.com/v2/key-value-stores/${storeId}/records/${key}`;
    const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${env.APIFY_TOKEN}` };
    if (op === 'put') { await fetchT(url, { method: 'PUT', headers: h, body: JSON.stringify(value) }, 8000); return null; }
    const r = await fetchT(url, { headers: h }, 8000);
    return r.ok ? await r.json().catch(() => null) : null;
  } catch { return null; } // the store is only an optimisation, never fail the request because of it
}
const num = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;

async function api(env, path, init = {}) {
  const r = await fetchT('https://api.apify.com/v2/' + path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.APIFY_TOKEN}` } }, 35000);
  const d = await r.json().catch(() => null);
  if ([401, 402, 403].includes(r.status)) throw new HttpError(503, 'Apify token is invalid or out of credits. Owner: check APIFY_TOKEN.');
  if (!r.ok || !d) throw new HttpError(502, 'Apify: ' + (d?.error?.message || 'HTTP ' + r.status));
  return d;
}

async function fetchVideo(p, env, type, want) {
  if (!env.APIFY_TOKEN) throw new HttpError(503, 'YouTube downloads are not set up (add APIFY_TOKEN).');
  const id = ytId(p.url);
  const format = type === 'audio' ? 'mp3' : 'mp4';
  const quality = String([...HEIGHTS].reverse().find((h) => h <= (want || 720)) || HEIGHTS[0]);
  const key = `${id}:${format}:${quality}`;
  if (p.job && !/^[A-Za-z0-9]{8,30}$/.test(p.job)) throw new HttpError(400, 'Bad job id.');
  const kvKey = key.replace(/:/g, '_');
  const start = async () => (await api(env, `acts/${env.YT_APIFY_ACTOR || ACTOR}/runs?waitForFinish=25&timeout=240`, {
    method: 'POST',
    body: JSON.stringify({ videoIds: [id], startUrls: [], format, quality, maxDurationMinutes: 30, maxFileSizeMb: 300, cacheProjectName: 'pasiya-yt', retentionDays: 1 })
  })).data;

  let run;
  if (p.job) {
    run = (await api(env, `actor-runs/${p.job}?waitForFinish=25`)).data;
  } else {
    const known = running.get(key) || (await kv(env, 'get', kvKey))?.run;
    if (known) {
      run = (await api(env, `actor-runs/${known}?waitForFinish=25`).catch(() => ({ data: null }))).data;
      const dead = !run || ['FAILED', 'ABORTED', 'TIMED-OUT'].includes(run.status);
      const old = run?.status === 'SUCCEEDED' && Date.now() - Date.parse(run.finishedAt || 0) > KEEP_MS;
      if (dead || old) run = null; // unusable earlier run: start a fresh one
    }
    if (!run) { run = await start(); await kv(env, 'put', kvKey, { run: run.id, t: Date.now() }); }
  }

  if (run.status === 'READY' || run.status === 'RUNNING') {
    running.set(key, run.id);
    if (running.size > 200) running.delete(running.keys().next().value);
    throw new HttpError(202, `Still preparing. Call again in 20 seconds with &job=${run.id}`, { status: 'preparing', job: run.id, retryAfter: 20 });
  }
  running.delete(key);
  if (run.status !== 'SUCCEEDED') throw new HttpError(502, `Download run ${String(run.status).toLowerCase()}. Try again.`);
  const items = await api(env, `datasets/${run.defaultDatasetId}/items?clean=true`);
  const item = items.find?.((x) => x.videoId === id);
  if (!item?.downloadUrl) throw new HttpError(502, item?.error || 'No file was produced for this video.');
  return { id, format, quality, item };
}

async function get(p, env, type, want) {
  const { id, format, quality, item } = await fetchVideo(p, env, type, want);
  const safe = String(item.title || 'youtube').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || 'youtube';
  return {
    platform: 'youtube',
    download: {
      title: item.title || null, filename: `${safe}.${format}`, type, ext: format,
      quality: type === 'audio' ? 'mp3' : `${item.height || quality}p`,
      filesize: item.fileSizeBytes || null, size: item.fileSizeMb ? `${item.fileSizeMb} MB` : null,
      url: item.downloadUrl, expiresInSec: null, hasAudio: true
    },
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, via: 'apify'
  };
}

// A file only exists after it is downloaded, so "all qualities" lists the choices instead of links.
const options = (p) => ({ platform: 'youtube', id: ytId(p.url), video: HEIGHTS.map((h) => ({ quality: h + 'p', ext: 'mp4' })), audio: [{ ext: 'mp3' }], how: 'Call /api/ytdl with type=video|audio and quality.', via: 'apify' });

export const ytmp3 = (p, env = {}) => get(p, env, 'audio', 0);
export const ytmp4 = (p, env = {}) => get(p, env, 'video', num(p.quality));
export const ytAny = (p, env = {}) => (p.type === 'audio' ? ytmp3(p, env) : ytmp4(p, env));
const ytdl = (p, env = {}) => (p.type ? ytAny(p, env) : options(p));

const URL_P = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link (watch / youtu.be / shorts)');
const JOB = param('job', '', 'Job id from a "still preparing" answer', false);
const Q = param('quality', '720', '360, 480, 720 or 1080', false);

export default [
  { path: '/api/yt/quality', category: 'Social', name: 'YouTube All Qualities', cost: 0, isNew: true, desc: 'Available download choices', params: [URL_P], run: options },
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3', cost: 2, isNew: true, noProbe: true, desc: 'MP3 download link for a public YouTube video', params: [URL_P, JOB], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4', cost: 2, isNew: true, noProbe: true, desc: 'MP4 download link for a public YouTube video', params: [URL_P, Q, JOB], run: ytmp4 },
  { path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, isNew: true, noProbe: true, desc: 'No type = list choices, type=audio|video = download link', params: [URL_P, param('type', 'video', 'audio or video (empty = list)', false), Q, JOB], run: ytdl }
];
