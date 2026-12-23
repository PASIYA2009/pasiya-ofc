// Offline test with a MOCKED ytsave reply (does NOT prove the live site works; use test/ytsave-live.mjs). Run: node test/ytsave.mjs
import eps from '../scrapers/ytsave.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const html = `<img src="https://i/t.jpg"><h3>A/B</h3><span class="duration">3:32</span><a href="https://app.ytsave.to/faq">FAQ</a>
<table><tr><td>360p (.mp4)</td><td><a href="https://f/360">Download</a></td></tr><tr><td>1080p (.mp4)</td><td><a href="//f/1080">Download</a></td></tr></table>
<a data-href="https://f/a?x=1&amp;y=2" href="#">MP3 128kbps</a>`;
let reply = () => new Response(JSON.stringify({ html }));
globalThis.fetch = async () => reply();
const run = (path, p = {}) => eps.find((x) => x.path === path).run({ url: 'https://youtu.be/dQw4w9WgXcQ', ...p });
const a = await run('/api/yt/quality');
ok('reads links, skips menu link', a.formats.length === 3 && a.title === 'A/B' && a.duration === '3:32');
ok('720 asked -> 360 (next lower)', (await run('/api/ytmp4', { quality: '720' })).download.url === 'https://f/360');
ok('no quality -> best', (await run('/api/ytmp4')).download.url === 'https://f/1080');
const m = (await run('/api/ytmp3')).download;
ok('mp3 link + safe filename', m.url === 'https://f/a?x=1&y=2' && m.filename === 'A_B.mp3');
reply = () => new Response(JSON.stringify({ status: 'ok', links: {} }));
const e = await run('/api/ytmp4').catch((x) => x);
ok('no links -> 502 naming the fields', e.status === 502 && e.message.includes('links'));
reply = () => new Response('no', { status: 403 });
ok('blocked -> 502 with status', (await run('/api/ytmp4').catch((x) => x)).message.includes('403'));
process.exit(fail ? 1 : 0);
