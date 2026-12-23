// Real request to ytsave (run on your own PC): node test/ytsave-live.mjs "https://youtu.be/dQw4w9WgXcQ"
import { search, parse } from '../scrapers/ytsave.js';
const body = await search(process.argv[2] || 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
const r = parse(body);
console.log({ title: r.title, duration: r.duration, thumbnail: r.thumbnail });
console.table(r.formats);
if (!r.formats.length) console.log('No links found. Raw reply (first 3000 characters):\n' + body.slice(0, 3000));
