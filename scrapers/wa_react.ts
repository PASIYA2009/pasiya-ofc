// WhatsApp Channel post reactions: forwards to the MALIYA-MD booster backend (maliya-md.vercel.app/react).
// Body the backend expects: { url: "https://whatsapp.com/channel/<id>/<post>", count: 1-6000, emojis: ["👍", ...] (max 5) }
import { HttpError, fetchT, param } from '../system/util.js';
import { UA, safeUrl } from './_web.js';

import type { Env, Params } from '../system/types.js';
const UPSTREAM = 'https://railway-backend-production-0b48.up.railway.app/api/react/single';
const MAX_COUNT = 6000, MAX_EMOJIS = 5;

function postLink(raw: any) {
  const u = new URL(safeUrl(raw, ['whatsapp.com']));
  const m = u.pathname.replace(/\/+$/, '').match(/^\/channel\/([A-Za-z0-9_-]{10,60})\/(\d{1,12})$/);
  if (!m) throw new HttpError(400, 'url must be a channel POST link: https://whatsapp.com/channel/<id>/<post>');
  return { url: `https://whatsapp.com/channel/${m[1]}/${m[2]}`, channelId: m[1], postId: m[2] };
}

// Accepts emoji=👍  |  emoji=👍,❤️,🔥  |  emojis=["👍","❤️"]
function emojiList(p: Params) {
  const raw = p.emojis ?? p.emoji;
  const text = (Array.isArray(raw) ? raw.join('') : String(raw ?? '')).replace(/[\s,;|]+/g, '');
  const parts = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  const list = [...new Set(parts.filter((g) => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(g)))];
  if (!list.length) throw new HttpError(400, 'emoji is required (example: 👍 or 👍,❤️,🔥).');
  if (list.length > MAX_EMOJIS) throw new HttpError(400, `Maximum ${MAX_EMOJIS} different emojis.`);
  return list;
}

async function react(p: Params, env: Env) {
  const link = postLink(p.url);
  const emojis = emojiList(p);
  const count = Number(p.count);
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) throw new HttpError(400, `count must be a whole number from 1 to ${MAX_COUNT}.`);

  const r = await fetchT(String(env.WA_REACT_URL || UPSTREAM), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA, Origin: 'https://maliya-md.vercel.app', Referer: 'https://maliya-md.vercel.app/react' },
    body: JSON.stringify({ url: link.url, count, emojis })
  }, 55000);
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = null; }
  const msg = d && (d.error || d.message || d.msg);
  if (!r.ok || d?.success === false || d?.ok === false || (d && d.error && d.success !== true)) {
    throw new HttpError(r.status >= 400 && r.status < 500 ? r.status : 502, String(msg || text.slice(0, 160) || `React service answered HTTP ${r.status}.`));
  }
  return { channelId: link.channelId, postId: link.postId, count, emojis, message: msg || 'Reaction request submitted.', upstream: d ?? text.slice(0, 300) };
}

export default [
  { path: '/api/scraper/wa/react', category: 'Utility', name: 'WhatsApp Channel React', cost: 10, noProbe: true, isNew: true, desc: 'Send reactions (1-6000) with up to 5 emojis to a WhatsApp Channel post', params: [
    param('url', 'https://whatsapp.com/channel/0029Vb7ASEwIt5rzuM2kW63Y/1268', 'Channel POST link (whatsapp.com/channel/<id>/<post>)'),
    param('emoji', '👍,❤️,🔥', 'Emoji or comma separated emojis (max 5)'),
    param('count', '100', 'Number of reactions, 1-6000')
  ], run: react }
];
