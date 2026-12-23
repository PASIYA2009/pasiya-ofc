// Real request to ytsave (run on your own PC): node test/ytsave-live.mjs "https://youtu.be/dQw4w9WgXcQ"
import { token, search, resolve } from '../scrapers/ytsave.js';
const dt = await token(process.env);
console.log('dt token:', dt);
const r = await search(process.argv[2] || 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', dt);
console.log({ title: r.title, duration: r.duration, thumbnail: r.thumbnail });
console.table(r.formats);
console.log('Direct link for the first format:', await resolve(r.formats[0].mediaId, dt));
