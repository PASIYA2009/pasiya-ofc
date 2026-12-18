// Offline test: watch-page source (ytInitialPlayerResponse) is used when the app-client API gives no links. Run: node test/watchpage.mjs
import { youtube } from '../scrapers/download.js';
import ytq from '../scrapers/yt_quality.js';
let fail = 0; const ok = (n: string | number, c: any) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const j = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
const pr = { playabilityStatus: { status: 'OK' }, videoDetails: { title: 'Watch vid' }, streamingData: {
  formats: [{ url: 'https://gv/360.mp4', mimeType: 'video/mp4; codecs="avc1"', height: 360, qualityLabel: '360p' }, { signatureCipher: 'url=https%3A%2F%2Fgv%2Fbad.mp4&s=XYZ', mimeType: 'video/mp4', height: 720 }],
  adaptiveFormats: [{ url: 'https://gv/a.m4a', mimeType: 'audio/mp4; codecs="mp4a"', bitrate: 128000 }, { url: 'https://gv/720v.mp4', mimeType: 'video/mp4', height: 720, fps: 30 }] } };
let calls: string[] = [];
(globalThis as any).fetch = async (input: any) => {
  const u = String(input?.url || input); calls.push(u);
  if (u.includes('/youtubei/v1/player')) return j({ error: 'x' }, 502);
  if (u.includes('youtube.com/watch')) return new Response('<html><script>var ytInitialPlayerResponse = ' + JSON.stringify(pr) + ';var meta = {};</script></html>', { status: 200 });
  return j({}, 500);
};
const P = { url: 'https://youtu.be/dQw4w9WgXcQ' };
let r = await youtube(P, {});
ok('video link comes from watch page (ciphered skipped)', r.download.url === 'https://gv/360.mp4' && r.download.title === 'Watch vid');
r = await youtube({ ...P, type: 'audio' }, {});
ok('audio link from watch page', r.download.url === 'https://gv/a.m4a');
ok('no mirrors needed', !calls.some((u) => /piped|invidious/.test(u)));
const q = await ytq[0].run({ ...P, url: 'https://youtu.be/dQw4w9WgXcQ' }, {});
ok('quality list works from watch page', q.qualities.some((x) => x.height === 720 && x.needsAudioMerge) && q.audio?.url === 'https://gv/a.m4a');
// 403 on the player API is still NOT bypassed
(globalThis as any).fetch = async (input: any) => { const u = String(input?.url || input); calls.push(u); return u.includes('/youtubei/v1/player') ? j({}, 403) : new Response('<script>var ytInitialPlayerResponse = ' + JSON.stringify(pr) + ';</script>'); };
calls = []; let e: any; try { await youtube({ ...P, url: 'https://youtu.be/eeeeeeeeeee' }, {}); } catch (x) { e = x; }
ok('403 is reported, watch page not used to dodge it', e?.code === 'YOUTUBE_ACCESS_RESTRICTED' && !calls.some((u) => u.includes('youtube.com/watch')));
console.log(fail ? 'FAILED' : 'ALL PASSED'); process.exit(fail ? 1 : 0);
