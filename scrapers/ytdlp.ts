// YouTube through yt-dlp, run INSIDE the Vercel (Node) function: no Python and no extra server needed.
// The standalone Linux build of yt-dlp is downloaded from GitHub on the first call, kept in /tmp (reused while the function stays warm)
// and always the newest release, so it keeps up with YouTube changes. Only direct links are returned: the video itself is never streamed by Vercel.
// Optional login: YOUTUBE_COOKIES (or YOUTUBE_COOKIES_B64) = the Netscape cookies.txt of YOUR OWN YouTube account, so yt-dlp does not get the "confirm you're not a bot" page.
// Treat it like a password: set it only as a Vercel Environment Variable, never commit it. Options: YTDLP_PATH = use your own yt-dlp binary instead; YTDLP_ARGS = extra yt-dlp arguments, space separated (e.g. a --proxy of YOUR own).
// Not available on Cloudflare Workers (no child processes there): the caller then simply uses its other sources.
import { HttpError, errMsg } from '../system/util.js';

import type { Env } from '../system/types.js';
const BIN_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';
const BIN_PATH = '/tmp/yt-dlp_linux';
let binJob: Promise<string> | null = null;

async function binary(env: Env) {
  if (env.YTDLP_PATH) return env.YTDLP_PATH;
  if (typeof process === 'undefined' || process.platform !== 'linux') throw new HttpError(503, 'yt-dlp can only run on a Linux Node server (Vercel). Set YTDLP_PATH to your own yt-dlp binary.');
  if (!binJob) binJob = (async () => {
    const fs = await import('node:fs/promises');
    try { if ((await fs.stat(BIN_PATH)).size > 10_000_000) return BIN_PATH; } catch { /* not downloaded yet */ }
    const r = await fetch(BIN_URL, { redirect: 'follow' });
    if (!r.ok) throw new HttpError(503, `Could not download yt-dlp (GitHub answered ${r.status}).`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 10_000_000) throw new HttpError(503, 'The downloaded yt-dlp file looks incomplete.');
    await fs.writeFile(BIN_PATH + '.part', buf, { mode: 0o755 });
    await fs.rename(BIN_PATH + '.part', BIN_PATH);
    await fs.chmod(BIN_PATH, 0o755);
    return BIN_PATH;
  })().catch((e) => { binJob = null; throw e; });
  return binJob;
}

async function execYtdlp(env: Env, args: string[]): Promise<{ stdout: string; stderr: string }> {
  const bin = await binary(env);
  const { execFile } = await import('node:child_process');
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: 24000, maxBuffer: 48 * 1024 * 1024, env: { ...process.env, HOME: '/tmp', XDG_CACHE_HOME: '/tmp' } },
      (err, stdout, stderr) => err ? reject(Object.assign(err, { stderr: String(stderr || '') })) : resolve({ stdout: String(stdout), stderr: String(stderr || '') }));
  });
}
// The few yt-dlp warning lines that explain WHY no formats came back (JS runtime missing, PO token, skipped clients ...). Never contains cookies.
const hints = (text: string) => [...new Set(String(text || '').split('\n').map((x) => x.trim()).filter((x) => /^WARNING/i.test(x) && /PO Token|JavaScript|runtime|challenge|n.?sig|skipped|DRM|player response|Sign in|cookies|android|ios|tv client|web client|SABR/i.test(x)).map((x) => x.replace(/^WARNING:\s*(\[youtube\]\s*([\w-]{11}:)?\s*)?/i, '').slice(0, 170)))].slice(0, 3).join(' | ');

// yt-dlp format list -> the same shape the other YouTube sources use: { title, video[], videoOnly[], audio[] }
export function shapeFormats(info: any, hint = '') {
  const f = (info.formats || []).filter((x: any) => x.url && /^https?$/.test(String(x.protocol || 'https').replace(/_.*$/, '')) && !/m3u8|dash/i.test(x.protocol || ''));
  const size = (x: any) => Number(x.filesize || x.filesize_approx) || null;
  const video: any[] = [], videoOnly: any[] = [], audio: any[] = [];
  for (const x of f) {
    const hasV = x.vcodec && x.vcodec !== 'none', hasA = x.acodec && x.acodec !== 'none';
    if (hasV && x.ext === 'mp4') {
      const row = { quality: (x.height || 0) + 'p', height: x.height || 0, mime: 'video/mp4', hasAudio: !!hasA, bitrate: Math.round((x.tbr || 0) * 1000), fps: x.fps || null, filesize: size(x), url: x.url };
      (hasA ? video : videoOnly).push(row);
    } else if (!hasV && hasA && (x.ext === 'm4a' || x.ext === 'mp4')) {
      audio.push({ quality: 'audio', height: 0, mime: 'audio/mp4', hasAudio: true, bitrate: Math.round((x.abr || x.tbr || 0) * 1000), filesize: size(x), url: x.url });
    }
  }
  if (!video.length && !videoOnly.length && !audio.length) throw new HttpError(503, 'yt-dlp found the video but no direct MP4 / M4A links.' + (hint ? ` [${hint}]` : ''));
  return { title: info.title || null, video, videoOnly, audio };
}


