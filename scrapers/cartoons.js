// cartoons.lk public-page scraper (search / details / download links).
// Reads public pages only. No login, CAPTCHA or paywall is bypassed.
// cartoons.lk is a WordPress site, so the parsing is tolerant: it tries the usual WordPress markup first and falls back to plain links.
import { HttpError, fetchT, stripHtml, decodeEntities, param, cached } from '../system/util.js';
import { parseDriveUrl } from './gdrive.js';
import gdrive from './gdrive.js';

const BASE = 'https://cartoons.lk';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
const isSite = (u) => { try { const h = new URL(u).hostname.toLowerCase(); return h === 'cartoons.lk' || h.endsWith('.cartoons.lk'); } catch { return false; } };

const abs = (v, base = BASE) => { try { const u = new URL(decodeEntities(String(v || '').trim()), base); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } };
const attrs = (tag) => { const o = {}; for (const m of String(tag || '').matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) o[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? ''); return o; };
const text = (s) => stripHtml(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, ''));
const metas = (html) => [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0]));
const meta = (html, key) => metas(html).find((a) => (a.property || a.name || '').toLowerCase() === key)?.content || null;
const imgOf = (html, base) => { const a = attrs(html.match(/<img\b[^>]*>/i)?.[0] || ''); return abs(a['data-src'] || a['data-lazy-src'] || a['data-original'] || (a.srcset || '').split(/[\s,]+/)[0] || a.src, base); };

async function getHtml(url) {
  let r;
  try { r = await fetchT(url, { headers: HEADERS, redirect: 'follow' }, 15000); } catch (e) { throw new HttpError(e?.status || 502, e?.message || 'Could not reach cartoons.lk.'); }
  if (r.status === 404) throw new HttpError(404, 'Page not found on cartoons.lk.');
  if (!r.ok) throw new HttpError(502, `cartoons.lk answered HTTP ${r.status}.`);
  if (!isSite(r.url || url)) throw new HttpError(502, 'cartoons.lk redirected to another site.');
  return { html: await r.text(), url: r.url || url };
}
const sitePage = (raw) => {
  const u = abs(raw);
  if (!u || !isSite(u)) throw new HttpError(400, 'url must be a https://cartoons.lk/... page address.');
  return u;
};

const anchors = (html, base) => [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => { const a = attrs(m[1]); return { url: abs(a.href, base), text: text(a.title || m[2]), rel: a.rel || '', cls: a.class || '', inner: m[2] }; }).filter((x) => x.url);

