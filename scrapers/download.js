// Download links for public videos (TikTok / Facebook / Instagram). YouTube downloads are handled by y4dl.js.
import { HttpError, fetchT, cached, param } from '../system/util.js';
import { UA, safeUrl, ogDetails, page } from './_web.js';
import { normalizeYouTubeUrl } from './youtube.js';

const truthy = (v) => v === true || v === 'true' || v === '1' || v === 1;
export const guard = (p) => { if (!truthy(p.rightsConfirmed)) throw new HttpError(400, 'Set rightsConfirmed=true only if you own the media or have permission to download it.'); return p.type === 'audio' ? 'audio' : 'video'; };
const safeName = (s) => String(s || 'media').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'media';
export const out = (platform, title, type, ext, url) => ({ platform, download: { title: title || null, filename: `${safeName(title)}.${ext}`, type, ext, filesize: null, url, expiresInSec: null } });

// ---- TikTok: public tikwm.com lookup (free, no key) ----
export async function tiktok(p) {
  const type = guard(p), url = safeUrl(p.url, ['tiktok.com']);
  const d = await cached('dl:tt:' + url, 600, async () => {
    const r = await fetchT('https://www.tikwm.com/api/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA }, body: new URLSearchParams({ url, hd: '1' }) }, 20000);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.code !== 0 || !j.data) throw new HttpError(404, 'Video not found, private, or the lookup service refused it.');
    return j.data;
  });
  const file = type === 'audio' ? d.music : d.hdplay || d.play;
  if (!file) throw new HttpError(404, 'No downloadable file found for this video.');
  return out('tiktok', d.title, type, type === 'audio' ? 'mp3' : 'mp4', file.startsWith('http') ? file : 'https://www.tikwm.com' + file);
}

// ---- Facebook / Instagram: the public video file named in the page's own preview tags ----
export const social = (platform, label, hosts) => async (p) => {
  const type = guard(p), url = safeUrl(p.url, hosts);
  const info = await cached('dl:' + platform + ':' + url, 600, () => ogDetails(url, label));
  if (!info.video) throw new HttpError(404, 'No public video file found (private post, photo post, or login required).');
  if (type === 'audio') throw new HttpError(400, 'Audio-only is not available for this platform. Use type=video.');
  return out(platform, info.title, 'video', 'mp4', info.video);
};

// ---- YouTube link -> video id ----
export function ytId(raw) {
  const clean = normalizeYouTubeUrl(raw);
  const u = new URL(safeUrl(clean, ['youtube.com', 'youtu.be']));
  const id = u.hostname.endsWith('youtu.be')
    ? u.pathname.slice(1).split('/')[0]
    : u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1];
  if (!/^[\w-]{11}$/.test(id || '')) throw new HttpError(400, 'Could not find a video id in this YouTube link.');
  return id;
}

const DL = (ex) => [param('url', ex, 'Public video link'), param('rightsConfirmed', 'true', 'Must be true: you own the media or have permission to download it'), param('type', 'video', 'video or audio', false)];
const QUALITY = param('quality', '720', 'Optional: 144, 240, 360, 480, 720 or 1080 (empty = best). 480p+ may be video-only', false);
const dl = (site, name, ex, what, run) => ({ path: `/api/scraper/${site}/download`, remote: `${site}/download`, category: 'Social', name: `${name} download`, cost: 2, desc: `Download link for ${what}`, params: DL(ex), run });

export default [
  { ...dl('youtube', 'YouTube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'a public video (video or audio, or a chosen quality)', (p, env) => import('./y4dl.js').then((m) => m.ytAny(p, env))), params: [param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link'), param('type', 'video', 'video or audio', false), QUALITY] },
  dl('tiktok', 'TikTok', 'https://www.tiktok.com/@scout2015/video/6718335390845095173', 'a public TikTok video (video or audio)', tiktok),
  dl('facebook', 'Facebook', 'https://www.facebook.com/watch/?v=10153231379946729', 'a public Facebook video', social('facebook', 'Facebook', ['facebook.com', 'fb.watch'])),
  dl('instagram', 'Instagram', 'https://www.instagram.com/p/fA9uwTtkSN/', 'a public Instagram reel / video', social('instagram', 'Instagram', ['instagram.com']))
];
