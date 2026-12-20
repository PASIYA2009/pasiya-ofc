// Offline test for the y2mate source. Run: node test/y2mate.mjs
import y2 from '../scrapers/y2mate.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
let seen = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(input?.url || input); const body = String(init.body || ''); seen.push({ url, body });
  if (url.endsWith('/mates/analyzeV2/ajax')) return j({ status: 'ok', vid: 'dQw4w9WgXcQ', title: 'Test: Song?', links: {
    mp4: { 18: { q: '360p', size: '5 MB', k: 'mp4_360' }, 22: { q: '720p', size: '20 MB', k: 'mp4_720' }, 137: { q: '1080p', size: '50 MB', k: 'mp4_1080' } },
    mp3: { mp3128: { q: '128kbps', size: '3 MB', k: 'mp3_128' }, mp3320: { q: '320kbps', size: '8 MB', k: 'mp3_320' } } } });
  if (url.endsWith('/mates/convertV2/ajax')) { const k = new URLSearchParams(body).get('k'); return j({ status: 'ok', dlink: 'https://cdn.example/' + k + '.file' }); }
  return j({}, 403);
};
const ep = (p) => y2.find((x) => x.path === p);
const U = 'https://youtu.be/dQw4w9WgXcQ';
let r = await ep('/api/ytmp4').run({ url: U, quality: '720' }, {});
ok('ytmp4 720p link', r.download.url === 'https://cdn.example/mp4_720.file' && r.download.quality === '720p' && r.download.ext === 'mp4');
ok('analyze sends k_query', seen[0].body.includes('k_query='));
r = await ep('/api/ytmp4').run({ url: U }, {});
ok('ytmp4 default = best (1080p)', r.download.quality === '1080p');
r = await ep('/api/ytmp4').run({ url: U, quality: '480' }, {});
ok('ytmp4 480 -> next lower (360p)', r.download.quality === '360p');
r = await ep('/api/ytmp3').run({ url: U, bitrate: '320' }, {});
ok('ytmp3 320kbps', r.download.url === 'https://cdn.example/mp3_320.file' && r.download.ext === 'mp3' && r.download.filename === 'Test_ Song_.mp3');
r = await ep('/api/ytmp3').run({ url: U, bitrate: '192' }, {});
ok('ytmp3 192 -> next higher (320)', r.download.quality === '320kbps');
r = await ep('/api/ytdl').run({ url: U }, {});
ok('ytdl lists formats, hides k', r.video.length === 3 && r.audio.length === 2 && !('k' in r.video[0]));
r = await ep('/api/ytdl').run({ url: U, type: 'audio', quality: '128' }, {});
ok('ytdl type=audio', r.download.quality === '128kbps');
// y2mate down -> backup chain gives a clear error
globalThis.fetch = async () => j({}, 403);
let e; try { await ep('/api/ytmp3').run({ url: 'https://youtu.be/aaaaaaaaaaa' }, {}); } catch (x) { e = x; }
ok('y2mate blocked -> clear 503, no other source', e?.status === 503 && /y2mate/.test(e.message));
const dl = (await import('../scrapers/download.js')).default[0], md = (await import('../scrapers/more_dl.js')).default;
globalThis.fetch = async (input, init = {}) => { const url = String(input?.url || input); if (/youtube\.com|pipedapi|github/.test(url)) throw new Error('other source used: ' + url); return url.endsWith('analyzeV2/ajax') ? j({ status: 'ok', vid: 'dQw4w9WgXcQ', title: 'T', links: { mp4: { a: { q: '720p', k: 'v720' } }, mp3: { b: { q: '128kbps', k: 'a128' } } } }) : j({ status: 'ok', dlink: 'https://cdn/' + new URLSearchParams(init.body).get('k') }); };
const run = (l, path) => l.find((x) => x.path === path).run;
ok('/api/yt/mp4-dl uses y2mate only', (await run(md, '/api/yt/mp4-dl')({ url: U, quality: '720' }, {})).download.url === 'https://cdn/v720');
ok('/api/yt/mp3-dl uses y2mate only', (await run(md, '/api/yt/mp3-dl')({ url: U }, {})).download.url === 'https://cdn/a128');
ok('/api/scraper/youtube/download uses y2mate only', (await dl.run({ url: U, type: 'audio' }, {})).download.url === 'https://cdn/a128');
process.exit(fail ? 1 : 0);
