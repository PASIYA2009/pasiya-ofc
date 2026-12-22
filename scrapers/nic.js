// Sri Lankan NIC -> birthday, weekday, age, gender, next birthday. Pure calculation, no network.
// Old NIC: 9 digits + V/X (YY DDD SSS C). New NIC: 12 digits (YYYY DDD SSSS C).
// DDD = day of the year counted as if February always has 29 days; women have 500 added.
import { HttpError, param } from '../system/util.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ML = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // leap-style table used by NIC numbers
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const iso = (y, m, d) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dow = (y, m, d) => DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];

export function parseNic(raw, now = new Date(Date.now() + 5.5 * 3600_000)) { // "today" in Sri Lanka time
  const nic = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  let year, rest, format, voter = null;
  if (/^\d{9}[VX]$/.test(nic)) { year = 1900 + Number(nic.slice(0, 2)); rest = nic.slice(2, 5); format = 'old'; voter = nic[9] === 'V'; }
  else if (/^\d{12}$/.test(nic)) { year = Number(nic.slice(0, 4)); rest = nic.slice(4, 7); format = 'new'; }
  else throw new HttpError(400, 'Invalid NIC. Use 9 digits + V/X (853400937V) or 12 digits (198534000937).');
  let doy = Number(rest); const female = doy > 500; if (female) doy -= 500;
  if (doy < 1 || doy > 366) throw new HttpError(400, 'Invalid NIC: the birth-day part is out of range.');
  if (!leap(year) && doy === 60) throw new HttpError(400, 'Invalid NIC: day 60 is 29 February, but ' + year + ' is not a leap year.');
  if (!leap(year) && doy > 60) doy -= 1; // real calendar day-of-year in a normal year
  let month = 0, day = doy; // doy is now a real day-of-year for that year
  const lens = ML.map((n, i) => (i === 1 && !leap(year) ? 28 : n));
  while (day > lens[month]) { day -= lens[month]; month++; }
  month += 1;
  const y = now.getUTCFullYear(), m = now.getUTCMonth() + 1, d = now.getUTCDate();
  if (Date.UTC(year, month - 1, day) > Date.UTC(y, m - 1, d)) throw new HttpError(400, 'Invalid NIC: the birth date is in the future.');
  // age
  let ay = y - year, am = m - month, ad = d - day;
  if (ad < 0) { ad += new Date(Date.UTC(y, m - 1, 0)).getUTCDate(); am--; }
  if (am < 0) { am += 12; ay--; }
  const totalDays = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(year, month - 1, day)) / 864e5);
  // next birthday (a 29 Feb birthday waits for the next real 29 Feb)
  let ny = (month > m || (month === m && day > d)) ? y : y + (month === m && day === d ? 0 : 1);
  if (month === 2 && day === 29) while (!leap(ny)) ny++;
  const daysLeft = Math.round((Date.UTC(ny, month - 1, day) - Date.UTC(y, m - 1, d)) / 864e5);
  return {
    nic, format, valid: true, gender: female ? 'Female' : 'Male',
    birthday: iso(year, month, day), birthYear: year, birthMonth: month, birthDay: day, dayOfWeek: dow(year, month, day),
    age: { years: ay, months: am, days: ad, totalDays },
    isBirthdayToday: month === m && day === d,
    nextBirthday: { date: iso(ny, month, day), dayOfWeek: dow(ny, month, day), daysLeft, turningAge: ny - year },
    ...(voter === null ? {} : { voter }), today: iso(y, m, d)
  };
}

export default [
  { path: '/api/tools/nic', category: 'Utility', name: 'NIC Decoder', cost: 0, isNew: true, desc: 'Sri Lankan NIC number (old or new) to birthday, weekday, age, gender and next birthday', params: [param('nic', '853400937V', 'NIC number: 9 digits + V/X, or 12 digits')], run: (p) => parseNic(p.nic || p.id) }
];
