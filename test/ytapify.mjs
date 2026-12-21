// Offline test with mocked Apify answers (does NOT prove the live actor works). Run: node test/ytapify.mjs
import eps from '../scrapers/ytapify.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
let state = 'RUNNING'; const sent = [];
globalThis.fetch = async (u, init = {}) => {
  if (init.body) sent.push(JSON.parse(init.body));
  return new Response(JSON.stringify(String(u).includes('/datasets/')
    ? [{ videoId: 'dQw4w9WgXcQ', title: 'A/B', height: 720, downloadUrl: 'https://file/x' }]
    : { data: { id: 'run12345678', status: state, defaultDatasetId: 'd' } }));
};
const run = (path, p) => eps.find((x) => x.path === path).run({ url: 'https://youtu.be/dQw4w9WgXcQ', ...p }, { APIFY_TOKEN: 't' });
const err = await run('/api/ytmp4', {}).catch((e) => e);
ok('slow run -> 202 + job id', err.status === 202 && err.message.includes('job=run12345678'));
state = 'SUCCEEDED';
const r = await run('/api/ytmp4', { job: 'run12345678' });
ok('job finishes, safe filename', r.download.url === 'https://file/x' && r.download.filename === 'A_B.mp4' && sent.length === 1);
await run('/api/ytmp3', {});
ok('audio asks for mp3', sent.at(-1).format === 'mp3');
ok('bad job id -> 400', (await run('/api/ytmp4', { job: '../x' }).catch((e) => e)).status === 400);
process.exit(fail ? 1 : 0);
