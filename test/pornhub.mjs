import { ENDPOINTS, CATALOG } from '../system/registry.js';
import assert from 'node:assert/strict';
const paths=['/api/pornhub/search','/api/pornhub/details','/api/pornhub/download'];
for(const path of paths){
 const endpoint=ENDPOINTS.get(path);
 assert.ok(endpoint,`missing ${path}`);
 assert.equal(endpoint.category,'18+');
 await assert.rejects(()=>endpoint.run({q:'test',url:'https://www.pornhub.com/view_video.php?viewkey=test',confirm18:false},{}),e=>e.status===403);
}
const visible=CATALOG.filter(x=>x.category==='18+');
assert.equal(visible.length,3);
assert.deepEqual(new Set(visible.map(x=>x.path)),new Set(paths));
console.log('PASS Pornhub 18+ endpoints registered');
console.log('PASS all Pornhub endpoints require 18+ confirmation');
