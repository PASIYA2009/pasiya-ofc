// Public Pornhub page metadata only. Does not bypass login, CAPTCHA, DRM or access controls.
import { HttpError, fetchT, stripHtml, decodeEntities, clamp, param } from '../system/util.js';
const BASE='https://www.pornhub.com', HOST='www.pornhub.com';
const HEADERS={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36','Accept-Language':'en-US,en;q=0.9'};
const urlOf=(v,b=BASE)=>{try{const u=new URL(decodeEntities(String(v||'')),b);return ['http:','https:'].includes(u.protocol)?u.href:null}catch{return null}};
const valid=u=>{try{return new URL(u).hostname.toLowerCase()===HOST}catch{return false}};
const age=p=>{if(!(p.confirm18===true||String(p.confirm18).toLowerCase()==='true'))throw new HttpError(403,'18+ confirmation required. Pass confirm18=true only if you are 18 or older.');};
const attrs=s=>{const o={};for(const m of String(s||'').matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))o[m[1].toLowerCase()]=decodeEntities(m[2]??m[3]??m[4]??'');return o};
async function page(u){if(!valid(u))throw new HttpError(400,'Provide a valid Pornhub URL.');let r;try{r=await fetchT(u,{headers:HEADERS,redirect:'follow'},18000)}catch(e){throw new HttpError(502,e.message||'Could not connect to Pornhub.')}if(!r.ok)throw new HttpError(r.status===404?404:502,`Pornhub returned HTTP ${r.status}.`);if(!valid(r.url||u))throw new HttpError(502,'Pornhub redirected to an unsupported host.');const html=await r.text();if(/captcha|verify you are human|cf-browser-verification/i.test(html.slice(0,16000)))throw new HttpError(503,'Pornhub returned a verification page; this API does not bypass it.');return {html,url:r.url||u}}
function meta(html){const o={};for(const m of html.matchAll(/<meta\b[^>]*>/gi)){const a=attrs(m[0]),k=(a.property||a.name||'').toLowerCase();if(k&&a.content)o[k]=a.content}return o}
function streams(html){const out=[],seen=new Set();for(const m of html.replace(/\\\//g,'/').replace(/\\u0026/g,'&').matchAll(/https?:\/\/[^\s"'<>\\]+?\.mp4(?:\?[^\s"'<>\\]*)?/gi)){const u=urlOf(m[0]);if(!u||seen.has(u))continue;seen.add(u);const q=u.match(/(?:^|[^0-9])(2160p|1440p|1080p|720p|480p|360p|240p|4k)(?:[^0-9]|$)/i);out.push({quality:q?q[1].toUpperCase():null,url:u,type:'video/mp4'})}return out}
async function search(p){age(p);const q=String(p.q||p.query||'').trim();if(!q||q.length>100)throw new HttpError(400,'q is required (max 100 characters).');const {html}=await page(`${BASE}/video/search?search=${encodeURIComponent(q)}`),results=[],seen=new Set(),limit=clamp(p.limit,1,20,10);for(const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)){const a=attrs(m[1]),u=urlOf(a.href);if(!u||!valid(u)||!/\/view_video\.php\?viewkey=/i.test(u)||seen.has(u))continue;const im=m[0].match(/<img\b[^>]*>/i)?.[0]||'',ia=attrs(im),title=stripHtml(a.title||ia.alt||m[2]);if(!title)continue;results.push({title,url:u,thumbnail:urlOf(ia['data-src']||ia.src),duration:null});seen.add(u);if(results.length>=limit)break}return {success:true,site:'Pornhub',query:q,count:results.length,results}}
async function details(p){age(p);const u=urlOf(p.url||p.link);if(!u||!valid(u)||!u.includes('/view_video.php?viewkey='))throw new HttpError(400,'A valid Pornhub video URL is required.');const {html,url}=await page(u),m=meta(html),s=streams(html),title=m['og:title']||stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'');return {success:true,site:'Pornhub',result:{title:title||null,duration:m['video:duration']||null,thumbnail:urlOf(m['og:image']||m['twitter:image']),page:url,qualities:[...new Set(s.map(x=>x.quality).filter(Boolean))],downloads:s,directAvailable:s.length>0}}}
async function download(p){
  age(p);
  const raw=String(p.url||p.link||'').trim();
  let u;
  try { u=new URL(raw); } catch { throw new HttpError(400,'Provide a valid public phncdn.com MP4 URL.'); }
  const host=u.hostname.toLowerCase();
  if(u.protocol!=='https:' || !(host==='phncdn.com'||host.endsWith('.phncdn.com')) || !/\.mp4$/i.test(u.pathname))
    throw new HttpError(400,'Only publicly accessible HTTPS MP4 URLs hosted on phncdn.com are supported.');
  const match=u.pathname.match(/mp4[_-]?(2160|1440|1080|720|480|360|240)(?:p)?\.mp4$/i);
  const quality=match ? `${match[1]}P` : null;
  const requested=String(p.quality||'').trim().toUpperCase();
  if(requested && quality && requested!==quality)
    throw new HttpError(404,`The supplied URL is ${quality}; it does not match requested ${requested}.`);
  return {
    success:true, site:'Pornhub', count:1,
    results:[{quality,url:u.href,type:'video/mp4',directDownload:u.href,downloadUrl:u.href,isDirect:true}]
  };
}
const ageParam=[param('confirm18','true','Required: caller confirms they are 18 or older')];
export default [
{path:'/api/pornhub/search',category:'18+',name:'Pornhub Search',cost:1,isNew:true,desc:'Search public Pornhub video listings (18+ confirmation required)',params:[...ageParam,param('q','example search','Search query'),param('limit','10','Maximum results',false)],run:search},
{path:'/api/pornhub/details',category:'18+',name:'Pornhub Details',cost:1,isNew:true,desc:'Get public video metadata and exposed qualities',params:[...ageParam,param('url','https://www.pornhub.com/view_video.php?viewkey=...','Pornhub video URL')],run:details},
{path:'/api/pornhub/download',category:'18+',name:'Pornhub Direct Download',cost:1,isNew:true,desc:'Validate and return a publicly accessible Pornhub CDN MP4 URL; optional quality check',params:[...ageParam,param('url','https://evtubescms.phncdn.com/path/video/mp4_480.mp4','Public direct phncdn.com MP4 URL'),param('quality','480P','Optional quality check',false)],run:download}
];
