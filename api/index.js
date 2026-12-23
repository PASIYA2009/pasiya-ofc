// Vercel entry: the ONE function that answers every /api/* request (vercel.json rewrites /api/(.*) here and keeps the original URL).
// Same code as worker.js (Cloudflare), so the project deploys on Vercel OR Cloudflare.
import api from '../system/router.js';
import aiChat from '../site/ai-chat.js';
import qrUpload from '../site/qr-upload.js';
import snow from '../site/snow.js';
import hproxy from '../site/hproxy.js';

// Headless Chromium for scrapers/vd6s.js. Kept here (Vercel entry only) so the Cloudflare build never bundles it.
async function launchBrowser() {
  const { default: chromium } = await import('@sparticuz/chromium');
  const { default: puppeteer } = await import('puppeteer-core');
  return puppeteer.launch({
    args: await puppeteer.defaultArgs({ args: chromium.args, headless: 'shell' }),
    executablePath: await chromium.executablePath(),
    headless: 'shell'
  });
}

export default {
  async fetch(request) {
    const env = process.env;
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    // Vercel serves /api/index.js for the bare /api path before rewrites run: hand back the dashboard page
    if (path === '/api' && request.method === 'GET') {
      const r = await fetch(new URL('/apisite/index.html', request.url));
      // the body is already decoded: drop encoding / length headers, otherwise some mobile browsers fail to decode it and show a blank (black) page
      const h = new Headers(r.headers); h.delete('content-encoding'); h.delete('content-length'); h.delete('transfer-encoding');
      h.set('content-type', 'text/html; charset=utf-8');
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (path.startsWith('/hproxy/')) return hproxy(request, '/bot/config.js');   // http:// bot servers (see site/hproxy.js)
    if (path === '/api/ai-chat') return aiChat(request, env);
    if (path === '/api/qr-upload') return qrUpload(request, env);
    if (path === '/api/snow') return snow(request, env, (r, e) => api.fetch(r, e));
    return api.fetch(request, { ...env, launchBrowser });
  }
};
