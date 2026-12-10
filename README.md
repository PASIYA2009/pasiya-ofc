# PASIYA OFC (Vercel) - portfolio + API, ONE website

Meka dan **ekama Vercel project ekak**. Cloudflare worker eka (pasiya-api-server) ethulatama ewa. Proxy ekak nehe.

```
yourdomain.com             -> portfolio                 public/index.html
yourdomain.com/api         -> PASIYA API site (home)    public/_api/index.html
yourdomain.com/api/login   -> login      public/_api/login.html
yourdomain.com/api/register-> register   public/_api/register.html
yourdomain.com/api/*       -> API endpoints (catalog, ai/*, scraper/*, me, keys, comments ...)
                              api/pasiya-api.js  ->  system/router.js  ->  scrapers/*
yourdomain.com/api/ai-chat, /api/qr-upload  -> the old OFC functions (unchanged)
yourdomain.com/ai /qr /bot /music-admin     -> static pages
yourdomain.com/pastpapers  -> redirect to https://pastpaper-pro.vercel.app
```

## Deploy (one time)
1. Me folder eka GitHub repo ekakata push karanna (pasiya-ofc repo eka replace karanna puluwan).
2. Vercel > Settings > Environment Variables: `.env.example` eke thiyena ewa danna.
   Minimum: `FIREBASE_WEB_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `ADMIN_EMAIL`, `GEMINI_API_KEY` (+ oya dena AI / Apify keys).
   `FIREBASE_PROJECT_ID` default = pasiya-api.
3. Framework = Other, Output Directory = public (vercel.json eke thiyenawa). Node 22.
4. Redeploy. Firebase > Authentication > Authorized domains ekata Vercel domain eka add karanna.
5. Hari giya passe Cloudflare worker eka off karanna (`OFC_ORIGIN` ona na).

Notes
- API function eka `maxDuration: 60` (vercel.json). Vercel plan eka anuwa limit wenas wenna puluwan.
- API eke rate-limit / cache / health data thiyenne function instance memory eke (kalin worker eke wage).
- `npm test` -> API tests (test/run.mjs, test/comments.mjs). Gateway smoke test: `node test/gateway.mjs`.
- YouTube download (ekama Vercel project eke): direct link -> yt-dlp (binary eka /tmp ekata auto download wenawa) -> ytdl-core. Stream link: api/yt-file.js. Env: YT_LINK_SECRET, YT_PREFER_STREAM, YTDLP_PROXY, YTDLP_COOKIES (.env.example balanna).
- API docs: docs/API-README.md (old worker wording thiyenna puluwan - Cloudflare kiyala thiyena tika dan Vercel walata apply wenawa).
- Shared shell (menu/footer/theme): public/_pasiya/shell.js + shell.css. API pages dan eka thamai use karanne (kalin copy deka thibbe).

---
(Old OFC README below)

# PASIYA OFC (Vercel)

yourdomain.com             -> portfolio
yourdomain.com/api         -> PASIYA API   (own theme + shared login)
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
