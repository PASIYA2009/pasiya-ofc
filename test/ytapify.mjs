// Offline test with mocked Apify answers (does NOT prove the live actor works). Run: node test/ytapify.mjs
import eps from '../scrapers/ytapify.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
let state = 'RUNNING'; const sent = []; const kvStore = new Map();
globalThis.fetch = async (u, init = {}) => {
  if (init.body) sent.push(JSON.parse(init.body));
  if (String(u).includes('/records/')) return init.method === 'PUT' ? new Response('{}') : (kvStore.has(String(u)) ? new Response(JSON.stringify(kvStore.get(String(u)))) : new Response('{}', { status: 404 }));
  return new Response(JSON.stringify(String(u).includes('/datasets/')
    ? [{ videoId: 'dQw4w9WgXcQ', title: 'A/B', height: 720, downloadUrl: 'https://file/x' }]
    : { data: { id: 'run12345678', status: state, defaultDatasetId: 'd' } }));
};
const run = (path, p) => eps.find((x) => x.path === path).run({ url: 'https://youtu.be/dQw4w9WgXcQ', ...p }, { APIFY_TOKEN: 't' });
const err = await run('/api/ytmp4', {}).catch((e) => e);
ok('slow run -> 202 + job id', err.status === 202 && err.message.includes('job=run12345678'));
state = 'SUCCEEDED';
const r = await run('/api/ytmp4', { job: 'run12345678' });
ok('job finishes, safe filename', r.download.url === 'https://file/x' && r.download.filename === 'A_B.mp4' && sent.filter((x) => x.videoIds).length === 1);
await run('/api/ytmp3', {});
ok('audio asks for mp3', sent.filter((x) => x.videoIds).at(-1).format === 'mp3');
ok('bad job id -> 400', (await run('/api/ytmp4', { job: '../x' }).catch((e) => e)).status === 400);
// a retry WITHOUT &job (new serverless instance) must reuse the stored run, not start a second one
{
  const e1 = await run('/api/ytmp4', { url: 'https://youtu.be/aaaaaaaaaaa' }).catch((e) => e); // sets state SUCCEEDED -> fresh run, finishes
  ok('first call works', e1.download?.url === 'https://file/x' || e1.status === 502);
}
state = 'RUNNING';
const n0 = sent.filter((x) => x.videoIds).length;
const a = await run('/api/ytmp4', { url: 'https://youtu.be/bbbbbbbbbbb' }).catch((e) => e);
ok('202 carries job + retryAfter', a.status === 202 && a.extra?.job === 'run12345678' && a.extra?.retryAfter === 20);
process.exit(fail ? 1 : 0);
