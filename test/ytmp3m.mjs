// Offline test for the ytmp3m source (mocked answers: does NOT prove the live site works). Run: node test/ytmp3m.mjs
import eps from '../scrapers/ytmp3m.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
globalThis.fetch = async () => new Response(JSON.stringify({ title: 'A/B', links: {
  mp4: { a: { q: '360p', ext: 'mp4', url: 'https://cdn/360' }, b: { q: '720p', ext: 'mp4', url: 'https://cdn/720' } },
  mp3: { c: { q: '128kbps', ext: 'mp3', url: 'https://cdn/128' } } } }));
const run = (path, p) => eps.find((x) => x.path === path).run({ url: 'https://youtu.be/dQw4w9WgXcQ', ...p }, {});
let r = await run('/api/ytmp4', { quality: '480' });
ok('mp4 480 -> 360', r.download.url === 'https://cdn/360');
ok('mp4 default = best', (await run('/api/ytmp4', {})).download.url === 'https://cdn/720');
r = await run('/api/ytmp3', {});
ok('mp3 + safe filename', r.download.url === 'https://cdn/128' && r.download.filename === 'A_B.mp3');
r = await run('/api/ytdl', {});
ok('ytdl lists', r.video.length === 2 && r.audio.length === 1);
process.exit(fail ? 1 : 0);
