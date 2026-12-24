// HD video finder: one endpoint, every supported site. Returns the BEST quality direct link plus every other quality,
// sorted from highest to lowest, so apps never have to settle for the blurry copy.
// (Direct links come from the platforms' own public data; Vercel never streams the file.)
import { HttpError, fetchT, cached, param } from '../system/util.js';
import { UA, safeUrl } from './_web.js';
import { guard, tiktok, social } from './download.js';
import { ytmp3, ytmp4 } from './y4dl.js';
import { twitter } from './more_dl.js';

const TIP = 'WhatsApp recompresses every video sent as "Video" or posted as a Status, which is why it turns blurry. '
  + 'To keep the full quality, send the downloaded file as a DOCUMENT (paper-clip > Document) or share the link instead.';

const pack = (platform, title, list, extra = {}) => {
  const qualities = [...list].filter((x) => x?.url).sort((a, b) => (b.height || 0) - (a.height || 0) || (b.bitrate || 0) - (a.bitrate || 0));
  if (!qualities.length) throw new HttpError(404, 'No downloadable video found (private, removed, or the site refused this server).');
  return { platform, title: title || null, best: qualities[0], qualities, whatsappTip: TIP, ...extra };
};
const host = (raw) => { try { return new URL(String(raw || '').trim()).hostname.replace(/^(www|m|mobile|web)\./, ''); } catch { throw new HttpError(400, 'url must be a full link (https://...).'); } };
const on = (h, ...d) => d.some((x) => h === x || h.endsWith('.' + x));

async function yt(p, env = {}) {
  const { download: d } = await ytmp4({ ...p, quality: p.quality || '1080' }, env);
  let bestAudio = null;
  try { bestAudio = (await ytmp3(p, env)).download; } catch { /* video link remains useful if audio conversion is unavailable */ }
  return pack('youtube', d.title, [{ quality: d.quality, height: parseInt(d.quality, 10) || 0, ext: 'mp4', hasAudio: d.hasAudio ?? true, url: d.url }], { via: 'y4dl', bestAudio: bestAudio ? { quality: bestAudio.quality, ext: bestAudio.ext, url: bestAudio.url } : null });
}

async function tt(p) {
  const o = await tiktok({ ...p, type: 'video' });
  return pack('tiktok', o.download.title, [{ quality: 'HD (original upload)', height: 1080, mime: 'video/mp4', hasAudio: true, url: o.download.url }]);
}

async function tw(p) {
  const t = await twitter(p);
  if (!t.videos.length) throw new HttpError(404, 'This post has no public video.');
  return pack('twitter', t.text, t.videos.map((v) => ({ quality: v.height ? v.height + 'p' : 'video', height: v.height || 0, width: v.width || null, mime: 'video/mp4', hasAudio: true, url: v.url })));
}

// Facebook / Instagram: look for the page's own HD file first, fall back to the normal public preview file.
const grab = (html, key) => { const m = html.match(new RegExp('"' + key + '":"([^"]+)"')); if (!m) return null; try { return JSON.parse('"' + m[1] + '"'); } catch { return null; } };
async function fb(p, platform, label, hosts) {
  const url = safeUrl(p.url, hosts), list = [];
  const found = await cached('hd:' + platform + ':' + url, 600, async () => {
    try {
      const r = await fetchT(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow' }, 15000);
      const html = r.ok ? await r.text() : '';
      return { hd: grab(html, 'browser_native_hd_url') || grab(html, 'playable_url_quality_hd') || grab(html, 'hd_src'), sd: grab(html, 'browser_native_sd_url') || grab(html, 'playable_url') || grab(html, 'sd_src') };
    } catch { return {}; }
  });
  if (found.hd) list.push({ quality: 'HD', height: 720, mime: 'video/mp4', hasAudio: true, url: found.hd });
  if (found.sd) list.push({ quality: 'SD', height: 360, mime: 'video/mp4', hasAudio: true, url: found.sd });
  let title = null;
  try { const o = await social(platform, label, hosts)({ ...p, type: 'video' }); title = o.download.title; if (!list.some((x) => x.url === o.download.url)) list.push({ quality: 'Public preview file', height: 1, mime: 'video/mp4', hasAudio: true, url: o.download.url }); }
  catch (e) { if (!list.length) throw e; }
  return pack(platform, title, list);
}

async function hdVideo(p, env = {}) {
  const h = host(p.url);
  if (on(h, 'youtube.com', 'youtu.be')) return yt(p, env); // YouTube: no rightsConfirmed needed
  guard(p);
  if (on(h, 'tiktok.com')) return tt(p);
  if (on(h, 'twitter.com', 'x.com')) return tw(p);
  if (on(h, 'facebook.com', 'fb.watch')) return fb(p, 'facebook', 'Facebook', ['facebook.com', 'fb.watch']);
  if (on(h, 'instagram.com')) return fb(p, 'instagram', 'Instagram', ['instagram.com']);
  throw new HttpError(400, 'Supported links: YouTube, TikTok, Facebook, Instagram and X (Twitter).');
}

export default [
  { path: '/api/video/hd', category: 'Social', name: 'HD Video Downloader', cost: 2, isNew: true, desc: 'Best-quality video link for YouTube, TikTok, Facebook, Instagram and X, with every quality listed (no WhatsApp-style blur)',
    params: [param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube / TikTok / Facebook / Instagram / X link'), param('rightsConfirmed', 'true', 'Needed for TikTok / Facebook / Instagram / X (not for YouTube)', false)], run: hdVideo }
];
