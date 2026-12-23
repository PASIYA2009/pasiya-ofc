// YouTube downloads through vd6s.me, driven by a headless browser (Vercel only: api/index.js provides env.launchBrowser).
// vd6s has no public API, so this clicks through its page. If the site changes its layout this can break:
// set VD6S_DEBUG=1 to get the visible button texts back in the error answer.
import { HttpError, param } from '../system/util.js';
import { ytId } from './download.js';

const SITE = 'https://vd6s.me/';
const HEIGHTS = [360, 480, 720, 1080];
const BUDGET_MS = 50_000; // the Vercel function is limited to 60s
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const num = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs inside the page. Finds the button for a label: the smallest box that shows the label and holds something clickable.
function clickFor(source) {
  const re = new RegExp(source, 'i');
  const CLICK = 'button, a, [role="button"], input[type="button"], input[type="submit"]';
  const seen = (el) => el.getClientRects().length > 0;
  const text = (el) => (el.innerText || el.value || '').trim();
  const boxes = [...document.querySelectorAll('body *')]
    .filter((el) => seen(el) && text(el).length <= 80 && re.test(text(el)))
    .sort((a, b) => text(a).length - text(b).length);
  for (let box of boxes) {
    for (let up = 0; box && up < 4 && text(box).length <= 80; up++, box = box.parentElement) {
      if (box.matches(CLICK)) { box.click(); return true; }
      const inner = [...box.querySelectorAll(CLICK)].filter(seen);
      if (inner.length === 1) { inner[0].click(); return true; }
    }
  }
  return false;
}

const links = () => [...document.querySelectorAll('a[href]')]
  .filter((a) => /^(https?|blob):/.test(a.href) && (a.hasAttribute('download') || /\.(mp4|mp3|m4a|webm)(\?|$)/i.test(a.href)))
  .map((a) => a.href);

const visibleTexts = () => [...document.querySelectorAll('button, a, [role="button"], label, option, td, li')]
  .filter((el) => el.getClientRects().length).map((el) => el.innerText.trim().replace(/\s+/g, ' ')).filter((t) => t && t.length < 50).slice(0, 80);

export async function grab({ link, type, quality }, env) {
  if (!env.launchBrowser) throw new HttpError(503, 'YouTube downloads need the headless browser, which only runs on the Vercel deployment.');
  const end = Date.now() + BUDGET_MS;
  const left = () => Math.max(1000, end - Date.now());
  const ext = type === 'audio' ? 'mp3' : 'mp4';
  const okName = type === 'audio' ? /\.(mp3|m4a)(\?|$)/i : /\.(mp4|webm)(\?|$)/i;
  const site = env.VD6S_URL || SITE;
  let browser, page;
  try {
    browser = await env.launchBrowser();
    page = await browser.newPage();
    await page.setUserAgent(UA);

    // The file link can show up as a browser download, as an "attachment" answer, or as a new link on the page.
    let found = null;
    const take = (url, filename) => { if (!found && (okName.test(filename || '') || okName.test(url))) found = { url, filename: filename || null }; };
    const cdp = await browser.target().createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny', eventsEnabled: true });
    cdp.on('Browser.downloadWillBegin', (e) => take(e.url, e.suggestedFilename));
    page.on('response', (r) => {
      const cd = r.headers()['content-disposition'] || '';
      if (/attachment/i.test(cd)) take(r.url(), cd.match(/filename="?([^";]+)/i)?.[1]);
    });

    await page.goto(site, { waitUntil: 'domcontentloaded', timeout: Math.min(20_000, left()) });
    const box = await page.waitForSelector('input[type="url"], input[type="search"], input[type="text"], input:not([type])', { visible: true, timeout: Math.min(10_000, left()) })
      .catch(() => null);
    if (!box) throw new HttpError(502, 'vd6s did not show its search box (it may be blocking this server).');
    await box.type(link);
    if (!(await page.evaluate(clickFor, '^\\s*(download|start|convert)\\s*$'))) await box.press('Enter');

    // Wait for the format list. Try the wanted quality first, then lower ones.
    const wanted = type === 'audio' ? [['128', '128\\s*k']]
      : [...HEIGHTS].reverse().filter((h) => h <= quality).map((h) => [h + 'p', `\\b${h}p\\b`]);
    let picked = null, before = [];
    const listEnd = Math.min(end, Date.now() + 25_000);
    let tabTried = false;
    while (!picked && !found && Date.now() < listEnd) {
      await sleep(700);
      before = await page.evaluate(links);
      for (const [label, re] of wanted) if (await page.evaluate(clickFor, re)) { picked = label; break; }
      if (!picked && type === 'audio') {
        // maybe the audio rows sit behind an "MP3" / "Audio" tab: open it first, then look again
        if (!tabTried) tabTried = await page.evaluate(clickFor, '^\\s*(mp3|audio)\\s*$');
        else if (await page.evaluate(clickFor, '\\bmp3\\b.*(download|kbps)|download.*\\bmp3\\b')) picked = 'mp3';
      }
    }
    if (!picked && !found) throw new HttpError(502, 'vd6s did not offer this format (video unavailable, or the site changed).');

    let second = false;
    const started = Date.now();
    while (!found && Date.now() < end) {
      await sleep(700);
      const fresh = (await page.evaluate(links).catch(() => [])).find((u) => !before.includes(u));
      if (fresh?.startsWith('blob:')) throw new HttpError(502, 'vd6s built the file inside the browser, so there is no link to share.');
      if (fresh && !found) found = { url: fresh, filename: null };
      // some layouts show one more "Download" button once the file is ready
      if (!found && !second && Date.now() - started > 2000) second = await page.evaluate(clickFor, '^\\s*download\\s+(now|file|mp3|mp4)\\s*$').catch(() => false);
    }
    if (!found) throw new HttpError(504, 'vd6s took too long to prepare the file. Try again.');
    return { ...found, quality: type === 'audio' ? 'mp3' : picked, ext };
  } catch (e) {
    if (env.VD6S_DEBUG && page) e.extra = { ...e.extra, seen: await page.evaluate(visibleTexts).catch(() => []) };
    if (e instanceof HttpError) throw e;
    console.error('vd6s', e);
    throw new HttpError(502, 'Could not get the file from vd6s.', e.extra);
  } finally {
    await browser?.close().catch(() => {});
  }
}

