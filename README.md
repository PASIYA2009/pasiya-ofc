# PASIYA OFC (Vercel)

yourdomain.com             -> portfolio
yourdomain.com/api         -> PASIYA API dashboard + login/register (now INSIDE this project: public/apisite). Only the /api/* data endpoints are still proxied to the Cloudflare Worker (api/pasiya-proxy.js)
yourdomain.com/pastpapers  -> redirects to https://pastpaper-pro.vercel.app (direct, no proxy)
yourdomain.com/bot         -> WhatsApp Bot (pair web, site eka athule hadapu page eka: public/bot)
yourdomain.com/qr          -> QR Editor (site eka athule hadapu page eka: public/qr, uploads -> catbox.moe via api/qr-upload.js)

## Deploy
1. GitHub ekata push karanna (ho `npm i -g vercel && vercel --prod`)
2. Vercel > Add New Project > repo eka select karanna
   Framework Preset = Other, Build Command = (hari), Output Directory = public
3. Deploy. Custom domain: Project > Settings > Domains

## Aluth project ekak danna
1. api/pasiya-proxy.js eke APPS walata line ekak (prefix + origin)
2. public/index.html eke Projects section eke card ekak: href="/ee-nama"
3. Redeploy

## Google login (API site)
Google OAuth settings walata aluth domain eka authorized origin / redirect URI widiyata add karanna.

## PASIYA AI (/ai)
Chat & Code (projects + ZIP + bug fix)

Vercel > Settings > Environment Variables:
- GEMINI_API_KEY   (required)
- AI_MODEL         text/code model (default gemini-flash-lite-latest)
- AI_MAX_TOKENS    optional (default 24000)
- AI_PASSCODE      optional access code (key eka anunta use karanna nowena widiyata)
Env wenas kalama Redeploy karanna.

## One login, one theme (API site + OFC site)
- Both sites use the SAME Firebase project (pasiya-api). The portfolio (`/`) and the API (`/api`) run on the same origin (the proxy), so a login on one is a login on the other.
  The portfolio menu has Log in / Register -> `/api/login?next=/` (proxy alias) and comes back to the portfolio after login.
- Opened the API directly on its workers.dev address? That is another origin (separate browser storage). Set `OFC_ORIGIN=https://yourdomain.com` in the Cloudflare worker variables:
  the menu/footer links then carry the login to the OFC site with a 5-minute Firebase custom token (`POST /api/auth/handoff`, needs FIREBASE_SERVICE_ACCOUNT_JSON).
- Profile photo (`.profile-photo`) and the tab icon follow the colour: `--logo-hue` per accent in palette.css (tune the degrees if the photo looks off), favicon is rebuilt in shell.js `updateFavicon()`.
- Theme: `public/_pasiya/palette.css` (8 accents: red, blue, purple, green, amber, pink, cyan, lime; red is the first-visit default; the admin picks the DEFAULT one in Admin Panel > Default theme colour, stored in Firestore settings/theme, served by GET /api/theme; a visitor's own choice always wins). Chosen from the menu, saved as `pasiya_accent` in localStorage, shared by the portfolio, /api, /ai, /qr, /pastpapers, /bot.
- Shared menu/footer/login chip: `public/_pasiya/shell.js` + `shell.css` (same file is in the API repo as `public/shell.js`). Add social icons in the `SOCIAL` array at the top of shell.js.
- Firebase > Authentication > Settings > Authorized domains: add your Vercel domain (and the custom domain).

## Shared look on every site (shell v2)
`public/_pasiya/shell.js` + `shell.css` (same files are in the API repo: `public/shell.js`, `public/shell.css`) build, on EVERY site (OFC, API, QR, AI, Past Papers, Bot):
- animated background, top bar (P logo + site name + site tabs + Sri Lanka live time + music button + account), left menu (account, admin panel for admins, sites, music player, colour dots), footer (P logo + PASIYA OFC)
- the chosen colour (`pasiya_accent`), the song + position (`pasiya_mpos`) and the login are shared because everything runs on one domain
- Past Papers / Bot get it injected by `api/pasiya-proxy.js` (`inject()`); the API, QR, AI and portfolio pages load it themselves
- A change in `shell.js` / `shell.css` must be copied to BOTH repos (they are identical files)


## WhatsApp Bot / Pair web (/bot)
- Pair web eka dan site eka athule: `public/bot/index.html` (proxy ekak nathuwa).
- `public/bot/config.js` eke `PASIYA_API_BASES` walata bot servers deke public URL dekama danna (Hostless first, Altare second).
- Bot servers dekema `WEB_ORIGINS` walata me site eke origin eka (https://yourdomain.com) add karanna.

## Background music (/music)
mp3 files -> `public/music/`, then list them in `public/music/tracks.json` (see README.txt there). They play through a normal <audio> element, so they keep playing in the background. Empty list = YouTube playlist from /api/music (YouTube embeds are paused by phones in the background).

## Music admin (/music-admin)
Admin-only page: upload mp3 to GitHub (`public/music`), switch songs ON/OFF, reorder, delete. Needs a GitHub fine-grained token (Contents: Read and write) typed once on that page (kept only in that browser). The site updates after Vercel redeploys.

## v6 (UI fixes)
- Loading screen now only on the portfolio (proxy no longer injects it into /api). AI page has a Close button. Portfolio buttons are cards. See the API repo README (v6) for the shared shell changes.

## v6.1 (comments + admin)
- **Comments are now shared:** they were saved only in each visitor's own browser (localStorage), so nobody else could see them and the admin could not delete anything. Now they live on the API worker (`/api/comments`, Firestore). Visitors must sign in to comment (name comes from the account); everybody can read. The **admin sees a Delete button on every comment**.
- Files: `public/pasiya-comments.js` (new), comment box in `public/index.html`, styles at the end of `pasiyaofc-plus.css`; the old localStorage code was removed from `pasiyaofc.js`.
- **Deploy order:** 1) deploy the API worker (it has the new `/api/comments`), 2) redeploy this site. Needs `FIREBASE_SERVICE_ACCOUNT_JSON` + `ADMIN_EMAIL` on the worker.
- Settings popup now has an **Admin Panel** button for the admin (shared `shell.js` / `shell.css`, copied to both repos).

## 🎄 Christmas snow (admin switch)
- Snow + a red/green stripe at the top of every page: `public/_pasiya/xmas.js` (loaded by `shell.js`), switch API: `api/snow.js`.
- Only the admin can turn it ON/OFF: log in with the admin Gmail, open the left menu > ADMIN > **Christmas snow**. It changes for every visitor.
- Vercel > Settings > Environment Variables: `SNOW_DB_URL` (Firebase Realtime DB URL, same one the bot uses) and `SNOW_DB_SECRET` (database secret). Redeploy after adding them.
- Without those variables the snow stays ON and the switch shows a "set SNOW_DB_URL" message.
- To remove Christmas after the season: switch it OFF, or delete the `xmas.js` line at the end of `shell.js`.
