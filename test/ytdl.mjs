// Offline test: YouTube direct path fails -> ytdl-core fallback inside this project (YouTube itself is stubbed).
import { Readable } from 'node:stream';
const env = { YT_LINK_SECRET: 'test-secret' }; Object.assign(process.env, env);
globalThis.fetch = async () => { throw new Error('network down'); };   // direct YouTube path fails
globalThis.__ytdl = {
  validateURL: (u) => /youtu/.test(u),
  getBasicInfo: async () => ({ videoDetails: { title: 'Test වීඩියෝ: song!' } }),
  getInfo: async () => ({ formats: [], videoDetails: { title: 'Test වීඩියෝ' } }),
  chooseFormat: (_f, o) => ({ container: 'mp4', mimeType: o.filter === 'audioonly' ? 'audio/mp4; codecs="x"' : 'video/mp4; codecs="y"' }),
  downloadFromInfo: () => Readable.from([Buffer.from('DATA-1'), Buffer.from('DATA-2')])
};
const { ytDownload } = await import('../scrapers/yt_quality.js');
const yf = (await import('../api/yt-file.js')).default;
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) { bad++; console.log(x); } };
const req = new Request('https://site.test/api/scraper/youtube/download?x=1');
const r = await ytDownload({ url: 'https://youtu.be/dQw4w9WgXcQ', type: 'video' }, env, req);
ok('fallback returns ytdl-core link', r.via === 'ytdl-core' && r.download.url.startsWith('https://site.test/api/yt-file?t='), r);
ok('Sinhala title kept in filename', r.download.filename === 'Test වීඩියෝ song.mp4', r.download.filename);
let f = await yf.fetch(new Request(r.download.url)); const body = await f.text();
ok('signed link streams the file', f.status === 200 && body === 'DATA-1DATA-2' && /attachment/.test(f.headers.get('content-disposition')), [f.status, body]);
f = await yf.fetch(new Request(r.download.url.slice(0, -2) + 'xx')); ok('tampered token -> 403', f.status === 403);
f = await yf.fetch(new Request('https://site.test/api/yt-file')); ok('no token -> 403', f.status === 403);
const a = await ytDownload({ url: 'https://youtu.be/dQw4w9WgXcQ', type: 'audio' }, env, req); ok('audio link is .m4a', a.download.filename.endsWith('.m4a'), a);
let e; try { await ytDownload({ url: 'https://example.com/x', type: 'video' }, env, req); } catch (x) { e = x; } ok('non-YouTube url -> error', !!e);
console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
