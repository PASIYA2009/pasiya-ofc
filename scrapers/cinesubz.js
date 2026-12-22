// CineSubz public-page scraper. Extracts only metadata and links exposed publicly.
import { HttpError, fetchT, stripHtml, decodeEntities, param } from '../system/util.js';

const BASE_URL = 'https://cinesubz.net';
const ALLOWED_HOSTS = new Set(['cinesubz.net', 'cinesubz.org', 'cinesubz.co', 'cinesubz.lk']);
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,si;q=0.7',
  'Referer': BASE_URL + '/'
};

function absoluteUrl(value, base = BASE_URL) {
  try {
    const u = new URL(decodeEntities(String(value || '').trim()), base);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}
function isCineSubzUrl(value) {
  const u = absoluteUrl(value); if (!u) return false;
  const host = new URL(u).hostname.toLowerCase();
  return ALLOWED_HOSTS.has(host) || [...ALLOWED_HOSTS].some((h) => host.endsWith('.' + h));
}
function attrs(tag) {
  const out = {};
  for (const m of String(tag || '').matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}
const clean = (s) => stripHtml(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')).replace(/\s+/g, ' ').trim();
function tags(html, tag) { return [...String(html).matchAll(new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'gi'))]; }
function metaTags(html) { return [...String(html).matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0])); }
function metaValue(meta, key) { return meta.find((a) => (a.property || a.name || '').toLowerCase() === key.toLowerCase())?.content || null; }
function getTitle(html) {
  const meta = metaTags(html), h1 = tags(html, 'h1')[0], title = tags(html, 'title')[0];
  return clean(metaValue(meta, 'og:title') || h1?.[2] || title?.[2] || '') || null;
}
function imageFrom(html, base) {
  const meta = metaTags(html), og = metaValue(meta, 'og:image') || metaValue(meta, 'twitter:image');
  if (og) return absoluteUrl(og, base);
  for (const m of String(html).matchAll(/<img\b[^>]*>/gi)) {
    const a = attrs(m[0]), candidate = a['data-src'] || a['data-lazy-src'] || a['data-original'] || a.src;
    if (candidate) { const u = absoluteUrl(candidate, base); if (u) return u; }
  }
  return null;
}
async function getHtml(url) {
  let response;
  try { response = await fetchT(url, { headers: HEADERS, redirect: 'follow' }, 18000); }
  catch (e) { throw new HttpError(502, e?.message || 'Could not connect to CineSubz.'); }
  if (!response.ok) throw new HttpError(response.status === 404 ? 404 : 502, `CineSubz returned HTTP ${response.status}.`);
  const finalUrl = response.url || url;
  if (!isCineSubzUrl(finalUrl)) throw new HttpError(502, 'CineSubz redirected to an unsupported host.');
  const html = await response.text();
  if (!html || !html.trim()) throw new HttpError(502, 'CineSubz returned an empty page.');
  if (/just a moment|cf-browser-verification|attention required|checking your browser/i.test(html.slice(0, 12000))) throw new HttpError(503, 'CineSubz is showing an anti-bot verification page to this server.');
  return { html, finalUrl };
}
function extractAnchors(html, base) {
  const out = [];
  for (const m of String(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const a = attrs(m[1]), url = absoluteUrl(a.href || a['data-href'] || a['data-url'], base);
    const imageAlt = m[2].match(/<img\b[^>]*>/i)?.[0] ? attrs(m[2].match(/<img\b[^>]*>/i)[0]).alt : '';
    if (url) out.push({ url, text: clean(a.title || a['aria-label'] || m[2] || imageAlt) || clean(imageAlt) || 'Open link', attrs: a, raw: m[0] });
  }
  return out;
}
function excludedPath(url) {
  const p = new URL(url).pathname.toLowerCase();
  return /^\/(?:wp-admin|wp-json|wp-content|wp-includes|category|tag|genre|page|author|search|feed|watch|links?)(?:\/|$)/.test(p) || p === '/';
}
function isMediaPage(url) {
  if (!isCineSubzUrl(url)) return false;
  const path = new URL(url).pathname.toLowerCase();
  if (/^\/(?:movies|movie|tv-shows|tvshow|series)\//.test(path)) return true;
  return !excludedPath(url);
}
function parseCards(html, base, defaultType = 'movie') {
  const results = [], seen = new Set(), blocks = [];
  for (const m of String(html).matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/gi)) blocks.push(m[0]);
  const cardRe = /<(div|li)\b([^>]*(?:class|id)\s*=\s*(?:"[^"]*(?:item|result|movie|post|film|serie|tv|search)[^"]*"|'[^']*(?:item|result|movie|post|film|serie|tv|search)[^']*')[^>]*)>([\s\S]*?)<\/\1>/gi;
  for (const m of String(html).matchAll(cardRe)) blocks.push(m[0]);
  const addCard = (block, anchor) => {
    if (!anchor || seen.has(anchor.url)) return;
    const path = new URL(anchor.url).pathname.toLowerCase();
    if (!isMediaPage(anchor.url) || (!(/\/(?:movies?|tv-shows?|series)\//.test(path) && isMediaPage(anchor.url)) && !/<img\b/i.test(block))) return;
    let title = anchor.text.replace(/\s+/g, ' ').trim();
    if (!title || /^(read more|view|details|watch now|trailer|more)$/i.test(title)) {
      const t = block.match(/<(?:h[1-6]|strong)[^>]*>([\s\S]*?)<\/(?:h[1-6]|strong)>/i);
      title = clean(t?.[1] || '');
    }
    if (title.length < 2) return;
    const img = block.match(/<img\b[^>]*>/i)?.[0] || '', ia = attrs(img);
    const poster = absoluteUrl(ia['data-src'] || ia['data-lazy-src'] || ia['data-original'] || ia.src || '', base);
    const text = clean(block), year = text.match(/\b(19\d{2}|20\d{2})\b/)?.[0] || null;
    const type = /tv|series|show|season/.test(path) ? 'tv' : defaultType;
    results.push({ title, url: anchor.url, poster, type, year }); seen.add(anchor.url);
  };
  for (const block of blocks) {
    const anchors = extractAnchors(block, base);
    const a = anchors.find((x) => (/\/(?:movies?|tv-shows?|series)\//i.test(new URL(x.url).pathname) || /<img\b/i.test(block)) && x.text.length > 1)
      || anchors.find((x) => /\/(?:movies?|tv-shows?|series)\//i.test(new URL(x.url).pathname));
    addCard(block, a);
  }
  // Search results can be rendered as linked posters without article/card wrappers.
  if (!results.length) {
    for (const a of extractAnchors(html, base)) {
      const idx = html.indexOf(a.raw), context = html.slice(Math.max(0, idx - 1800), Math.min(html.length, idx + 2200));
      if (!/\/(?:movies?|tv-shows?|series)\//i.test(new URL(a.url).pathname) && !/<img\b/i.test(context)) continue;
      addCard(context, a);
    }
  }
  return results;
}
function linksFrom(html, base) {
  const source = String(html || '').replace(/\\u0026/gi, '&').replace(/\\\//g, '/').replace(/&amp;/g, '&');
  const found = [];
  const qualityOf = (label, context = '') => {
    // Prefer the text belonging to this exact anchor. Neighbouring rows often
    // contain another quality and must never overwrite this link's quality.
    const own = String(label || '');
    const q = own.match(/\b(2160p|1080p|720p|480p|360p|4k|2k)\b/i)
      || String(context || '').match(/\b(2160p|1080p|720p|480p|360p|4k|2k)\b/i);
    const size = own.match(/\b\d+(?:\.\d+)?\s*(?:GB|MB)\b/i)
      || String(context || '').match(/\b\d+(?:\.\d+)?\s*(?:GB|MB)\b/i);
    return { quality: q ? q[1].toUpperCase() : null, size: size ? size[0].replace(/\s+/g, ' ') : null };
  };
  const contextFor = (rawAnchor, index) => {
    // Prefer the closest table row/list item/card containing the anchor.
    const before = source.slice(0, index);
    const candidates = ['tr', 'li', 'p', 'section', 'article', 'div'];
    let best = null;
    for (const tag of candidates) {
      const openRe = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
      let match, last = null;
      while ((match = openRe.exec(before))) last = match;
      if (!last) continue;
      const closeAt = source.toLowerCase().indexOf(`</${tag}>`, index + rawAnchor.length);
      if (closeAt < 0) continue;
      const block = source.slice(last.index, closeAt + tag.length + 3);
      if (!best || block.length < best.length) best = block;
    }
    return clean(best || rawAnchor);
  };
  const add = (raw, label = 'Open link', context = '') => {
    const url = absoluteUrl(String(raw || '').replace(/\\\//g, '/'), base); if (!url) return;
    const q = qualityOf(label, context), low = `${label} ${url}`.toLowerCase();
    const isCineSubzGate = /cinesubz\.net\/zt-links\//i.test(url);
    const server = isCineSubzGate ? 'CineSubz Download Page'
      : /google|drive/i.test(low) ? 'Google Drive'
      : /mega/i.test(low) ? 'MEGA'
      : /telegram/i.test(low) ? 'Telegram'
      : /mediafire/i.test(low) ? 'MediaFire'
      : /pixeldrain/i.test(low) ? 'Pixeldrain'
      : /direct/i.test(low) ? 'Direct' : 'External';
    found.push({
      label: clean(label) || (q.quality ? `Download ${q.quality}` : 'Download link'),
      url, quality: q.quality, size: q.size, server,
      linkType: isCineSubzGate ? 'download-page' : 'external-link',
      downloadPage: isCineSubzGate ? url : null,
      isDirect: !isCineSubzGate && isTrustedDirectMediaUrl(url),
      requiresBrowser: isCineSubzGate
    });
  };
  for (const a of extractAnchors(source, base)) {
    const blob = `${a.text} ${a.url} ${a.attrs.class || ''}`.toLowerCase();
    if (/download|server|mirror|drive|mega|mediafire|pixeldrain|2160p|1080p|720p|480p|4k|watch|episode|\.mkv|\.mp4|zt-links/.test(blob)) {
      const idx = source.indexOf(a.raw);
      add(a.url, a.text, contextFor(a.raw, idx));
    }
  }
  for (const m of source.matchAll(/<(?:a|button|iframe|form)\b[^>]*>/gi)) {
    const a = attrs(m[0]), label = a.title || a['aria-label'] || a.value || a.class || 'Download';
    for (const k of ['href','src','data-href','data-url','data-link','data-download','action']) if (a[k] && /download|server|drive|mega|mediafire|pixeldrain|watch|episode|zt-links/i.test(`${label} ${a[k]}`)) add(a[k], label);
    if (a.onclick) for (const u of a.onclick.match(/https?:\/\/[^\s"'<>]+/gi) || []) add(u, label);
  }
  for (const u of source.match(/https?:\/\/[^\s"'<>\\]+/gi) || []) {
    if (/drive\.google|drive\.usercontent|mega\.nz|mediafire|pixeldrain|download|\.mkv|\.mp4/i.test(u)) add(u, 'Download link');
  }
  // De-duplicate by URL but preserve the best quality metadata if a generic
  // script scan found the same URL after its labelled anchor.
  const unique = new Map();
  for (const item of found) {
    const old = unique.get(item.url);
    if (!old || (!old.quality && item.quality) || (!old.size && item.size)) unique.set(item.url, { ...old, ...item });
  }
  return [...unique.values()];
}
function isCineSubzDownloadPage(url) {
  try { return isCineSubzUrl(url) && /\/zt-links\//i.test(new URL(url).pathname); } catch { return false; }
}
function mediaUrlsFromText(value, base) {
  const text = String(value || '').replace(/\\u0026/gi, '&').replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/\\x3a/gi, ':').replace(/\\x2f/gi, '/');
  const found = [];
  const re = /https?:\\?\/\\?\/[^\s"'<>\\]+?\.(?:mp4|mkv|avi|mov|m4v|webm)(?:\?[^\s"'<>\\]*)?/gi;
  for (const match of text.matchAll(re)) {
    const url = absoluteUrl(match[0].replace(/\\\//g, '/'), base);
    if (url && isTrustedDirectMediaUrl(url)) found.push(url);
  }
  return [...new Set(found)];
}
async function downloadPageDetails(url) {
  if (!isCineSubzDownloadPage(url)) throw new HttpError(400, 'Provide a CineSubz /zt-links/ download page URL.');
  const { html, finalUrl } = await getHtml(url);
  let links = linksFrom(html, finalUrl);
  // Some public download pages expose the final MP4 URL in inline scripts or
  // same-site JavaScript files. Read those public assets without executing JS.
  const scriptBodies = [...String(html).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const scriptUrls = [];
  for (const m of String(html).matchAll(/<script\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (a.src) {
      const u = absoluteUrl(a.src, finalUrl);
      if (u && new URL(u).origin === new URL(finalUrl).origin) scriptUrls.push(u);
    }
  }
  const sources = scriptBodies.map((m) => m[2]);
  for (const scriptUrl of [...new Set(scriptUrls)].slice(0, 8)) {
    try {
      const response = await fetchT(scriptUrl, { headers: HEADERS, redirect: 'follow' }, 9000);
      if (response.ok) sources.push(await response.text());
      else try { await response.body?.cancel(); } catch {}
    } catch {}
  }
  const discovered = [...mediaUrlsFromText(html, finalUrl), ...sources.flatMap((x) => mediaUrlsFromText(x, finalUrl))];
  for (const mediaUrl of [...new Set(discovered)]) {
    if (!links.some((x) => x.url === mediaUrl)) links.push({
      label: 'Direct video file', url: mediaUrl, quality: null, size: null,
      server: new URL(mediaUrl).hostname, linkType: 'direct-file',
      downloadPage: finalUrl, isDirect: true, requiresBrowser: false
    });
  }
  return { url: finalUrl, title: getTitle(html), downloadLinks: links,
    directLinks: links.filter((x) => x.isDirect), requiresBrowser: !links.some((x) => x.isDirect) };
}
function pageGenres(html, base) {
  return [...new Map(extractAnchors(html, base).filter((a) => /\/genre\//i.test(new URL(a.url).pathname)).map((a) => [a.url, { name: a.text, url: a.url }])).values()];
}
async function searchBase(q, limit, type) {
  if (!q) throw new HttpError(400, 'Search query "q" is required.');
  if (q.length > 120) throw new HttpError(400, 'Search query is too long (max 120 characters).');
  const { html, finalUrl } = await getHtml(`${BASE_URL}/?s=${encodeURIComponent(q)}`);
  let results = parseCards(html, finalUrl, type || 'movie');
  if (type) results = results.filter((x) => x.type === type);
  results = results.slice(0, limit);
  return { success: true, site: 'CineSubz', query: q, type: type || 'all', count: results.length, results, source: finalUrl };
}
const getLimit = (p) => Math.max(1, Math.min(30, Number.parseInt(p.limit, 10) || 12));
async function movieSearch(p) { return searchBase(String(p.q || p.query || '').trim(), getLimit(p), 'movie'); }
async function tvSearch(p) { return searchBase(String(p.q || p.query || '').trim(), getLimit(p), 'tv'); }
async function detailsFor(url, requiredType) {
  const target = absoluteUrl(url);
  if (!target || !isCineSubzUrl(target) || !isMediaPage(target)) throw new HttpError(400, 'A valid CineSubz movie / TV / episode URL is required.');
  const { html, finalUrl } = await getHtml(target), meta = metaTags(html);
  const anchors = extractAnchors(html, finalUrl);
  const genres = pageGenres(html, finalUrl);
  const episodes = anchors.filter((a) => /episode|\bep\.?\s*\d+|s\d+e\d+|\/episode|episodio/i.test(`${a.text} ${a.url}`) && isCineSubzUrl(a.url)).map((a) => ({ title: a.text, url: a.url }));
  const links = linksFrom(html, finalUrl);
  const description = clean(metaValue(meta, 'og:description') || metaValue(meta, 'description') || tags(html, 'p').map((x) => clean(x[2])).filter(Boolean).slice(0, 3).join(' ')) || null;
  const title = getTitle(html);
  const result = {
    title, url: finalUrl, poster: imageFrom(html, finalUrl),
    synopsis: description,
    year: clean(metaValue(meta, 'article:published_time') || '') || null,
    genres, episodes, downloadLinks: links, links, linkCount: links.length, downloadLinkCount: links.length,
    type: /tv|series|show|season/.test(new URL(finalUrl).pathname.toLowerCase()) || episodes.length ? 'tv' : 'movie'
  };
  if (requiredType && result.type !== requiredType) throw new HttpError(400, `The supplied URL does not appear to be a ${requiredType} page.`);
  return result;
}
async function movieDetails(p) { return { success: true, site: 'CineSubz', result: await detailsFor(p.url, 'movie') }; }
async function tvInfo(p) { return { success: true, site: 'CineSubz', result: await detailsFor(p.url, 'tv') }; }
async function latest(p) {
  const kind = String(p.type || 'movie').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const url = absoluteUrl(p.url || (kind === 'tv' ? '/tv-shows/' : '/movies/'));
  if (!url || !isCineSubzUrl(url)) throw new HttpError(400, 'A valid CineSubz latest page URL is required.');
  const { html, finalUrl } = await getHtml(url);
  const results = parseCards(html, finalUrl, kind).slice(0, getLimit(p));
  return { success: true, site: 'CineSubz', type: kind, count: results.length, results, source: finalUrl };
}
async function genre(p) {
  const raw = String(p.url || p.genre || '').trim();
  const url = absoluteUrl(raw || '/genres/');
  if (!url || !isCineSubzUrl(url)) throw new HttpError(400, 'Provide a CineSubz genre URL or genre slug.');
  const target = raw && !/^https?:\/\//i.test(raw) && !raw.startsWith('/') ? absoluteUrl(`/genre/${encodeURIComponent(raw)}/`) : url;
  const { html, finalUrl } = await getHtml(target);
  const genres = pageGenres(html, finalUrl);
  const results = parseCards(html, finalUrl).slice(0, getLimit(p));
  return { success: true, site: 'CineSubz', genre: raw || null, genres, count: results.length, results, source: finalUrl };
}
async function episode(p) {
  const result = await detailsFor(p.url, null);
  return { success: true, site: 'CineSubz', result: { ...result, type: 'episode', downloadLinks: result.downloadLinks } };
}
async function driveServers(p) {
  const inputUrl = absoluteUrl(p.url || p.link || '');
  if (!inputUrl || !safePublicUrl(inputUrl)) throw new HttpError(400, 'Provide a valid public CineSubz or direct media URL.');
  if (isTrustedDirectMediaUrl(inputUrl)) {
    const direct = { label: 'Direct video file', url: inputUrl, quality: p.quality || null,
      size: null, server: new URL(inputUrl).hostname, linkType: 'direct-file',
      isDirect: true, requiresBrowser: false, status: 'direct' };
    return { success: true, site: 'CineSubz', page: inputUrl, count: 1,
      servers: [direct], driveServerCount: 1, driveServers: [direct],
      directCount: 1, directLinks: [direct], downloadPageCount: 0, downloadPages: [],
      directDriveLinksAvailable: true, requiresBrowser: false, note: null };
  }
  if (!isCineSubzUrl(inputUrl)) throw new HttpError(400, 'Provide a CineSubz movie, episode, or /zt-links/ URL.');
  let page, options, downloadPages = [];
  if (isCineSubzDownloadPage(inputUrl)) {
    page = await downloadPageDetails(inputUrl);
    options = page.downloadLinks;
    if (page.requiresBrowser) downloadPages.push({ label: page.title || 'CineSubz download page', url: page.url, quality: p.quality || null, size: null, requiresBrowser: true, status: 'download-page' });
  } else {
    const result = await detailsFor(inputUrl, null);
    page = result;
    options = [];
    for (const item of result.downloadLinks) {
      if (item.requiresBrowser && isCineSubzDownloadPage(item.url)) {
        downloadPages.push({ ...item, status: 'download-page', note: 'Quality-specific CineSubz intermediate page.' });
        try {
          const gate = await downloadPageDetails(item.url);
          const resolved = gate.downloadLinks.map((link) => ({ ...link,
            quality: link.quality || item.quality, size: link.size || item.size,
            sourcePage: item.url, status: link.isDirect ? 'direct' : 'download-page'
          }));
          options.push(...resolved);
          if (!resolved.length) options.push({ ...item, status: 'download-page', note: 'The page did not expose a public MP4 URL to the server.' });
        } catch { options.push({ ...item, status: 'download-page', note: 'Could not inspect this quality page from the server.' }); }
      } else options.push({ ...item, status: item.isDirect ? 'direct' : 'external' });
    }
  }
  const driveLinks = options.filter((x) => /drive\.google|drive\.usercontent|google drive/i.test(`${x.label} ${x.url}`) || isTrustedDirectMediaUrl(x.url));
  const directLinks = options.filter((x) => x.isDirect || isTrustedDirectMediaUrl(x.url));
  if (!downloadPages.length) downloadPages = options.filter((x) => x.requiresBrowser || isCineSubzDownloadPage(x.url));
  return {
    success: true, site: 'CineSubz', page: page.url,
    count: driveLinks.length, servers: driveLinks,
    driveServerCount: driveLinks.length, driveServers: driveLinks,
    directCount: directLinks.length, directLinks,
    downloadPageCount: downloadPages.length, downloadPages,
    directDriveLinksAvailable: driveLinks.some((x) => x.isDirect),
    requiresBrowser: page.requiresBrowser === true,
    note: page.requiresBrowser ? 'The download page did not expose a public MP4 URL to the server. Use the quality page in a normal browser, then submit its final .mp4 URL to Direct Download.' : null
  };
}

function safePublicUrl(raw) {
  let u; try { u = new URL(raw); } catch { return false; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1' || h === '::') return false;
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) { const a = v4.slice(1).map(Number); if (a.some((n) => n > 255) || a[0] === 0 || a[0] === 10 || a[0] === 127 || (a[0] === 169 && a[1] === 254) || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) || (a[0] === 192 && a[1] === 168) || a[0] >= 224) return false; }
  return true;
}
const MEDIA_EXT = /\.(?:mp4|mkv|avi|mov|m4v|webm|mp3|m4a|aac|wav|zip|rar|7z)(?:$|[?#])/i;
// google.com/serverN/...mp4 links on CineSubz are intermediate/fake-looking
// routes, not trustworthy file hosts. They must be fetched and resolved first.
function isTrustedDirectMediaUrl(value) {
  try {
    const u = new URL(value);
    const host = u.hostname.toLowerCase();
    return MEDIA_EXT.test(u.href) && host !== 'google.com' && !host.endsWith('.google.com') && !isCineSubzUrl(u.href);
  } catch { return false; }
}
const MEDIA_TYPE = /^(?:video\/|audio\/|application\/(?:octet-stream|x-rar|zip|x-7z-compressed))/i;
async function inspectPublicUrl(raw, depth = 0) {
  let current = absoluteUrl(raw); if (!current || !safePublicUrl(current) || depth > 5) return null;
  if (isTrustedDirectMediaUrl(current)) return { url: current, contentType: null, filename: null };
  let response;
  try { response = await fetchT(current, { headers: { ...HEADERS, Range: 'bytes=0-0' }, redirect: 'manual' }, 14000); } catch { return null; }
  if ([301,302,303,307,308].includes(response.status)) {
    const loc = response.headers.get('location'); try { await response.body?.cancel(); } catch {}
    if (!loc) return null; const next = absoluteUrl(loc, current); if (!next) return null;
    if (isTrustedDirectMediaUrl(next)) return { url: next, contentType: null, filename: null };
    if (new URL(next).hostname.toLowerCase() === 'google.com' || new URL(next).hostname.toLowerCase().endsWith('.google.com')) return null;
    return inspectPublicUrl(next, depth + 1);
  }
  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim();
  const disposition = response.headers.get('content-disposition') || '', finalUrl = response.url || current;
  if (isTrustedDirectMediaUrl(finalUrl) || ((!/^(?:google\.com|[^/]+\.google\.com)$/i.test(new URL(finalUrl).hostname)) && (MEDIA_TYPE.test(contentType) || /attachment/i.test(disposition)))) {
    try { await response.body?.cancel(); } catch {}
    return { url: finalUrl, contentType: contentType || null, filename: (disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i) || [])[1] || null };
  }
  let html = '';
  if (!contentType || /^(?:text\/html|application\/xhtml\+xml|text\/plain)$/i.test(contentType)) { try { html = await response.text(); } catch {} }
  else { try { await response.body?.cancel(); } catch {} return null; }
  if (!html || !/(?:<html|<a\b|<iframe\b|<form\b)/i.test(html)) return null;
  const candidates = linksFrom(html, finalUrl).filter((x) => x.url !== finalUrl).sort((a,b) => Number(MEDIA_EXT.test(b.url)) - Number(MEDIA_EXT.test(a.url)));
  for (const candidate of candidates.slice(0, 6)) { const found = await inspectPublicUrl(candidate.url, depth + 1); if (found) return { ...found, sourcePage: finalUrl, label: candidate.label }; }
  return null;
}
async function resolveDirect(p) {
  const raw = String(p.url || p.link || '').trim(), url = absoluteUrl(raw);
  if (!url || !safePublicUrl(url)) throw new HttpError(400, 'A valid public HTTP/HTTPS link is required.');
  // A supplied final MP4 URL is already the direct-download destination.
  if (isTrustedDirectMediaUrl(url)) return { success: true, site: 'CineSubz', result: {
    page: url, directDownload: url, downloadUrl: url, filename: null,
    contentType: null, isDirect: true, status: 'direct', quality: p.quality || null,
    server: new URL(url).hostname
  } };
  // Resolve one quality-specific CineSubz intermediate page when its public
  // HTML or same-origin scripts expose a final media URL.
  if (isCineSubzDownloadPage(url)) {
    const page = await downloadPageDetails(url);
    const direct = page.directLinks[0];
    if (!direct) throw new HttpError(404, 'The CineSubz page is a JavaScript download gate and did not expose a public MP4 URL to the server. Open it in a browser, then submit the final .mp4 URL to this endpoint.');
    return { success: true, site: 'CineSubz', result: {
      page: url, directDownload: direct.url, downloadUrl: direct.url,
      filename: null, contentType: null, isDirect: true, status: 'direct',
      quality: direct.quality || p.quality || null, server: direct.server || new URL(direct.url).hostname
    } };
  }
  // If a movie/episode page is supplied, resolve each labelled quality
  // independently instead of collapsing all releases into one result.
  if (isCineSubzUrl(url) && isMediaPage(url) && !/\/zt-links\//i.test(new URL(url).pathname)) {
    const details = await detailsFor(url, null);
    let options = details.downloadLinks || [];
    const wanted = String(p.quality || '').trim().toLowerCase();
    if (wanted) options = options.filter((x) => String(x.quality || '').toLowerCase() === wanted || String(x.label || '').toLowerCase().includes(wanted));
    if (!options.length) throw new HttpError(404, wanted ? `No download option found for quality ${p.quality}.` : 'No public download options were found on this page.');
    const results = [];
    for (const option of options) {
      let direct = null;
      if (option.requiresBrowser && isCineSubzDownloadPage(option.url)) {
        try {
          const gate = await downloadPageDetails(option.url);
          const match = gate.directLinks.find((x) => !wanted || String(x.quality || option.quality || '').toLowerCase() === wanted || String(x.label || '').toLowerCase().includes(wanted));
          if (match) direct = { url: match.url, filename: null, contentType: null, sourcePage: option.url };
        } catch {}
      } else direct = await inspectPublicUrl(option.url);
      results.push({
        ...option,
        directDownload: direct?.url || null,
        downloadUrl: direct?.url || null,
        filename: direct?.filename || null,
        contentType: direct?.contentType || null,
        isDirect: !!direct,
        status: direct ? 'direct' : (option.requiresBrowser ? 'requires-browser' : 'unresolved'),
        sourcePage: direct?.sourcePage || null,
        note: direct ? null : 'The public page did not expose a direct file URL. Open the quality-specific page in a browser; JavaScript, sign-in, CAPTCHA, or manual confirmation may be required.'
      });
    }
    const directResults = results.filter((x) => x.isDirect);
    return { success: true, site: 'CineSubz', page: url, count: results.length, directCount: directResults.length, results };
  }
  const direct = await inspectPublicUrl(url);
  if (!direct) throw new HttpError(404, 'No public direct file URL was found. The destination page may require JavaScript, sign-in, CAPTCHA, or manual confirmation. The API will not label an intermediate page as a direct file.');
  return { success: true, site: 'CineSubz', result: { page: url, directDownload: direct.url, downloadUrl: direct.url, filename: direct.filename, contentType: direct.contentType, isDirect: true } };
}
async function driveToDirect(p) {
  const raw = String(p.url || p.link || '').trim();
  if (!/drive\.google\.com|drive\.usercontent\.google\.com/i.test(raw) && !isTrustedDirectMediaUrl(raw)) throw new HttpError(400, 'Provide a public Google Drive file URL or a verified final direct media URL.');
  return resolveDirect(p);
}

export default [
  { path: '/api/cinesubz/search', category: 'Movie', name: 'CineSubz Search', cost: 1, isNew: true, desc: 'Search CineSubz movies', params: [param('q','Avatar','Movie title'),param('limit','12','Maximum results',false)], run: movieSearch },
  { path: '/api/cinesubz/movie-details', category: 'Movie', name: 'CineSubz Movie Details', cost: 1, isNew: true, desc: 'Movie metadata, genres and related download pages', params: [param('url','https://cinesubz.net/movies/avatar-fire-and-ash-2025-sinhala-subtitles/','Movie page URL')], run: movieDetails },
  { path: '/api/cinesubz/genre', category: 'Movie', name: 'CineSubz Genre', cost: 1, isNew: true, desc: 'Browse a CineSubz genre and its titles', params: [param('genre','action','Genre slug or full genre URL'),param('limit','12','Maximum results',false)], run: genre },
  { path: '/api/cinesubz/latest', category: 'Movie', name: 'CineSubz Latest', cost: 1, isNew: true, desc: 'Latest movie or TV listings', params: [param('type','movie','movie or tv',false),param('limit','12','Maximum results',false)], run: latest },
  { path: '/api/cinesubz/tvshow-search', category: 'Movie', name: 'CineSubz TV Show Search', cost: 1, isNew: true, desc: 'Search CineSubz TV shows', params: [param('q','Wednesday','TV show title'),param('limit','12','Maximum results',false)], run: tvSearch },
  { path: '/api/cinesubz/tvshow-info', category: 'Movie', name: 'CineSubz TV Show Info', cost: 1, isNew: true, desc: 'TV show information, seasons and episode page links', params: [param('url','https://cinesubz.net/tv-show-page/','TV show page URL')], run: tvInfo },
  { path: '/api/cinesubz/episode', category: 'Movie', name: 'CineSubz Episode', cost: 1, isNew: true, desc: 'Episode details and public download links', params: [param('url','https://cinesubz.net/episode-page/','Episode page URL')], run: episode },
  { path: '/api/cinesubz/dl-drive-server', category: 'Movie', name: 'CineSubz DL Drive Server', cost: 1, isNew: true, desc: 'Extract quality-specific server pages and publicly exposed direct media URLs', params: [param('url','https://cinesubz.net/zt-links/pd6mk78ecv/','CineSubz quality-specific download page or movie / episode page URL')], run: driveServers },
  { path: '/api/cinesubz/direct-download', category: 'Movie', name: 'CineSubz Direct Download', cost: 1, isNew: true, desc: 'Resolve a CineSubz quality page or return a supplied final MP4 URL as a direct download', params: [param('url','https://cinesubz.net/zt-links/pd6mk78ecv/','CineSubz quality download page or final MP4 URL'),param('quality','720p','Optional quality filter',false)], run: resolveDirect },
  { path: '/api/cinesubz/dl-drive-to-direct', category: 'Movie', name: 'CineSubz DL Drive To Direct', cost: 1, isNew: true, desc: 'Resolve a publicly shared Google Drive file to a direct download URL', params: [param('url','https://drive.google.com/file/d/FILE_ID/view','Public Google Drive file URL')], run: driveToDirect },
  // Backward-compatible aliases for the first integration.
  { path: '/api/cinesubz/details', category: 'Movie', name: 'CineSubz Details (Legacy)', cost: 1, hidden: true, desc: 'Legacy alias for movie details', params: [param('url','https://cinesubz.net/movies/avatar-fire-and-ash-2025-sinhala-subtitles/','Movie page URL')], run: movieDetails },
  { path: '/api/cinesubz/download', category: 'Movie', name: 'CineSubz Download (Legacy)', cost: 1, hidden: true, desc: 'Legacy alias for direct download', params: [param('url','https://cinesubz.net/zt-links/pd6mk78ecv/','CineSubz download page URL')], run: resolveDirect }
];
