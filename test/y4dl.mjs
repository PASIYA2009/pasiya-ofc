// Offline tests for the y4dl adapter. Run: node test/y4dl.mjs
import eps from '../scrapers/y4dl.js';
let fail = 0;
const ok = (name, condition) => { console.log((condition ? 'PASS ' : 'FAIL ') + name); if (!condition) fail++; };
globalThis.fetch = async (url, init = {}) => {
  ok('posts canonical YouTube URL', String(url).includes('www.y4dl.com/api/convert') && JSON.parse(init.body).url === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  return new Response(JSON.stringify({ title: 'A/B', videos: [
    { quality: '360p', format: 'mp4', url: 'https://cdn/360.mp4' },
    { quality: '720p', format: 'mp4', url: 'https://cdn/720.mp4' }
  ], audios: [{ quality: '320 kbps', format: 'mp3', url: 'https://cdn/audio.mp3' }] }));
};
const run = (path, p = {}) => eps.find(x => x.path === path).run({ url: 'https://youtu.be/dQw4w9WgXcQ', ...p }, {});
const v = await run('/api/ytmp4', { quality: '720' });
ok('MP4 quality and direct URL', v.download.url === 'https://cdn/720.mp4' && v.download.quality === '720p' && v.download.filename === 'A_B.mp4');
const a = await run('/api/ytmp3');
ok('MP3 direct URL', a.download.url === 'https://cdn/audio.mp3' && a.download.ext === 'mp3');
const q = await run('/api/yt/quality');
ok('quality endpoint lists video and audio', q.video.length === 2 && q.audio.length === 1);
const bad = await run('/api/ytmp4', { url: 'https://evil.example/video' }).catch(e => e);
ok('rejects non-YouTube host', bad.status === 400);
process.exit(fail ? 1 : 0);