// Cookies from the env var -> a private file in /tmp (yt-dlp rewrites its cookie file, so every call gets a fresh copy). Accepts the file text as is,
// with literal \n instead of line breaks, or base64 (YOUTUBE_COOKIES_B64, the safest way to paste a multi-line file into Vercel).
async function cookieArgs(env: Env) {
  let txt = String(env.YOUTUBE_COOKIES || '').trim();
  if (!txt && env.YOUTUBE_COOKIES_B64) { try { txt = Buffer.from(String(env.YOUTUBE_COOKIES_B64).trim(), 'base64').toString('utf8'); } catch { txt = ''; } }
  if (!txt) return [];
  txt = txt.replace(/\\n/g, '\n').replace(/\r\n?/g, '\n');
  if (!/\.youtube\.com|\.google\.com/.test(txt) || !/\t/.test(txt)) throw new HttpError(503, 'YOUTUBE_COOKIES is not a valid cookies.txt (Netscape format: tab separated lines for .youtube.com).');
  if (!txt.startsWith('# Netscape HTTP Cookie File') && !txt.startsWith('# HTTP Cookie File')) txt = '# Netscape HTTP Cookie File\n' + txt;
  const fs = await import('node:fs/promises');
  const file = '/tmp/yt-cookies-' + Math.random().toString(36).slice(2) + '.txt';
  await fs.writeFile(file, txt + '\n', { mode: 0o600 });
  return [file];
}

// Short in-memory cache WITHOUT the 7-day "stale" fallback of util.cached: YouTube links expire after a few hours, an old link would just fail.
const linkCache = new Map();
export async function ytdlpStreams(env: Env, id: string) {
  const hit = linkCache.get(id);
  if (hit && hit.exp > Date.now()) return hit.v;
  const v = await ytdlpFetch(env, id);
  if (linkCache.size > 200) linkCache.clear();
  linkCache.set(id, { v, exp: Date.now() + 8 * 60_000 });
  return v;
}
const ytdlpFetch = async (env: Env, id: string) => {
  const extra = String(env.YTDLP_ARGS || '').split(/\s+/).filter(Boolean);
  let res: { stdout: string; stderr: string };
  const [cookieFile] = await cookieArgs(env);
  try {
    // YouTube needs a JavaScript runtime to solve its player challenge: this function's own Node is handed to yt-dlp (+ the solver script, fetched from GitHub when not bundled).
    res = await execYtdlp(env, ['-J', '--no-playlist', '--no-call-home', '--ignore-no-formats-error', '--socket-timeout', '10', '--cache-dir', '/tmp/yt-dlp-cache',
      '--js-runtimes', 'node:' + process.execPath, '--remote-components', 'ejs:github',
      ...(cookieFile ? ['--cookies', cookieFile] : []), ...extra, 'https://www.youtube.com/watch?v=' + id]);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    const ex = e as { stderr?: string; killed?: boolean };
    const msg = String(ex.stderr || errMsg(e) || '');
    // The real last line yt-dlp printed (no cookies are ever printed). Shown in every error so the real reason is never hidden.
    const last = msg.split('\n').map((x) => x.trim()).filter(Boolean).filter((x) => /^ERROR/i.test(x)).pop() || msg.split('\n').filter(Boolean).pop() || '';
    const raw = last.replace(/^ERROR:\s*/i, '').replace(/^\[youtube\]\s*[\w-]{11}:\s*/i, '').slice(0, 220);
    if (/not a bot|Sign in to confirm (you|your)/i.test(msg) && !/age/i.test(raw)) throw new HttpError(503, (cookieFile ? 'YouTube still asked for sign-in even with your cookies: they may be expired. Export fresh cookies.' : 'YouTube asked yt-dlp to prove it is not a bot (it blocks this server IP). Add YOUTUBE_COOKIES (your own cookies.txt) in the Vercel environment variables.') + ` [yt-dlp: ${raw}]`);
    // 404 only when yt-dlp says the video itself is gone. A plain "not available" is often YouTube refusing this server, so it stays a 503 with the real text.
    if (/Private video|removed by the uploader|has been terminated|does not exist|violating YouTube/i.test(msg)) throw new HttpError(404, `Video not found or not public. [yt-dlp: ${raw}]`);
    if (ex.killed || /ETIMEDOUT/.test(msg)) throw new HttpError(504, 'yt-dlp took too long.');
    throw new HttpError(503, `yt-dlp could not get this video${cookieFile ? ' (with your cookies)' : ''}: ${raw || 'unknown error'}${hints(msg) ? ` [${hints(msg)}]` : ''}`);
  } finally { if (cookieFile) import('node:fs/promises').then((f) => f.unlink(cookieFile)).catch(() => {}); }
  let info; try { info = JSON.parse(res.stdout); } catch { throw new HttpError(503, 'yt-dlp returned unreadable data.'); }
  return shapeFormats(info, hints(res.stderr));
};
