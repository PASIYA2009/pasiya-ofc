// Offline end-to-end test of /api/cartoons/download with a mocked network. Run: node test/cartoons_dl.mjs
import eps from '../scrapers/cartoons.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const page = (links) => `<html><body><div class="entry-content">${links}</div></body></html>`;
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view';
const pages = {
  'https://cartoons.lk/ep1/': page(`<a class="btn-download" href="/go/tg">Download 1</a><a class="btn-download" href="/go/dr">Download 2</a><a href="https://t.me/chan/5">Telegram</a>`),
  'https://cartoons.lk/tg-only/': page(`<a href="https://t.me/chan/5">Telegram</a><a class="btn-download" href="/go/tg">Download</a>`)
};
globalThis.fetch = async (u, init = {}) => {
  u = String(u);
  if (u === 'https://cartoons.lk/go/tg') return new Response(null, { status: 302, headers: { location: 'https://t.me/chan/9' } });
  if (u === 'https://cartoons.lk/go/dr') return new Response(null, { status: 302, headers: { location: DRIVE } });
  if (pages[u]) return new Response(pages[u], { headers: { 'content-type': 'text/html' } });
  if (u.startsWith('https://drive.usercontent.google.com/download')) return new Response('x', { headers: { 'content-type': 'video/mp4', 'content-disposition': 'attachment; filename="Ben 10 - 01.mp4"', 'content-length': '12345' } });
  return new Response('nope', { status: 404 });
};
const dl = eps.find((e) => e.path === '/api/cartoons/download').run;
const r = await dl({ url: 'https://cartoons.lk/ep1/' });
ok('only the Drive link survives (Telegram button + Telegram link dropped)', r.count === 1 && r.links[0].host === 'Google Drive');
ok('direct download url + real filename + size', r.links[0].directUrl.includes('id=1AbCdEfGhIjKlMnOpQrStUv') && r.links[0].filename === 'Ben 10 - 01.mp4' && r.links[0].size === 12345 && r.links[0].working === true);
const e = await dl({ url: 'https://cartoons.lk/tg-only/' }).catch((x) => x);
ok('telegram-only page -> clear 404', e.status === 404 && /Telegram/.test(e.message));
const e2 = await dl({ url: 'https://t.me/abc/1' }).catch((x) => x);
ok('telegram url -> 400', e2.status === 400);
const d = await dl({ url: DRIVE });
ok('plain Drive url works', d.links[0].directUrl.includes('confirm=t'));
process.exit(fail ? 1 : 0);
