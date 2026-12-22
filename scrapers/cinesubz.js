// CineSubz public-page scraper for the PASIYA API (Cloudflare Workers / Vercel).
// Reads publicly exposed metadata and public links only. It does not bypass login,
// CAPTCHA, DRM, paywalls, or manual confirmation steps.
import { HttpError, fetchT, stripHtml, decodeEntities, param } from '../system/util.js';

const BASE_URL = 'https://cinesubz.net';
const ALLOWED_HOSTS = new Set(['cinesubz.net', 'cinesubz.org', 'cinesubz.co', 'cinesubz.lk']);
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Referer': BASE_URL + '/'
};
const MEDIA_EXT = /\.(?:mp4|mkv|avi|mov|m4v|webm|mp3|m4a|aac|wav|zip|rar|7z)(?:$|[?#])/i;
const MEDIA_TYPE = /^(?:video\/|audio\/|application\/(?:octet-stream|x-rar|zip|x-7z-compressed))/i;

function absoluteUrl(value, base = BASE_URL) {
  try { const u = new URL(decodeEntities(String(value || '').trim()), base); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; }
  catch { return null; }
}
function isCineSubzUrl(value) {
  const u = absoluteUrl(value); if (!u) return false;
  const host = new URL(u).hostname.toLowerCase();
  return [...ALLOWED_HOSTS].some((h) => host === h || host.endsWith('.' + h));
}
function attrs(tag) {
  const out = {};
  for (const m of String(tag || '').matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}
function cleanText(s) { return stripHtml(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')).trim(); }
function metaTags(html) { return [...String(html).matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0])); }
function metaValue(meta, key) { return meta.find((a) => (a.property || a.name || '').toLowerCase() === key.toLowerCase())?.content || null; }
function pageTitle(html) {
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i), title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return cleanText(metaValue(metaTags(html), 'og:title') || h1?.[1] || title?.[1] || '') || null;
}
function imageFrom(html, base) {
  const meta = metaTags(html), og = metaValue(meta, 'og:image') || metaValue(meta, 'twitter:image');
  if (og) return absoluteUrl(og, base);
  const img = html.match(/<img\b[^>]*>/i)?.[0] || '', a = attrs(img);
  return absoluteUrl(a['data-src'] || a['data-lazy-src'] || a.src || '', base);
}
async function getHtml(url) {
  let response;
  try { response = await fetchT(url, { headers: HEADERS, redirect: 'follow' }, 15000); }
  catch (e) { throw new HttpError(502, e?.message || 'Could not connect to CineSubz.'); }
  if (!response.ok) throw new HttpError(response.status === 404 ? 404 : 502, `CineSubz returned HTTP ${response.status}.`);
  const finalUrl = response.url || url;
  if (!isCineSubzUrl(finalUrl)) throw new HttpError(502, 'CineSubz redirected to an unsupported host.');
  return { html: await response.text(), finalUrl };
}
function anchors(html, base) {
  const out = [];
  for (const m of String(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const a = attrs(m[1]), url = absoluteUrl(a.href, base), text = cleanText(a.title || m[2]);
    if (url) out.push({ url, text: text || 'Open link', rel: a.rel || '' });
  }
  return out;
}
function mediaType(url, hint = '') { return /\/tv-shows?\//i.test(url) || /\b(tv|series|show)\b/i.test(hint) ? 'tv' : 'movie'; }
function validMediaPage(url) {
  if (!isCineSubzUrl(url)) return false;
  return !/^\/(wp-admin|wp-json|category|tag|page|search|genre|movies|tv-shows)(\/|$)/i.test(new URL(url).pathname);
}
function parseMediaGrid(html, base, defaultType = 'movie', limit = 30) {
  const out = [], seen = new Set();
  const blocks = [...String(html).matchAll(/<(article|div)\b([^>]*class=["'][^"']*(?:item|result|movie|tv)[^"']*["'][^>]*)>([\s\S]*?)<\/\1>/gi)];
  for (const m of blocks) {
    const block = m[0], linkMatch = block.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const a = attrs(linkMatch[1]), url = absoluteUrl(a.href, base);
    if (!url || !isCineSubzUrl(url) || !validMediaPage(url) || seen.has(url)) continue;
    const title = cleanText(a.title || linkMatch[2] || attrs(block.match(/<h[1-6]\b[^>]*>/i)?.[0] || '')['title'] || '');
    if (title.length < 2) continue;
    const img = attrs(block.match(/<img\b[^>]*>/i)?.[0] || '');
    const get = (re) => cleanText(block.match(re)?.[1] || '') || null;
    seen.add(url);
    out.push({ title, url, poster: absoluteUrl(img['data-src'] || img['data-lazy-src'] || img.src || '', base), type: mediaType(url, block) === 'tv' ? 'tv' : defaultType, year: get(/class=["'][^"']*(?:year|date)[^"']*["'][^>]*>([\s\S]*?)<\//i), rating: get(/class=["'][^"']*rating[^"']*["'][^>]*>([\s\S]*?)<\//i), quality: get(/class=["'][^"']*(?:quality|miga)[^"']*["'][^>]*>([\s\S]*?)<\//i) });
    if (out.length >= limit) break;
  }
  // Fallback for themes where result cards are not wrapped in article.item.
  if (!out.length) {
    for (const a of anchors(html, base)) {
      if (!isCineSubzUrl(a.url) || !validMediaPage(a.url) || a.text.length < 2 || /^(read more|view|details)$/i.test(a.text) || seen.has(a.url)) continue;
      seen.add(a.url); out.push({ title: a.text, url: a.url, poster: null, type: mediaType(a.url, a.text) });
      if (out.length >= limit) break;
    }
  }
  return out;
}
function extractPublicLinkCandidates(html, base) {
  const found = [], add = (raw, text = 'Open link') => { const url = absoluteUrl(String(raw || '').replace(/\\\//g, '/'), base); if (url) found.push({ url, text: cleanText(text) || 'Open link' }); };
  for (const item of anchors(html, base)) {
    const u = new URL(item.url), hint = `${item.text} ${u.pathname} ${u.search} ${u.hostname}`.toLowerCase();
    if (/download|watch|server|mirror|link|drive|mega|mediafire|pixeldrain|stream|1080p|720p|480p|4k|\.(mp4|mkv|avi|mov|m4v|zip|rar)/.test(hint) || /\/(links?|download|watch|go|out|redirect)(\/|$)/i.test(u.pathname)) add(item.url, item.text);
  }
  for (const m of String(html).matchAll(/<(?:a|button|iframe|form)\b[^>]*>/gi)) {
    const a = attrs(m[0]), label = a.title || a['aria-label'] || a.value || a.name || a.class || '';
    for (const key of ['href','src','data-href','data-url','data-link','data-download','action']) if (a[key]) add(a[key], label);
    if (a.onclick) for (const x of a.onclick.match(/https?:\/\/[^\s"'<>]+/gi) || []) add(x, label);
  }
  const source = String(html).replace(/\\u0026/gi, '&').replace(/\\\//g, '/').replace(/&amp;/g, '&');
  for (const x of source.match(/https?:\/\/[^\s"'<>\\]+/gi) || []) {
    const url = absoluteUrl(x.replace(/[),;]+$/g, ''), base); if (url && /download|drive|mega|mediafire|pixeldrain|\.mp4|\.mkv|\/file\/|\/download/i.test(url)) add(url, 'Download link');
  }
  return [...new Map(found.map((x) => [x.url, x])).values()];
}
function parseDetails(html, url) {
  const meta = metaTags(html), genres = [];
  for (const a of anchors(html, url)) if (/\/genre\//i.test(a.url) && a.text && !genres.includes(a.text)) genres.push(a.text);
  const synopsis = metaValue(meta, 'og:description') || metaValue(meta, 'description') || cleanText(html.match(/class=["'][^"']*(?:wp-content|entry-content)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section)>/i)?.[1] || '');
  const seasons = [];
  for (const sm of html.matchAll(/<(?:div|section)\b[^>]*class=["'][^"']*(?:se-c|episodios)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section)>/gi)) {
    const block = sm[1], label = cleanText(block.match(/class=["'][^"']*(?:se-t|title-season)[^"']*["'][^>]*>([\s\S]*?)<\//i)?.[1] || '');
    const seasonNumber = Number((label.match(/\d+/) || [])[0]) || 1, episodes = [];
    for (const a of anchors(block, url)) if (a.url !== url && /episode|episodio|\bs\d+e\d+\b/i.test(a.text + ' ' + a.url)) {
      const nums = (a.text.match(/(?:episode|ep)?\s*(\d+)/i) || a.url.match(/episode[-/](\d+)/i) || [])[1];
      episodes.push({ seasonNumber, episodeNumber: Number(nums) || episodes.length + 1, title: a.text, url: a.url });
    }
    if (episodes.length) seasons.push({ seasonNumber, episodes });
  }
  const posterMeta = metaValue(meta, 'og:image');
  const title = pageTitle(html);
  const type = mediaType(url, html.match(/tv[- ]show|series/i)?.[0] || '');
  const links = extractPublicLinkCandidates(html, url);
  return { title, url, poster: absoluteUrl(posterMeta, url) || imageFrom(html, url), type, synopsis: cleanText(synopsis) || null, rating: cleanText(html.match(/class=["'][^"']*rating[^"']*["'][^>]*>([\s\S]*?)<\//i)?.[1] || '') || null, year: cleanText(html.match(/class=["'][^"']*(?:year|date)[^"']*["'][^>]*>([\s\S]*?)<\//i)?.[1] || '') || null, genres, downloadLinks: links.map((x) => ({ quality: x.text, link: x.url })), seasons };
}
function requiredUrl(p, field = 'url') {
  const url = absoluteUrl(p[field]);
  if (!url || !isCineSubzUrl(url) || !validMediaPage(url)) throw new HttpError(400, `A valid CineSubz ${field === 'url' ? 'page' : field} URL is required.`);
  return url;
}
async function search(p, wanted = 'all') {
  const q = String(p.q || p.query || '').trim();
  if (!q) throw new HttpError(400, 'Search query "q" is required.');
  if (q.length > 120) throw new HttpError(400, 'Search query is too long (max 120 characters).');
  const limit = Math.max(1, Math.min(30, Number.parseInt(p.limit, 10) || 12));
  const { html, finalUrl } = await getHtml(`${BASE_URL}/?s=${encodeURIComponent(q)}`);
  let results = parseMediaGrid(html, finalUrl, 'movie', limit * 2);
  if (wanted !== 'all') results = results.filter((x) => x.type === wanted);
  results = results.slice(0, limit);
  return { success: true, site: 'CineSubz', query: q, type: wanted, count: results.length, results };
}
async function movieSearch(p) { return search(p, 'movie'); }
async function tvSearch(p) { return search(p, 'tv'); }
async function details(p, expected = 'all') {
  const url = requiredUrl(p), { html, finalUrl } = await getHtml(url), result = parseDetails(html, finalUrl);
  if (expected !== 'all' && result.type !== expected) throw new HttpError(400, `The supplied URL is not a CineSubz ${expected} page.`);
  return { success: true, site: 'CineSubz', result };
}
async function movieDetails(p) { return details(p, 'movie'); }
async function tvInfo(p) { return details(p, 'tv'); }
async function genres(p) {
  const { html, finalUrl } = await getHtml(BASE_URL + '/');
  const results = [], seen = new Set();
  for (const a of anchors(html, finalUrl)) if (/\/genre\//i.test(a.url) && a.text && !seen.has(a.url)) { seen.add(a.url); results.push({ name: a.text, url: a.url }); }
  return { success: true, site: 'CineSubz', count: results.length, results };
}
async function latest(p, type = 'movie') {
  const page = type === 'tv' ? '/tv-shows/' : '/movies/';
  const { html, finalUrl } = await getHtml(BASE_URL + page);
  const results = parseMediaGrid(html, finalUrl, type, Math.max(1, Math.min(30, Number.parseInt(p.limit, 10) || 20)));
  return { success: true, site: 'CineSubz', type, count: results.length, results };
}
async function episode(p) {
  const url = requiredUrl(p), { html, finalUrl } = await getHtml(url), result = parseDetails(html, finalUrl);
  const links = result.downloadLinks || [];
  return { success: true, site: 'CineSubz', result: { page: finalUrl, title: result.title, poster: result.poster, synopsis: result.synopsis, downloadLinks: links, linkCount: links.length } };
}
function isSafePublicUrl(raw) {
  let u; try { u = new URL(raw); } catch { return false; }
  if (!['http:','https:'].includes(u.protocol) || u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1' || h === '::') return false;
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) { const a = v4.slice(1).map(Number); if (a.some((n) => n > 255) || a[0] === 0 || a[0] === 10 || a[0] === 127 || (a[0] === 169 && a[1] === 254) || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) || (a[0] === 192 && a[1] === 168) || a[0] >= 224) return false; }
  return true;
}
async function inspectPublicUrl(raw, depth = 0) {
  let current = absoluteUrl(raw);
  if (!current || !isSafePublicUrl(current) || depth > 5) return null;
  if (MEDIA_EXT.test(current)) return { url: current, contentType: null, filename: null };
  let response;
  try { response = await fetchT(current, { method: 'GET', headers: { ...HEADERS, Range: 'bytes=0-0' }, redirect: 'manual' }, 12000); }
  catch { return null; }
  if ([301,302,303,307,308].includes(response.status)) {
    const location = response.headers.get('location'); try { await response.body?.cancel(); } catch {}
    return location ? inspectPublicUrl(absoluteUrl(location, current), depth + 1) : null;
  }
  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim(), disposition = response.headers.get('content-disposition') || '', finalUrl = response.url || current;
  if (MEDIA_EXT.test(finalUrl) || MEDIA_TYPE.test(contentType) || /attachment/i.test(disposition)) {
    try { await response.body?.cancel(); } catch {}
    return { url: finalUrl, contentType: contentType || null, filename: (disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i) || [])[1] || null };
  }
  if (contentType && !/^(?:text\/html|application\/xhtml\+xml|text\/plain)$/i.test(contentType)) { try { await response.body?.cancel(); } catch {} return null; }
  const html = await response.text().catch(() => '');
  if (!html || !/(?:<html|<a\b|<iframe\b|<form\b|<script\b)/i.test(html)) return null;
  const candidates = extractPublicLinkCandidates(html, finalUrl).filter((x) => x.url !== finalUrl).sort((a,b) => Number(MEDIA_EXT.test(b.url)) - Number(MEDIA_EXT.test(a.url)));
  for (const candidate of candidates.slice(0, 6)) { const found = await inspectPublicUrl(candidate.url, depth + 1); if (found) return { ...found, sourcePage: finalUrl, label: candidate.text }; }
  return null;
}
async function directDownload(p) {
  const raw = String(p.url || p.link || '').trim(), url = absoluteUrl(raw);
  if (!url || !isSafePublicUrl(url)) throw new HttpError(400, 'A valid public HTTP/HTTPS download URL is required.');
  const direct = await inspectPublicUrl(url);
  if (!direct) throw new HttpError(404, 'No public direct media/file URL was found. The link may require JavaScript, login, CAPTCHA, or manual confirmation.');
  const ext = (new URL(direct.url).pathname.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || null;
  return { success: true, site: 'CineSubz', result: { page: url, directDownload: direct.url, downloadUrl: direct.url, filename: direct.filename, contentType: direct.contentType, extension: ext, isDirect: true } };
}
async function driveServer(p) {
  const url = requiredUrl(p), { html, finalUrl } = await getHtml(url), links = extractPublicLinkCandidates(html, finalUrl);
  const drives = links.filter((x) => /drive\.google|drive\.usercontent|googleusercontent/i.test(x.url + ' ' + x.text));
  return { success: true, site: 'CineSubz', page: finalUrl, count: drives.length, servers: drives };
}
async function driveToDirect(p) {
  const raw = String(p.url || p.link || '').trim();
  if (!/drive\.google\.com|drive\.usercontent\.google\.com|googleusercontent\.com/i.test(raw)) throw new HttpError(400, 'A public Google Drive URL is required.');
  return directDownload(p);
}

export default [
  { path: '/api/cinesubz/search', category: 'Movie', name: 'Cinesubz Search', cost: 1, isNew: true, desc: 'Search CineSubz movie titles', params: [param('q', 'Avatar', 'Movie title'), param('limit', '12', 'Maximum results', false)], run: movieSearch },
  { path: '/api/cinesubz/movie-details', category: 'Movie', name: 'Cinesubz Movie Details', cost: 1, isNew: true, desc: 'Get public movie metadata and available download link pages', params: [param('url', 'https://cinesubz.net/example-movie/', 'CineSubz movie page URL')], run: movieDetails },
  { path: '/api/cinesubz/genre', category: 'Movie', name: 'Cinesubz Genre', cost: 1, isNew: true, desc: 'List public CineSubz genres and their pages', params: [], run: genres },
  { path: '/api/cinesubz/latest', category: 'Movie', name: 'Cinesubz Latest', cost: 1, isNew: true, desc: 'Get latest public movie listings', params: [param('limit', '20', 'Maximum results', false)], run: (p) => latest(p, 'movie') },
  { path: '/api/cinesubz/tvshow-search', category: 'Movie', name: 'Cinesubz Tvshow Search', cost: 1, isNew: true, desc: 'Search CineSubz TV show titles', params: [param('q', 'Wednesday', 'TV show title'), param('limit', '12', 'Maximum results', false)], run: tvSearch },
  { path: '/api/cinesubz/tvshow-info', category: 'Movie', name: 'Cinesubz Tvshow Info', cost: 1, isNew: true, desc: 'Get public TV show information, seasons and episodes', params: [param('url', 'https://cinesubz.net/example-tv-show/', 'CineSubz TV show page URL')], run: tvInfo },
  { path: '/api/cinesubz/episode', category: 'Movie', name: 'Cinesubz Episode', cost: 1, isNew: true, desc: 'Get public episode information and its available link pages', params: [param('url', 'https://cinesubz.net/example-episode/', 'CineSubz episode page URL')], run: episode },
  { path: '/api/cinesubz/dl-drive-server', category: 'Download', name: 'Cinesubz Dl Drive Server', cost: 1, isNew: true, desc: 'Extract publicly listed Google Drive server links from a CineSubz page', params: [param('url', 'https://cinesubz.net/example-movie/', 'CineSubz movie or episode page URL')], run: driveServer },
  { path: '/api/cinesubz/direct-download', category: 'Download', name: 'Cinesubz Direct Download', cost: 1, isNew: true, desc: 'Resolve a public download link page to a direct media/file URL', params: [param('url', 'https://example.com/public-download-link', 'Public download link or link-page URL')], run: directDownload },
  { path: '/api/cinesubz/dl-drive-to-direct', category: 'Download', name: 'Cinesubz Dl Drive To Direct', cost: 1, isNew: true, desc: 'Resolve a publicly accessible Google Drive file URL when it exposes a direct file response', params: [param('url', 'https://drive.google.com/uc?id=FILE_ID', 'Public Google Drive file URL')], run: driveToDirect }
];
