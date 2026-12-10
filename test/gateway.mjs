// Smoke test for api/pasiya-api.js: the Vercel rewrite passes the real path in ?__p=
import gw from '../api/pasiya-api.js';
const call = async (path, q = '') => { const r = await gw.fetch(new Request('https://x.test/api/pasiya-api?__p=' + path + q)); return { s: r.status, b: await r.json() }; };
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) { bad++; console.log(x); } };
let r = await call('/api/health'); ok('health via __p', r.s === 200 && r.b.ok === true, r);
r = await call('/api/catalog'); ok('catalog via __p', r.s === 200 && r.b.apis.length > 50, r.s);
r = await call('/api/nope/x'); ok('unknown -> 404 json', r.s === 404 && r.b.success === false, r);
r = await call('/api/ai/gemini', '&prompt=hi'); ok('keyless call refused (401), query has no __p', r.s === 401, r);
process.exit(bad ? 1 : 0);
