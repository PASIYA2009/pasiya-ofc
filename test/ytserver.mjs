// Offline test: the Vercel-side forwarding to the Render server (needs the fake yt-dlp from the yt-server project).
// Usage: node test/ytserver.mjs <path to pasiya-yt-server folder>
import { spawn } from 'node:child_process';
import path from 'node:path';
import { ENDPOINTS } from '../system/registry.js';
const root = path.resolve(process.argv[2] || '../yt-server');
const PORT = 18744, B = `http://127.0.0.1:${PORT}`, SECRET = 'test-secret-123456';
const srv = spawn('node', [path.join(root, 'src/server.js')], { env: { ...process.env, PORT, SHARED_SECRET: SECRET, YTDLP_BIN: path.join(root, 'test/fake-ytdlp.sh'), PUBLIC_URL: B }, stdio: ['ignore', 'inherit', 'inherit'] });
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
await new Promise((r) => setTimeout(r, 800));
const env = { YT_SERVER_URL: B + '/', YT_SERVER_SECRET: SECRET };
const run = (p, params, e = env) => ENDPOINTS.get(p).run(params, e, null);
const U = 'https://youtu.be/dQw4w9WgXcQ';
try {
  let r = await run('/api/yt/mp4-dl', { url: U, quality: '720' });
  ok('mp4-dl -> render link', r.download.url.startsWith(B + '/dl?t=') && r.download.type === 'video');
  ok('link works', (await fetch(r.download.url)).status === 200);
  r = await run('/api/yt/mp3-dl', { url: U });
  ok('mp3-dl -> audio', r.download.type === 'audio' && r.download.ext === 'mp3');
  r = await run('/api/scraper/youtube/download', { url: U, type: 'audio' });
  ok('scraper/youtube/download type=audio', r.download.type === 'audio');
  r = await run('/api/yt/quality', { url: U });
  ok('quality', r.qualities.length === 4);
  r = await run('/api/video/hd', { url: U });
  ok('video/hd youtube -> render', r.best.height === 1080);
  r = await run('/api/scraper/youtube/search', { query: 'x', limit: 2 });
  ok('search', r.results.length === 2);
  r = await run('/api/scraper/youtube/details', { url: U });
  ok('details', r.info.id === 'dQw4w9WgXcQ');
  let e; try { await run('/api/yt/mp4-dl', { url: U }, { ...env, YT_SERVER_SECRET: 'wrong-secret-xxxx' }); } catch (x) { e = x; }
  ok('wrong secret gives clear error', e && /SHARED_SECRET/.test(e.message));
  e = null; try { await run('/api/yt/mp4-dl', { url: U, quality: '480' }); } catch (x) { e = x; }
  ok('404 passes through', e && e.status === 404);
  e = null; try { await run('/api/yt/mp4-dl', { url: U }, { YT_SERVER_URL: 'http://127.0.0.1:1', YT_SERVER_SECRET: SECRET }); } catch (x) { e = x; }
  ok('dead server -> 504 message', e && e.status === 504);
  // not configured -> old code path is used (no network here: it must NOT call Render)
  e = null; try { await run('/api/yt/mp4-dl', { url: 'https://example.com/x' }, {}); } catch (x) { e = x; }
  ok('without YT_SERVER_* the old code runs', e && !/YouTube server/.test(e.message));
} finally { srv.kill(); }
console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); process.exit(fail ? 1 : 0);