// ---------- search ----------
export function parseSearch(html, base = BASE, limit = 12) {
  const out = [], seen = new Set();
  const add = (title, url, poster, snippet) => {
    title = String(title || '').replace(/\s+/g, ' ').trim();
    if (!title || title.length < 2 || !url || seen.has(url) || !isSite(url)) return;
    const path = new URL(url).pathname;
    if (path.length < 2 || /^\/(wp-admin|wp-json|wp-content|category|tag|author|page|feed|\?s=)/i.test(path)) return;
    seen.add(url); out.push({ title, url, poster: poster || null, snippet: snippet || null });
  };
  // 1) WordPress post blocks
  for (const m of html.matchAll(/<(article|li|div)\b[^>]*class=["'][^"']*\b(?:post|type-post|search-result|item|result)\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (out.length >= limit) break;
    const block = m[2];
    const link = block.match(/<(?:h1|h2|h3|h4)\b[^>]*>[\s\S]*?<a\b([^>]*)>([\s\S]*?)<\/a>/i) || block.match(/<a\b([^>]*class=["'][^"']*(?:title|entry)[^"']*["'][^>]*)>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const a = attrs(link[1]);
    add(text(link[2]) || a.title, abs(a.href, base), imgOf(block, base), text(block.match(/<(?:p|div)\b[^>]*class=["'][^"']*(?:excerpt|summary|desc)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div)>/i)?.[1] || '').slice(0, 200));
  }
  // 2) fallback: any heading link, then any link that wraps an image
  if (!out.length) for (const m of html.matchAll(/<(?:h1|h2|h3|h4)\b[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) { const a = attrs(m[1]); add(text(m[2]) || a.title, abs(a.href, base)); if (out.length >= limit) break; }
  if (!out.length) for (const x of anchors(html, base)) { if (/<img\b/i.test(x.inner)) add(x.text || attrs(x.inner.match(/<img\b[^>]*>/i)?.[0]).alt, x.url, imgOf(x.inner, base)); if (out.length >= limit) break; }
  return out.slice(0, limit);
}

async function search(p) {
  const q = String(p.q || p.query || '').trim();
  if (!q) throw new HttpError(400, 'q (search text) is required.');
  if (q.length > 100) throw new HttpError(400, 'q is too long (max 100 characters).');
  const limit = Math.max(1, Math.min(30, parseInt(p.limit, 10) || 12));
  const page = Math.max(1, Math.min(20, parseInt(p.page, 10) || 1));
  const data = await cached(`cartoons:s:${q.toLowerCase()}:${page}`, 300, async () => {
    const { html, url } = await getHtml(`${BASE}/${page > 1 ? `page/${page}/` : ''}?s=${encodeURIComponent(q)}`);
    return { html, url };
  });
  const results = parseSearch(data.html, data.url, limit);
  return { site: 'cartoons.lk', query: q, page, count: results.length, results };
}

// ---------- download link finder (shared by details + download) ----------
const FILE_EXT = /\.(mp4|mkv|avi|mov|m4v|webm|mp3|zip|rar|7z)(?:$|\?)/i;
const HOSTS = [[/drive\.google\.com|docs\.google\.com/, 'Google Drive'], [/mega\.nz|mega\.io/, 'MEGA'], [/mediafire\.com/, 'MediaFire'], [/pixeldrain\.com/, 'Pixeldrain'], [/t\.me|telegram\./, 'Telegram'], [/dropbox\.com/, 'Dropbox'], [/terabox|1024tera/, 'TeraBox'], [/gofile\.io/, 'GoFile'], [/sharepoint|onedrive|1drv\.ms/, 'OneDrive'], [/archive\.org/, 'Archive.org'], [/catbox\.moe/, 'Catbox']];
const hostName = (u) => HOSTS.find(([re]) => re.test(u))?.[1] || null;
const BAD = /facebook\.com|twitter\.com|x\.com\/|instagram\.com|whatsapp|pinterest|linkedin|youtube\.com\/(?:channel|user|@)|wp-login|\/feed\/?$|#respond|googletagmanager|gravatar|fonts\.g/i;

// Only Google Drive and direct files are wanted (Telegram etc. are dropped). all=true keeps every other host except Telegram.
const wanted = (url, all) => { const h = hostName(url); if (h === 'Telegram') return false; return all || FILE_EXT.test(url) || h === 'Google Drive' || isSite(url); };
export const driveDirect = (url) => {
  const d = parseDriveUrl(url);
  if (!d || d.kind === 'folder' || !d.id) return null;
  return d.kind === 'file' ? `https://drive.usercontent.google.com/download?id=${d.id}&export=download&confirm=t` : null;
};

export function findLinks(html, base = BASE, all = false) {
  const found = new Map();
  const add = (raw, label, why) => {
    const url = abs(String(raw || '').replace(/\\\//g, '/'), base);
    if (!url || BAD.test(url) || found.has(url) || !wanted(url, all)) return;
    found.set(url, { label: String(label || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Download', url, host: hostName(url) || (isSite(url) ? 'cartoons.lk' : new URL(url).hostname), direct: FILE_EXT.test(url), ...(driveDirect(url) ? { directUrl: driveDirect(url) } : null), why });
  };
  for (const x of anchors(html, base)) {
    const blob = `${x.text} ${x.cls}`.toLowerCase(), u = x.url;
    if (FILE_EXT.test(u) || hostName(u)) add(u, x.text, 'file-host');
    else if (/download|බාගත|dl-|btn-download|download-btn/.test(blob) || /\/(?:download|dl|links?|go|out|redirect|get)(?:\/|\?|$)/i.test(new URL(u).pathname + new URL(u).search)) add(u, x.text, 'download-button');
  }
  for (const m of html.matchAll(/<(?:iframe|source|video|button|form|a)\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    for (const k of ['data-href', 'data-url', 'data-link', 'data-download', 'data-src', 'src', 'action']) if (a[k] && (FILE_EXT.test(a[k]) || hostName(a[k]))) add(a[k], a.title || a['aria-label'] || a.value || 'Download', 'attribute');
  }
  for (const u of html.replace(/\\u0026/gi, '&').replace(/&amp;/g, '&').match(/https?:\\?\/\\?\/[^\s"'<>\\]+(?:\\\/[^\s"'<>\\]+)*/gi) || []) { const c = u.replace(/\\\//g, '/').replace(/[),;]+$/, ''); if (FILE_EXT.test(c) || hostName(c)) add(c, 'Download', 'embedded'); }
  return [...found.values()].sort((a, b) => Number(b.direct) - Number(a.direct));
}

// ---------- details ----------
export function parseDetails(html, url) {
  const title = text(meta(html, 'og:title') || html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '') || null;
  const body = html.match(/<(?:div|section|article)\b[^>]*class=["'][^"']*(?:entry-content|post-content|the-content|single-content)[^"']*["'][^>]*>([\s\S]*)/i)?.[1] || html;
  const description = text(meta(html, 'og:description') || meta(html, 'description') || '') || null;
  const tags = [...new Set(anchors(html, url).filter((a) => /\btag\b|category/.test(a.rel) || /\/(?:category|tag|genre)\//i.test(a.url)).map((a) => a.text).filter((t) => t && t.length < 40))];
  const episodes = []; const seen = new Set();
  for (const a of anchors(body, url)) {
    if (!isSite(a.url) || seen.has(a.url) || a.url === url) continue;
    if (/\b(?:episode|ep\.?\s*\d|season|s\d{1,2}\s*e\d{1,3}|part\s*\d)/i.test(a.text) || /\b(episode|season|ep-?\d)/i.test(a.url)) { seen.add(a.url); episodes.push({ title: a.text.slice(0, 120), url: a.url }); }
  }
  const info = {};
  for (const m of body.matchAll(/<(?:li|p|strong|b|span|td)\b[^>]*>\s*(?:<strong>|<b>)?\s*(Language|Year|Genre|Quality|Duration|Episodes?|Size|Subtitles?|Audio|Release Date|Rating)\s*:?\s*(?:<\/strong>|<\/b>)?\s*:?\s*([^<]{1,80})/gi)) info[m[1].toLowerCase()] = text(m[2]).replace(/^[:\s-]+/, '');
  const postId = postIdOf(html), episodeCount = Number(text(html).match(/(\d{1,4})\s*episodes?\b/i)?.[1]) || null;
  return { title, url, postId: postId ? Number(postId) : null, episodeCount, poster: abs(meta(html, 'og:image') || meta(html, 'twitter:image'), url) || imgOf(body, url), description, categories: tags.slice(0, 12), info, episodes: episodes.slice(0, 100), downloadLinks: findLinks(html, url).slice(0, 40) };
}

async function details(p) {
  const url = sitePage(p.url);
  const { html, url: final } = await cached('cartoons:d:' + url, 300, () => getHtml(url));
  const d = parseDetails(html, final);
  if (!d.title) throw new HttpError(404, 'No cartoon page was found at that address.');
  return { site: 'cartoons.lk', ...d };
}

// ---------- dynamic links (the site's own Download button) ----------
// The Download button calls WordPress admin-ajax (action=get_movie_link) -> /dl/<hash> -> JSON with the real file URL.
const firstMatch = (html, res) => { for (const re of res) { const m = html.match(re); if (m) return m[1]; } return null; };
export const nonceOf = (html) => firstMatch(html, [/["']nonce["']\s*:\s*["']([a-f0-9]{8,12})["']/i, /\bnonce\s*[=:]\s*["']([a-f0-9]{8,12})["']/i, /data-nonce=["']([a-f0-9]{8,12})["']/i, /[\w]*nonce[\w]*["']?\s*[:=]\s*["']([a-f0-9]{8,12})["']/i]);
export const postIdOf = (html) => firstMatch(html, [/\bpostid-(\d+)/, /["']post_?id["']\s*:\s*["']?(\d+)/i, /data-post-?id=["'](\d+)/i, /rel=["']shortlink["'][^>]*\?p=(\d+)/i, /[?&]p=(\d+)["']/]);

async function followDl(u, page) {
  for (let i = 0; i < 4; i++) {
    const r = await fetchT(u, { headers: { ...HEADERS, Accept: 'application/json, */*', Referer: page, Origin: BASE }, redirect: 'manual' }, 12000);
    const loc = r.headers.get('location');
    let next = r.status >= 300 && r.status < 400 && loc ? abs(loc, u) : null;
    if (!next) {
      const body = await r.text();
      try { const j = JSON.parse(body); next = abs(j.url || j.data?.url || j.link || j.data?.link, u); } catch { next = abs(body.match(/https?:\/\/[^\s"'<>\\]+/)?.[0]?.replace(/\\\//g, '/'), u); }
    }
    if (!next) throw new HttpError(502, 'The site did not return a file link.');
    if (!(isSite(next) && /\/dl\//.test(next))) return next; // not another hop: this is the file
    u = next;
  }
  throw new HttpError(502, 'Too many link hops.');
}

async function dynamicLinks(html, page, p) {
  const nonce = nonceOf(html), postId = postIdOf(html);
  if (!nonce || !postId) throw new HttpError(404, `no ${!nonce ? 'nonce' : 'post id'} in the page`);
  const type = ['movie', 'episode'].includes(p.type) ? p.type : 'episode';
  const ep = Math.max(1, Math.min(500, parseInt(p.episode, 10) || 1)) - 1;
  const out = [];
  for (let li = 0; li < 4; li++) {
    const body = new URLSearchParams({ action: 'get_movie_link', nonce, post_id: postId, type, action_type: 'download', episode_index: String(ep), link_index: String(li) });
    const r = await fetchT(`${BASE}/wp-admin/admin-ajax.php`, { method: 'POST', headers: { ...HEADERS, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, */*', Origin: BASE, Referer: page }, body }, 12000);
    const j = await r.json().catch(() => null);
    if (!j?.success || !j.data?.url) { if (li === 0) throw new HttpError(404, typeof j?.data === 'string' ? j.data : j?.data?.message || `site answered HTTP ${r.status} for episode ${ep + 1}`); break; }
    const provider = String(j.data.provider || '');
    if (/telegram/i.test(provider)) continue;
    let url;
    try { url = abs(j.data.url) && isSite(j.data.url) ? await followDl(j.data.url, page) : j.data.url; } catch (e) { if (li === 0) throw e; continue; }
    if (!url || hostName(url) === 'Telegram') continue;
    const drive = hostName(url) === 'Google Drive';
    out.push({ label: drive ? 'Google Drive' : 'Direct Download', provider: provider || null, url, host: drive ? 'Google Drive' : new URL(url).hostname, direct: !drive, ...(driveDirect(url) ? { directUrl: driveDirect(url) } : null), ...(drive ? null : { temporary: true }), episode: ep + 1 });
  }
  return out;
}

// ---------- download ----------
// A cartoons.lk button (/go/xyz) is followed ONE hop (manual redirect, never fetched on other hosts) to see where it points.
async function hop(link) {
  if (!isSite(link.url) || FILE_EXT.test(link.url)) return link;
  try {
    const r = await fetchT(link.url, { headers: HEADERS, redirect: 'manual' }, 10000);
    const loc = r.headers.get('location');
    if (r.status < 300 || r.status >= 400 || !loc) return null;
    const url = abs(loc, link.url);
    if (!url || !wanted(url, false) || isSite(url)) return null;
    return { ...link, url, host: hostName(url) || new URL(url).hostname, direct: FILE_EXT.test(url), ...(driveDirect(url) ? { directUrl: driveDirect(url) } : null) };
  } catch { return null; }
}
// Ask Drive (headers only) for the real file name and size, so the user knows the link works.
async function checkDrive(link) {
  if (!link.directUrl) return link;
  try {
    const res = await gdrive.find((e) => e.path === '/api/scraper/gdrive/resolve').run({ url: link.url });
    const r = res?.result || res;
    return { ...link, directUrl: r.downloadUrl || link.directUrl, filename: r.name || null, size: r.size || null, mimeType: r.mimeType || null, working: true };
  } catch (e) { return { ...link, working: false, problem: e?.message || 'Drive check failed' }; }
}

async function download(p) {
  const raw = abs(p.url);
  const all = ['1', 'true', 'yes'].includes(String(p.all || '').toLowerCase());
  if (!raw) throw new HttpError(400, 'url is required (a cartoons.lk page, or one of its download links).');
  let links;
  if (!isSite(raw)) {
    if (hostName(raw) === 'Telegram') throw new HttpError(400, 'Telegram links are not supported. Only Google Drive and direct file links are returned.');
    links = [{ label: 'Download', url: raw, host: hostName(raw) || new URL(raw).hostname, direct: FILE_EXT.test(raw), ...(driveDirect(raw) ? { directUrl: driveDirect(raw) } : null) }];
  } else {
    let r;
    try { r = await fetchT(raw, { headers: HEADERS, redirect: 'manual' }, 15000); } catch (e) { throw new HttpError(502, e?.message || 'Could not reach cartoons.lk.'); }
    const loc = r.headers.get('location') && abs(r.headers.get('location'), raw);
    if (r.status >= 300 && r.status < 400 && loc) {
      if (!isSite(loc)) return download({ url: loc, all: p.all });
      if ((p._depth || 0) >= 3) throw new HttpError(502, 'Too many redirects.');
      return download({ url: loc, all: p.all, _depth: (p._depth || 0) + 1 });
    }
    if (!r.ok) throw new HttpError(r.status === 404 ? 404 : 502, `cartoons.lk answered HTTP ${r.status}.`);
    const ct = r.headers.get('content-type') || '';
    if (!/html/i.test(ct)) links = [{ label: 'File', url: raw, host: 'cartoons.lk', direct: true, contentType: ct, size: Number(r.headers.get('content-length')) || null }];
    else {
      const html = await r.text();
      let ajaxErr = null;
      try { const dyn = await dynamicLinks(html, raw, p); if (dyn.length) links = dyn; } catch (e) { ajaxErr = e?.message || 'failed'; }
      if (!links) {
        const hadTelegram = /t\.me\/|telegram\./i.test(html);
        links = (await Promise.all(findLinks(html, raw, all).slice(0, 12).map(hop))).filter(Boolean);
        links = [...new Map(links.map((l) => [l.url, l])).values()];
        if (!links.length) throw new HttpError(404, (hadTelegram ? 'This page only has Telegram links. No Google Drive or direct download link was found.' : 'No Google Drive or direct download link was found on that page.') + (ajaxErr ? ` (download-button lookup: ${ajaxErr})` : ''));
      }
    }
  }
  links = await Promise.all(links.slice(0, 6).map(checkDrive));
  return { site: 'cartoons.lk', source: raw, count: links.length, links };
}

export default [
  { path: '/api/cartoons/search', category: 'Cartoons', name: 'Cartoons.lk Search', cost: 1, isNew: true, desc: 'Search cartoons on cartoons.lk (title, page link, poster)', params: [param('q', 'Ben 10', 'Cartoon name'), param('limit', '12', 'Max results (1-30)', false), param('page', '1', 'Result page', false)], run: search },
  { path: '/api/cartoons/details', category: 'Cartoons', name: 'Cartoons.lk Details', cost: 1, isNew: true, desc: 'Title, poster, description, categories, episodes and download links of one cartoons.lk page', params: [param('url', 'https://cartoons.lk/ben-10-ultimate-alien-season-3-sinhala-dubbed-cartoon/', 'cartoons.lk page link (from search)')], run: details },
  { path: '/api/cartoons/download', category: 'Cartoons', name: 'Cartoons.lk Download', cost: 1, isNew: true, desc: 'Google Drive direct-download links and direct file links from a cartoons.lk page (Telegram links are skipped)', params: [param('url', 'https://cartoons.lk/ben-10-ultimate-alien-season-3-sinhala-dubbed-cartoon/', 'cartoons.lk episode page or download-button link'), param('episode', '1', 'Episode number (1 = first)', false), param('all', '', '1 = also list MEGA, MediaFire etc. (Telegram is never listed)', false)], run: download }
];