async function get(p, env, type, want) {
  const id = ytId(p.url); // only a clean YouTube id ever reaches the browser
  const quality = [...HEIGHTS].reverse().find((h) => h <= (want || 720)) || HEIGHTS[0];
  const f = await (globalThis.vd6sGrab || grab)({ link: 'https://www.youtube.com/watch?v=' + id, type, quality }, env); // globalThis.vd6sGrab: test hook
  const title = String(f.filename || '').replace(/\.\w{2,4}$/, '') || null;
  const safe = String(title || 'youtube_' + id).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80);
  return {
    platform: 'youtube',
    download: {
      title, filename: `${safe}.${f.ext}`, type, ext: f.ext, quality: f.quality,
      filesize: null, size: null, url: f.url, expiresInSec: null, hasAudio: true
    },
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, via: 'vd6s'
  };
}

// A link only exists after vd6s prepares it, so "all qualities" lists the choices instead of links.
const options = (p) => ({ platform: 'youtube', id: ytId(p.url), video: HEIGHTS.map((h) => ({ quality: h + 'p', ext: 'mp4' })), audio: [{ ext: 'mp3' }], how: 'Call /api/ytdl with type=video|audio and quality.', via: 'vd6s' });

export const ytmp3 = (p, env = {}) => get(p, env, 'audio', 0);
export const ytmp4 = (p, env = {}) => get(p, env, 'video', num(p.quality));
export const ytAny = (p, env = {}) => (p.type === 'audio' ? ytmp3(p, env) : ytmp4(p, env));
const ytdl = (p, env = {}) => (p.type ? ytAny(p, env) : options(p));

const URL_P = param('url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube link (watch / youtu.be / shorts)');
const Q = param('quality', '720', '360, 480, 720 or 1080', false);

export default [
  { path: '/api/yt/quality', category: 'Social', name: 'YouTube All Qualities', cost: 0, isNew: true, desc: 'Available download choices', params: [URL_P], run: options },
  { path: '/api/ytmp3', category: 'Social', name: 'YouTube MP3', cost: 2, isNew: true, noProbe: true, desc: 'MP3 download link for a public YouTube video', params: [URL_P], run: ytmp3 },
  { path: '/api/ytmp4', category: 'Social', name: 'YouTube MP4', cost: 2, isNew: true, noProbe: true, desc: 'MP4 download link for a public YouTube video', params: [URL_P, Q], run: ytmp4 },
  { path: '/api/ytdl', category: 'Social', name: 'YouTube Downloader', cost: 1, isNew: true, noProbe: true, desc: 'No type = list choices, type=audio|video = download link', params: [URL_P, param('type', 'video', 'audio or video (empty = list)', false), Q], run: ytdl }
];
