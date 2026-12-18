// HTTP bot-server proxy (Vercel function).
// Browsers block http:// API calls from an https:// site ("mixed content"). So for any http:// bot server listed in
// config.js (PASIYA_API_BASES) the page calls  https://<this-site>/hproxy/<base64url(origin)>/<path>  instead, and this
// function forwards it server-side. Only origins that appear in YOUR OWN config.js are allowed (no open proxy).
const cache: { at: number; set: Set<string> | null } = { at: 0, set: null };

async function allowedOrigins(request: Request, cfgPath: string): Promise<Set<string>> {
  if (cache.set && Date.now() - cache.at < 60000) return cache.set;
  const set = new Set<string>();
  try {
    const r = await fetch(new URL(cfgPath, request.url), { cache: 'no-store' });
    const text = await r.text();
    for (const m of text.match(/https?:\/\/[^\s'"`,\])]+/g) || []) { try { set.add(new URL(m).origin); } catch {} }
  } catch {}
  if (set.size) { cache.set = set; cache.at = Date.now(); }
  return set;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default async function hproxy(request: Request, cfgPath: any) {
  const url = new URL(request.url);
  const m = url.pathname.match(/^\/hproxy\/([A-Za-z0-9_-]+)(\/.*)?$/);
  if (!m) return json(404, { error: 'Not found' });
  let target;
  try { target = new URL(Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).origin; }
  catch { return json(400, { error: 'Bad proxy target' }); }
  if (!/^http:/.test(target)) return json(400, { error: 'Only http:// bot servers are proxied' });
  if (!(await allowedOrigins(request, cfgPath)).has(target)) return json(403, { error: 'This server is not listed in config.js (PASIYA_API_BASES).' });

  const headers = new Headers();
  for (const h of ['content-type', 'authorization', 'accept', 'x-forwarded-for']) { const v = request.headers.get(h); if (v) headers.set(h, v); }
  const init: RequestInit = { method: request.method, headers, redirect: 'manual', signal: AbortSignal.timeout(28000) };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.arrayBuffer();
  let r;
  try { r = await fetch(target + (m[2] || '/') + url.search, init); }
  catch { return json(502, { error: 'Bot server unreachable (' + target + ')' }); }
  const out = new Headers({ 'cache-control': 'no-store' });
  const ct = r.headers.get('content-type'); if (ct) out.set('content-type', ct);
  return new Response(r.body, { status: r.status, headers: out });
}
