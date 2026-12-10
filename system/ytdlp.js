// yt-dlp INSIDE the Vercel function (no Python needed): the official standalone Linux binary is downloaded to /tmp on the
// first call of a function instance (~1-2 s), then reused while the instance is warm. Re-downloaded after 24 h so it keeps up
// with YouTube changes. Override with YTDLP_BIN=/path/to/yt-dlp (your own copy).
//
// Optional env: YTDLP_PROXY (http/socks proxy URL), YTDLP_COOKIES (base64 of a Netscape cookies.txt), YTDLP=0 (turn this engine off)
import { spawn } from 'node:child_process';
import { chmod, stat, writeFile, rename } from 'node:fs/promises';
import { HttpError } from './util.js';

const BIN = '/tmp/yt-dlp-bin', COOKIES = '/tmp/yt-cookies.txt', MAX_AGE = 24 * 3600_000;
let ready = null;

export const ytdlpEnabled = (env) => env.YTDLP !== '0';

export function ensureBinary(env) {
  if (env.YTDLP_BIN) return Promise.resolve(env.YTDLP_BIN);
  if (!ready) ready = (async () => {
    try { const s = await stat(BIN); if (Date.now() - s.mtimeMs < MAX_AGE && s.size > 5e6) return BIN; } catch { /* download below */ }
    const asset = process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
    const r = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + asset, { signal: AbortSignal.timeout(40_000) });
    if (!r.ok) throw new Error('download failed: HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 5e6) throw new Error('downloaded file is too small');
    await writeFile(BIN + '.tmp', buf); await chmod(BIN + '.tmp', 0o755); await rename(BIN + '.tmp', BIN);
    return BIN;
  })().catch((e) => { ready = null; throw new HttpError(503, 'yt-dlp could not be prepared on this server: ' + String(e.message || e).slice(0, 100)); });
  return ready;
}

async function baseArgs(env) {
  const a = ['--ignore-config', '--no-playlist', '--no-warnings', '--no-cache-dir', '--socket-timeout', '15', '--js-runtimes', 'node:' + process.execPath];
  if (env.YTDLP_PROXY) a.push('--proxy', env.YTDLP_PROXY);
  if (env.YTDLP_COOKIES) { await writeFile(COOKIES, Buffer.from(env.YTDLP_COOKIES, 'base64'), { mode: 0o600 }); a.push('--cookies', COOKIES); }
  return a;
}

export const isYouTube = (raw) => { try { const h = new URL(String(raw).trim()).hostname.replace(/^(www|m|music)\./, ''); return h === 'youtube.com' || h === 'youtu.be'; } catch { return false; } };

// Short, safe message for the user (yt-dlp errors can be long).
const niceError = (stderr) => {
  const m = String(stderr || '').match(/ERROR:\s*(.+)/);
  const t = (m ? m[1] : String(stderr || 'unknown error')).replace(/\[youtube\]\s*\S+:\s*/, '').slice(0, 160);
  if (/confirm you.?re not a bot|Sign in/i.test(t)) return 'YouTube asked this server to sign in (it blocks datacenter IPs). Set YTDLP_PROXY or YTDLP_COOKIES.';
  return t;
};

const fmtFor = (type, height) => (type === 'audio' ? 'ba[ext=m4a]/ba' : height ? `b[ext=mp4][height<=?${height}]/b[height<=?${height}]/b[ext=mp4]/b` : 'b[ext=mp4]/b');

// Title lookup = also checks the video exists and that YouTube lets this server see it.
export async function ytdlpTitle(url, env) {
  if (!isYouTube(url)) throw new HttpError(400, 'url must be a valid YouTube link.');
  const bin = await ensureBinary(env), args = [...(await baseArgs(env)), '--skip-download', '--print', '%(title)s', '--', url];
  return new Promise((resolve, reject) => {
    const c = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => { c.kill('SIGKILL'); reject(new HttpError(504, 'yt-dlp took too long.')); }, 45_000);
    c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d));
    c.on('error', (e) => { clearTimeout(t); reject(new HttpError(503, 'yt-dlp could not start: ' + e.message)); });
    c.on('close', (code) => { clearTimeout(t); code === 0 && out.trim() ? resolve(out.trim().split('\n')[0]) : reject(new HttpError(502, niceError(err))); });
  });
}

// Streams the file through this function (YouTube links are tied to the IP that asked for them, so the user cannot fetch them directly).
// Resolves to { stream: Web ReadableStream, kill } once the FIRST bytes arrived (so errors become a clean JSON error, not a broken file).
export async function ytdlpStream(url, type, height, env) {
  if (!isYouTube(url)) throw new HttpError(400, 'url must be a valid YouTube link.');
  const bin = await ensureBinary(env), args = [...(await baseArgs(env)), '-f', fmtFor(type, height), '-o', '-', '--', url];
  const c = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '', closed = false;
  c.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  const exited = new Promise((_, rej) => { c.on('close', (code) => { closed = true; if (code !== 0) rej(new HttpError(502, niceError(err))); }); c.on('error', (e) => rej(new HttpError(503, 'yt-dlp could not start: ' + e.message))); });
  exited.catch(() => {});
  const it = c.stdout[Symbol.asyncIterator]();
  const first = await Promise.race([it.next(), exited]);
  if (first.done) throw new HttpError(502, niceError(err) || 'yt-dlp returned no data.');
  const kill = () => { if (!closed) c.kill('SIGKILL'); };
  let sent = false;
  const stream = new ReadableStream({
    async pull(ctrl) {
      if (!sent) { sent = true; ctrl.enqueue(new Uint8Array(first.value)); return; }
      try { const n = await it.next(); n.done ? ctrl.close() : ctrl.enqueue(new Uint8Array(n.value)); } catch { ctrl.close(); }
    },
    cancel: kill
  });
  return { stream, kill };
}
