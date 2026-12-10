// Offline test of the yt-dlp engine with a FAKE yt-dlp binary (YouTube itself is not contacted).
process.env.YT_LINK_SECRET = 'test-secret'; process.env.YTDLP_BIN = process.env.FAKE_BIN || '/tmp/fake-ytdlp.sh';
const env = { ...process.env };
globalThis.fetch = async () => { throw new Error('network down'); };   // direct path fails -> stream fallback
globalThis.__ytdl = undefined;
const { ytDownload } = await import('../scrapers/yt_quality.js');
const yf = (await import('../api/yt-file.js')).default;
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) { bad++; console.log(x); } };
const req = new Request('https://site.test/api/scraper/youtube/download');
const U = 'https://youtu.be/dQw4w9WgXcQ';
let r = await ytDownload({ url: U, type: 'video', quality: '360' }, env, req);
ok('falls back to yt-dlp link', r.via === 'yt-dlp' && r.download.url.startsWith('https://site.test/api/yt-file?t='), r);
ok('Sinhala title in filename', r.download.filename === 'Fake සිංදුව title.mp4', r.download.filename);
let f = await yf.fetch(new Request(r.download.url)); const body = await f.text();
ok('yt-dlp output is streamed', f.status === 200 && body === 'AAAABBBB' && f.headers.get('content-type') === 'video/mp4', [f.status, body]);
r = await ytDownload({ url: U, type: 'audio' }, env, req); f = await yf.fetch(new Request(r.download.url));
ok('audio -> m4a stream', r.download.filename.endsWith('.m4a') && f.headers.get('content-type') === 'audio/mp4' && (await f.text()) === 'AAAABBBB');
let e; try { await ytDownload({ url: 'https://youtu.be/BADVIDEO000', type: 'video' }, env, req); } catch (x) { e = x; }
ok('blocked video -> clear error (no crash)', e && /sign in|proxy/i.test(e.message) === true || (e && e.status >= 400), e?.message);
e = null; try { await ytDownload({ url: 'https://evil.example/watch?v=dQw4w9WgXcQ', type: 'video' }, env, req); } catch (x) { e = x; } ok('non-YouTube host refused', !!e);
f = await yf.fetch(new Request(r.download.url.slice(0, -2) + 'zz')); ok('tampered token -> 403', f.status === 403);
process.env.YT_PREFER_STREAM = '1';
r = await ytDownload({ url: U, type: 'video' }, { ...env, YT_PREFER_STREAM: '1' }, req); ok('YT_PREFER_STREAM skips the direct path', r.via === 'yt-dlp');
console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
