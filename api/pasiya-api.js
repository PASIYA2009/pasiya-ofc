// PASIYA API gateway (Vercel Node function).
// vercel.json rewrites every /api/* request that is not a file in /api (ai-chat, qr-upload) to:
//   /api/pasiya-api?__p=/api/<path>
// We rebuild a clean Request with the ORIGINAL path, so system/router.js sees exactly what it saw on the old worker.
import router from '../system/router.js';

export default {
  async fetch(request) {
    const u = new URL(request.url);
    const p = u.searchParams.get('__p') || u.pathname;
    u.searchParams.delete('__p');
    u.pathname = p.startsWith('/') ? p : '/' + p;
    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const clean = new Request(u.toString(), {
      method: request.method,
      headers: request.headers,
      body: hasBody ? await request.arrayBuffer() : undefined
    });
    return router.fetch(clean, process.env);
  }
};
