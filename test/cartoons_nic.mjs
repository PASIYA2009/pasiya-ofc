// Offline tests: cartoons.lk parsing on WordPress-style mock HTML + NIC decoding. Run: node test/cartoons_nic.mjs
import { parseSearch, parseDetails, findLinks, driveDirect } from '../scrapers/cartoons.js';
import { parseNic } from '../scrapers/nic.js';
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };

const searchHtml = `<div id="main"><article class="post type-post"><a href="/ben-10/"><img data-src="/wp-content/b.jpg"></a><h2 class="entry-title"><a href="https://cartoons.lk/ben-10/">Ben 10 Sinhala</a></h2><p class="excerpt">Alien hero</p></article>
<article class="post"><h2><a href="https://cartoons.lk/ben-10-omniverse/">Ben 10 Omniverse</a></h2></article></div>`;
const s = parseSearch(searchHtml);
ok('search: 2 results, title+url+poster', s.length === 2 && s[0].title === 'Ben 10 Sinhala' && s[0].url === 'https://cartoons.lk/ben-10/' && s[0].poster?.endsWith('/wp-content/b.jpg'));
ok('search: heading fallback', parseSearch('<h3><a href="/tom-jerry/">Tom &amp; Jerry</a></h3>').at(0)?.title === 'Tom & Jerry');

const detHtml = `<html><head><meta property="og:title" content="Ben 10"><meta property="og:image" content="https://cartoons.lk/p.jpg"><meta property="og:description" content="Kid with a watch"></head><body><div class="entry-content"><p><strong>Language:</strong> Sinhala</p>
<a href="/ben-10-episode-1/">Ben 10 Episode 1</a><a href="/ben-10-episode-2/">Episode 2</a>
<a class="btn-download" href="/go/abc">Download HD</a><a href="https://drive.google.com/file/d/1/view">Drive</a><a href="https://x.com/share">share</a><a href="https://cdn.x.lk/a.mp4">mp4</a></div></body></html>`;
const d = parseDetails(detHtml, 'https://cartoons.lk/ben-10/');
ok('details: title/poster/desc', d.title === 'Ben 10' && d.poster === 'https://cartoons.lk/p.jpg' && d.description === 'Kid with a watch');
ok('details: 2 episodes', d.episodes.length === 2);
ok('details: info language', d.info.language === 'Sinhala');
const L = findLinks(detHtml, 'https://cartoons.lk/ben-10/');
const L2 = findLinks(detHtml + '<a href="https://t.me/chan/12">Telegram</a><a href="https://mega.nz/file/x">MEGA</a>', 'https://cartoons.lk/ben-10/');
ok('telegram + MEGA dropped by default', !L2.some((x) => /t\.me|mega/.test(x.url)));
ok('all=1 keeps MEGA but never Telegram', findLinks('<a href="https://mega.nz/file/x">m</a><a href="https://t.me/c/1">t</a>', 'https://cartoons.lk/', true).map((x) => x.host).join() === 'MEGA');
ok('drive link gets direct download url', L.find((x) => x.host === 'Google Drive').directUrl === 'https://drive.usercontent.google.com/download?id=1&export=download&confirm=t' || driveDirect('https://drive.google.com/file/d/1abcdefghijklmnopqrst/view')?.includes('id=1abcdefghijklmnopqrst'));
ok('links: direct mp4 first, drive + button kept, social dropped', L[0].direct && L.some((x) => x.host === 'Google Drive') && L.some((x) => x.url.endsWith('/go/abc')) && !L.some((x) => x.url.includes('x.com')));

const now = new Date(Date.UTC(2026, 11, 22));
const a = parseNic('853400937V', now);
ok('old NIC male 1985-12-05 (NIC day 340 -> real day 339)', a.gender === 'Male' && a.birthday === '1985-12-05' && a.dayOfWeek === 'Thursday' && a.voter === true);
ok('age 41y 0m 17d', a.age.years === 41 && a.age.months === 0 && a.age.days === 17);
ok('next birthday 2027-12-05 Sunday, 348 days', a.nextBirthday.date === '2027-12-05' && a.nextBirthday.dayOfWeek === 'Sunday' && a.nextBirthday.daysLeft === 348 && a.nextBirthday.turningAge === 42);
const f = parseNic('199583400123', now);
ok('new NIC female (834-500=334 -> Nov 29 1995)', f.gender === 'Female' && f.birthday === '1995-11-29');
ok('leap year: 2000 day 60 = Feb 29', parseNic('200006000001', now).birthday === '2000-02-29' && parseNic('200006000001', now).nextBirthday.date === '2028-02-29');
ok('birthday today', parseNic('200335700001', new Date(Date.UTC(2026, 11, 22))).isBirthdayToday === true);
for (const bad of ['123', '853400937Z', '198590000001', '203000100001', '200106000001']) ok('rejects ' + bad, (() => { try { parseNic(bad, now); return false; } catch (e) { return e.status === 400; } })());
process.exit(fail ? 1 : 0);
