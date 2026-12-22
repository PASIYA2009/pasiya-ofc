// Offline end-to-end test of /api/cartoons/download with a mocked network. Run: node test/cartoons_dl.mjs
import eps from '../scrapers/cartoons.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
const page = (links) => `<html><body><div class="entry-content">${links}</div></body></html>`;
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view';
const pages = {
  'https://cartoons.lk/ep1/': page(`<a class="btn-download" href="/go/tg">Download 1</a><a class="btn-download" href="/go/dr">Download 2</a><a href="https://t.me/chan/5">Telegram</a>`),
  'https://cartoons.lk/tg-only/': page(`<a href="https://t.me/chan/5">Telegram</a><a class="btn-download" href="/go/tg">Download</a>`)
};
const WORKER = 'https://cartoonlk-r2-stream.thushanmalinga01.workers.dev/d/AOQfTOKEN123';
const posts = [];
pages['https://cartoons.lk/season3/'] = '<html><body class="single postid-1267"><script>var cfg={"ajax":"/wp-admin/admin-ajax.php","nonce":"a4e4ff3507"};</script><a href="https://t.me/chan/5">Telegram</a></body></html>';
globalThis.fetch = async (u, init = {}) => {
  u = String(u);
  if (u === 'https://cartoons.lk/wp-admin/admin-ajax.php') {
    const b = Object.fromEntries(new URLSearchParams(String(init.body))); posts.push(b);
    if (b.nonce !== 'a4e4ff3507' || b.post_id !== '1267') return new Response(JSON.stringify({ success: false, data: 'bad nonce' }));
    const li = Number(b.link_index);
    if (li === 0) return new Response(JSON.stringify({ success: true, data: { url: 'https://cartoons.lk/dl/aaaa', provider: 'r2' } }));
    if (li === 1) return new Response(JSON.stringify({ success: true, data: { url: 'https://cartoons.lk/dl/bbbb', provider: 'drive' } }));
    return new Response(JSON.stringify({ success: false, data: 'no such link' }));
  }
  if (u === 'https://cartoons.lk/dl/aaaa') return new Response(JSON.stringify({ url: WORKER }));
  if (u === 'https://cartoons.lk/dl/bbbb') return new Response(JSON.stringify({ url: DRIVE }));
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
const dyn = await dl({ url: 'https://cartoons.lk/season3/', episode: '3' });
ok('ajax flow: 2 links, Direct first then Drive', dyn.count === 2 && dyn.links[0].label === 'Direct Download' && dyn.links[0].url === WORKER && dyn.links[1].host === 'Google Drive');
ok('direct link marked direct + temporary, drive has directUrl + working', dyn.links[0].direct === true && dyn.links[0].temporary === true && dyn.links[1].directUrl.includes('confirm=t') && dyn.links[1].working === true);
ok('request used the right fields (episode 3 -> episode_index 2)', posts[0].action === 'get_movie_link' && posts[0].type === 'episode' && posts[0].action_type === 'download' && posts[0].episode_index === '2' && posts[0].link_index === '0');
ok('Telegram link on that page is not returned', !dyn.links.some((l) => /t\.me/.test(l.url)));
process.exit(fail ? 1 : 0);
