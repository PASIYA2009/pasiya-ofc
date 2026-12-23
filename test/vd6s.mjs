// Real headless browser against a FAKE vd6s page (does NOT prove the live site works). Run: node test/vd6s.mjs (Linux)
import http from 'node:http';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import eps from '../scrapers/vd6s.js';

const PAGE = `<input type="text" id="u"><button onclick="go()">Download</button><div id="out"></div><script>
function go(){ setTimeout(()=>{ out.innerHTML = '<button onclick="mp3.hidden=false">MP3</button><table>'
 + ['1080p','720p','360p-480p'].map(q=>'<tr><td>'+q+'</td><td><button onclick="ready(\\''+q+'\\')">Download</button></td></tr>').join('')
 + '</table><div id="mp3" hidden><div>MP3 128kbps <button onclick="location.href=\\'/file.mp3\\'">Get</button></div></div>'; }, 900); }
function ready(q){ setTimeout(()=>{ const a=document.createElement('a'); a.href='/f/'+q+'.mp4'; a.download=''; a.textContent='Download now'; document.body.append(a); }, 800); }
</script>`;
const server = http.createServer((q, r) => {
  if (q.url === '/file.mp3') { r.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Disposition': 'attachment; filename="My Song.mp3"' }); return r.end('x'); }
  r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(PAGE);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;
const env = { VD6S_URL: base, launchBrowser: async () => puppeteer.launch({ args: await puppeteer.defaultArgs({ args: chromium.args, headless: 'shell' }), executablePath: await chromium.executablePath(), headless: 'shell' }) };
let fail = 0; const ok = (n, c, d) => { console.log((c ? 'PASS ' : 'FAIL ') + n, c ? '' : JSON.stringify(d?.message || d)); if (!c) fail++; };
const run = (path, p, e = env) => eps.find((x) => x.path === path).run({ url: 'https://youtu.be/dQw4w9WgXcQ', ...p }, e).catch((x) => x);

let r = await run('/api/ytmp4', {});
ok('video 720p link', r.download?.url === base + 'f/720p.mp4' && r.download.quality === '720p', r);
r = await run('/api/ytmp4', { quality: '360' });
ok('video 360p link', r.download?.url === base + 'f/360p-480p.mp4', r);
r = await run('/api/ytmp3', {});
ok('audio link + filename', r.download?.url === base + 'file.mp3' && r.download.filename === 'My Song.mp3', r);
r = await run('/api/ytmp4', {}, {});
ok('no browser -> 503', r.status === 503, r);
server.close();
process.exit(fail ? 1 : 0);
