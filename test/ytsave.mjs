// Offline test with a MOCKED ytsave reply (does NOT prove the live site works; use test/ytsave-live.mjs). Run: node test/ytsave.mjs
import eps, { token } from '../scrapers/ytsave.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const DT = '1798000000.abcdef01.0123456789abcdef0123456789abcdef';
const item = (type, mediaQuality, mediaExtension, mediaId) => ({ type, mediaQuality, mediaExtension, mediaId, mediaDuration: '03:32', mediaFileSize: '1 MB' });
const good = () => Response.json({ api: { title: 'A/B', mediaItems: [item('Video', '360p', 'MP4', 'v360'), item('Video', '1080p', 'WEBM', 'w1080'), item('Video', '1080p', 'MP4', 'v1080'), item('Audio', '128K', 'M4A', 'a1'), item('Audio', '128K', 'MP3', 'a2')] } });
// The event is split across two chunks on purpose.
const sse = (id) => new Response(new ReadableStream({ start(c) { for (const s of ['data: {"status":"processing"}\n\ndata: {"status":"comp', `leted","fileUrl":"https://f/${id}"}\n\n`]) c.enqueue(new TextEncoder().encode(s)); c.close(); } }));
let list = good, stream = sse, sentDt;
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes('?id=')) return stream(new URL(url).searchParams.get('id'));
  if (init.method === 'POST') { sentDt = init.body.get('dt'); return list(); }
  return new Response(`<script>const dt = "${DT}";</script>`);
};
const run = (path, p = {}) => eps.find((x) => x.path === path).run({ url: 'https://youtu.be/dQw4w9WgXcQ', ...p }, {});
const a = await run('/api/yt/quality');
ok('lists formats', a.formats.length === 5 && a.title === 'A/B' && a.duration === '03:32');
ok('uses the token from the page', sentDt === DT);
ok('YTSAVE_DT wins', (await token({ YTSAVE_DT: 'x' })) === 'x');
ok('720 asked -> 360 (next lower)', (await run('/api/ytmp4', { quality: '720' })).download.url === 'https://f/v360');
ok('no quality -> best mp4', (await run('/api/ytmp4')).download.url === 'https://f/v1080');
const m = (await run('/api/ytmp3')).download;
ok('mp3 link + safe filename', m.url === 'https://f/a2' && m.filename === 'A_B.mp3');
stream = () => new Response('data: {"status":"processing"}\n\n');
ok('stream ends early -> 502', (await run('/api/ytmp4').catch((x) => x)).status === 502);
list = () => Response.json({ status: 'error' });
ok('no media items -> 502', (await run('/api/ytmp4').catch((x) => x)).status === 502);
list = () => new Response('no', { status: 403 });
ok('blocked -> 502 with status', (await run('/api/ytmp4').catch((x) => x)).message.includes('403'));
process.exit(fail ? 1 : 0);
