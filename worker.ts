// ONE site: portfolio + API dashboard + QR / AI / Bot pages are static assets (public/), the API and the small site functions run here.
import api from './system/router.js';
import aiChat from './site/ai-chat.js';
import qrUpload from './site/qr-upload.js';
import snow from './site/snow.js';
import type { Env } from './system/types.js';

// pretty URLs that map to the API dashboard pages (public/apisite)
const PAGES: Record<string, string> = { '/api': '/apisite/', '/api/login': '/apisite/login', '/api/register': '/apisite/register' };

export default {
  async fetch(request: Request, env: Env, _ctx?: unknown): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/pastpapers' || path.startsWith('/pastpapers/')) return Response.redirect('https://pastpaper-pro.vercel.app' + path.slice('/pastpapers'.length) + url.search, 302);
    const assets = env.ASSETS;
    if (!assets) return new Response('ASSETS binding is missing (see wrangler.jsonc).', { status: 500 });
    if (PAGES[path] && request.method === 'GET') { const u = new URL(request.url); u.pathname = PAGES[path]; return assets.fetch(new Request(u, request)); }
    if (path === '/api/ai-chat') return aiChat(request, env);
    if (path === '/api/qr-upload') return qrUpload(request);
    if (path === '/api/snow') return snow(request, env, (r, e) => api.fetch(r, e));
    if (path.startsWith('/api/')) return api.fetch(request, env);
    return assets.fetch(request);
  }
};
