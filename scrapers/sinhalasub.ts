// SinhalaSub endpoints added to PASIYA API without changing the existing API system.
// Ported from the supplied sinhalasub-v5 working project to the existing Cloudflare-compatible helpers.
import { HttpError, fetchT, stripHtml, param, errMsg } from '../system/util.js';

import type { Params } from '../system/types.js';
const BASE_URL = 'https://sinhalasub.lk';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
};

function absoluteUrl(value: any, base = BASE_URL) {
  try {
    const u = new URL(value, base);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}
function isSinhalaSubUrl(value: any) {
  const u = absoluteUrl(value);
  if (!u) return false;
  const host = new URL(u).hostname.toLowerCase();
  return host === 'sinhalasub.lk' || host.endsWith('.sinhalasub.lk');
}
function isLandingPage(value: any) {
  const u = absoluteUrl(value);
  if (!u || !isSinhalaSubUrl(u)) return false;
  return /^\/links\/[^/]+\/?$/i.test(new URL(u).pathname);
}
function attrs(tag: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of String(tag || '').matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return out;
}
function decodeText(s: string) {
  return stripHtml(String(s || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, ''));
}
function findTitle(html: string) {
  const meta = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => attrs(m[0]));
  const og = meta.find(a => a.property?.toLowerCase() === 'og:title');
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return decodeText(og?.content || h1?.[1] || title?.[1] || '') || null;
}
function detectQuality(s: string) {
  const t = String(s || '');
  const m = t.match(/\b(2160|1440|1080|720|576|540|480|360|240)\s*p\b/i) || t.match(/\b(4K|2K)\b/i);
  if (!m) return null;
  return /^\d+$/.test(m[1]) ? `${m[1]}p` : m[1].toUpperCase();
}
function detectSize(s: string) {
  const m = String(s || '').match(/\b(\d+(?:\.\d+)?)\s*(GB|MB)\b/i);
  return m ? `${m[1]} ${m[2].toUpperCase()}` : null;
}
async function getHtml(url: string) {
  let response;
  try {
    response = await fetchT(url, { headers: HEADERS, redirect: 'follow' }, 15000);
  } catch (e) {
    throw new HttpError(502, errMsg(e) || 'Could not connect to SinhalaSub.');
  }
  if (!response.ok) throw new HttpError(502, `Upstream server returned HTTP ${response.status}.`);
  return { html: await response.text(), finalUrl: response.url || url, status: response.status };
}
function extractPublicMediaUrl(html: string, pageUrl: any) {
  const source = String(html || '')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&');
  const candidates = source.match(/https?:[^"'\s<>\\]+?\.(?:mp4|mkv|avi|mov|m4v)(?:\?[^"'\s<>\\]*)?/gi) || [];
  for (const candidate of candidates) {
    const url = absoluteUrl(candidate.replace(/[),;]+$/g, ''), pageUrl);
    if (url && /\.(mp4|mkv|avi|mov|m4v)$/i.test(new URL(url).pathname)) return url;
  }
  const patterns = source.match(/https?:\/\/[^"'\s<>]+\/(?:storage|dl|download|files|stream)\/[^"'\s<>]+/gi) || [];
  for (const match of patterns) {
    const url = absoluteUrl(match.replace(/[),;]+$/g, ''), pageUrl);
    if (url) return url;
  }
  const cdn = source.match(/https?:\/\/[^"'\s<>]+\.net\/[^"'\s<>]+/i);
  if (cdn) {
    const url = absoluteUrl(cdn[0], pageUrl);
    if (url && !new URL(url).hostname.endsWith('sinhalasub.lk')) return url;
  }
  return null;
}

// 1. Search API — same query parameter and result fields as the supplied project.
async function searchMovies(p: Params) {
  const query = String(p.q || '').trim();
  if (!query) throw new HttpError(400, 'Search query "q" is required.');
  if (query.length > 120) throw new HttpError(400, 'Search query is too long.');
  const { html } = await getHtml(`${BASE_URL}/?s=${encodeURIComponent(query)}`);
  const results = [];
  const seen = new Set();
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const a = attrs(m[1]);
    const href = absoluteUrl(a.href);
    const title = (a.title || decodeText(m[2])).replace(/\s+/g, ' ').trim();
    if (!href || !isSinhalaSubUrl(href) || !new URL(href).pathname.includes('/movies/') || title.length <= 3 || seen.has(href)) continue;
    const imgTag = m[2].match(/<img\b[^>]*>/i)?.[0] || '';
    const img = attrs(imgTag);
    const poster = absoluteUrl(img['data-src'] || img.src || img['data-lazy-src'] || '');
    seen.add(href);
    results.push({ title, url: href, poster });
  }
  return { creator: '@pasidueshan', success: true, query, results };
}

// 2. Details API — same URL input and fields as the supplied project.
async function getMovieDetails(p: Params) {
  const url = absoluteUrl(p.url);
  if (!url || !isSinhalaSubUrl(url) || !new URL(url).pathname.includes('/movies/')) {
    throw new HttpError(400, 'A valid SinhalaSub movie page URL is required.');
  }
  const { html, finalUrl } = await getHtml(url);
  const meta = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => attrs(m[0]));
  const og = meta.find(a => a.property?.toLowerCase() === 'og:image');
  const desc = meta.find(a => a.property?.toLowerCase() === 'og:description');
  const posterFallback = html.match(/<img\b[^>]*(?:class=["'][^"']*(?:poster|thumbnail)[^"']*["'])[^>]*>/i);
  const posterAttr = attrs(posterFallback?.[0] || '');
  const downloadLinks = [];
  const seen = new Set();
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const a = attrs(m[1]);
    const href = absoluteUrl(a.href, finalUrl);
    if (!href || !isLandingPage(href) || seen.has(href)) continue;
    seen.add(href);
    const text = decodeText(m[2]) || 'Download Link';
    // Quality/size: link text first, then the enclosing table row / list item, then the text just before the link.
    const before = html.slice(0, m.index);
    const rowStart = Math.max(before.lastIndexOf('<tr'), before.lastIndexOf('<li'));
    const rowCtx = rowStart >= 0 && m.index - rowStart < 1500 ? decodeText(html.slice(rowStart, m.index + m[0].length)) : '';
    const nearCtx = decodeText(before.slice(-300));
    const quality = detectQuality(`${text} ${a.title || ''} ${a['data-quality'] || ''} ${href}`) || detectQuality(rowCtx) || detectQuality(nearCtx);
    const size = detectSize(text) || detectSize(rowCtx) || detectSize(nearCtx);
    downloadLinks.push({ text, quality, size, url: href });
  }
  const downloadLinksByQuality: Record<string, any[]> = {};
  for (const l of downloadLinks) (downloadLinksByQuality[l.quality || 'Other'] ||= []).push(l);
  return {
    creator: '@pasidueshan',
    success: true,
    query: url,
    result: {
      page: finalUrl,
      title: findTitle(html),
      poster: absoluteUrl(og?.content || posterAttr.src || posterAttr['data-src'] || ''),
      synopsis: decodeText(desc?.content || '') || null,
      downloadLinks,
      downloadLinksByQuality
    }
  };
}

// 3. Download-link resolver — same /links/ URL input and extraction logic as supplied.
// It returns the discovered public link; it does not proxy or store the file on PASIYA servers.
async function resolvePublicDownload(p: Params) {
  const url = absoluteUrl(p.url);
  if (!url || !isLandingPage(url)) throw new HttpError(400, 'A valid SinhalaSub /links/ page URL is required.');
  const { html, finalUrl } = await getHtml(url);
  const postIdMatch = html.match(/(?:post_id|postId)["'\s:=]+([0-9]{3,})/i);
  const inputs = [...html.matchAll(/<input\b[^>]*>/gi)].map(m => attrs(m[0]));
  const postId = inputs.find(a => ['post_id', 'postId'].includes(a.name))?.value
    || html.match(/data-post-id=["']([^"']+)["']/i)?.[1]
    || postIdMatch?.[1]
    || null;
  const downloadUrl = extractPublicMediaUrl(html, finalUrl);
  let fileName = null;
  if (downloadUrl) {
    try { fileName = decodeURIComponent(new URL(downloadUrl).pathname.split('/').pop() ?? ''); }
    catch { fileName = new URL(downloadUrl).pathname.split('/').pop(); }
  }
  return {
    creator: '@pasidueshan',
    success: true,
    query: url,
    result: { page: finalUrl, title: findTitle(html), postId, waitTime: 6, fileName, downloadUrl, found: Boolean(downloadUrl) }
  };
}

export default [
  { path: '/api/sinhalasub/search', category: 'Movie', name: 'SinhalaSub Search', cost: 1, isNew: true, desc: 'Search SinhalaSub movie titles and posters', params: [param('q', 'Avatar', 'Movie search query')], run: searchMovies },
  { path: '/api/sinhalasub/details', category: 'Movie', name: 'SinhalaSub Details', cost: 1, isNew: true, desc: 'Get SinhalaSub movie details and download link pages', params: [param('url', 'https://sinhalasub.lk/movies/example/', 'SinhalaSub movie page URL')], run: getMovieDetails },
  { path: '/api/sinhalasub/download', category: 'Movie', name: 'SinhalaSub Download', cost: 1, isNew: true, desc: 'Resolve the public download link from a SinhalaSub link page', params: [param('url', 'https://sinhalasub.lk/links/example/', 'SinhalaSub link-page URL')], run: resolvePublicDownload }
];
