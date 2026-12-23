# PASIYA SITE (ONE Cloudflare Worker = portfolio + API + tools)

Everything is ONE site now (one repo, one deploy, one domain, one login, one theme):

```
/            portfolio              public/index.html
/api         API dashboard          public/apisite/index.html  (+ /api/login, /api/register)
/ai /qr /bot /music-admin           public/<name>/index.html
/_pasiya/*   shared menu, footer, theme, animated background, AI shortcut (shell.js / shell.css / palette.css)
/api/*       API endpoints          system/router.js (scrapers/, system/)
/api/ai-chat /api/qr-upload /api/snow   site/*.js  (were Vercel functions, now part of the same Worker)
/pastpapers  redirects to https://pastpaper-pro.vercel.app
worker.js    entry point (routing)
```

Deploy: `npm install && npm run deploy` (Cloudflare). The Worker keeps the name `pasiya-api`, so your existing dashboard variables / secrets stay.
Extra variables for the site functions (Cloudflare > Variables and Secrets): `GEMINI_API_KEY` (AI), optional `AI_MODEL`, `AI_MAX_TOKENS`, `AI_PASSCODE`, `SNOW_DB_URL`, `SNOW_DB_SECRET`.
Vercel is not needed any more. Point your domain to this Worker (Workers > Settings > Domains) and delete the old Vercel project.
A change in `public/_pasiya/shell.js|css` now applies to every page: there is only one copy.

---
(older API notes below)

# PASIYA API (Cloudflare Workers + Static Assets)

```
worker.js                      ← Cloudflare Worker entry point
wrangler.jsonc                 ← Worker + public/ static assets configuration
public/index.html              ← dashboard (served at "/")
system/                        ← the PLATFORM (no scraping here)
  util.js  db.js  gateway.js  account.js  status.js  registry.js
scrapers/                      ← one file per site / service
  youtube  facebook  tiktok  instagram  mediafire  gdrive  catbox
  news  weather  tv  ai  download      (+ _web.js = shared helpers)
```

## Add a new scraper
1. Create `scrapers/mysite.js` and `export default [{ path, category, name, cost, desc, params, run }]`
2. Add one `import` + put it in the `ALL` list in `system/registry.js`. Docs, "Test" forms, coin charging and rate limits are automatic.

## Deploy on Cloudflare Workers
1. Put this folder at the root of a GitHub repository.
2. Install Node.js 22+ and run `npm install`.
3. Configure required non-secret variables in `wrangler.jsonc` under `vars`: `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `ADMIN_EMAIL`, and optionally `PLATFORM_START`.
4. Add credentials as Worker secrets (never commit them): `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON`. Add `GEMINI_API_KEY`, `GROQ_API_KEY`, and `APIFY_TOKEN` the same way if used.
5. Run `npm run deploy`. The dashboard is served from `public/`; `/api/*` is handled by the Worker.
6. Firebase Console → Authentication → Settings → Authorized domains → add your `*.workers.dev` domain.
7. Check `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/api/health`.

`wrangler.jsonc` enables `nodejs_compat` for the few Node-compatible APIs used by scrapers. Cloudflare does not expose per-isolate CPU/RAM metrics, so those status fields are unavailable.

Tests: `node test/run.mjs` (offline, mocked sites, no install needed).

## Cloudflare runtime notes
- The API runs as a Cloudflare Worker and serves the dashboard with Workers Static Assets.
- Cloudflare Workers AI binding → REST (`CF_ACCOUNT_ID` + `CF_API_TOKEN`, free). Without it, set any of Gemini / OpenRouter / Groq / DeepSeek keys.
- Cache and rate-limit are per server instance memory (Cloudflare Cache API doesn't exist on Cloudflare Workers). Fine for this size; use Upstash/Cloudflare Workers KV later if you need global limits.
- **No keys needed now:** AI falls back to the free public Pollinations service; video downloads (YouTube / TikTok / Facebook / Instagram) return direct links from the platforms' public data. Real keys, when set, are tried first.
- Downloads are best effort (sites change; YouTube may refuse Cloudflare Workers's datacenter IPs). For maximum reliability host the separate yt-dlp service (`pasiya-scraper-api`) and set `SCRAPER_URL` + `SCRAPER_SHARED_SECRET`: it then answers the download endpoints instead.
- `maxDuration` is 30s in `vercel.json` (Hobby allows up to 60).

## v4.5
- **YouTube downloads no longer need `rightsConfirmed`:** `/api/scraper/youtube/download`, `/api/yt/mp4-dl`, `/api/yt/mp3-dl`, `/api/yt/quality` and YouTube links on `/api/video/hd` work with just `url` (+ optional `type` / `quality`). Other sites keep the flag.
- **Watch-page source:** when the app-client player API gives no links, the public watch page (`ytInitialPlayerResponse`) is read before the mirrors. Ciphered links are skipped; 403 / 429 / login / age-check are reported, never bypassed.

## v4.4
- **`quality` parameter on the existing YouTube downloads:** `/api/yt/mp4-dl` and `/api/scraper/youtube/download` now accept `quality=144|240|360|480|720|1080` (empty = best, as before). The answer also lists every `qualities` row and the `audio` file.
- **`/api/yt/quality` (list everything at once):** one call returns direct links for 144p, 240p, 360p, 480p, 720p and 1080p plus the best audio. Rows have `hasAudio`; YouTube serves most 480p+ files video-only (`needsAudioMerge: true`), merge them with `audio` using ffmpeg.
- **New downloaders (keyless):** `/api/streamable/dl`, `/api/vimeo/dl`, `/api/reddit/dl` (all need `rightsConfirmed=true`).
- **Dashboard:** new `public/fx.css` + `public/fx.js` (light scroll-reveal for panels, small hover lift; transform/opacity only so it never lags, reduced-motion safe).

## v4.3
- **Redeploy no longer wipes your variables:** `wrangler.jsonc` now has `"keep_vars": true` and no placeholder values (a name listed in `vars` overrides the dashboard). Add keys in the dashboard as **Secret** type and they always survive.
- **YouTube MP4 / MP3 / HD:** when YouTube blocks the Cloudflare IP, the API now tries public Piped / Invidious mirrors, then your `COBALT_API_URL`, then an Apify downloader actor (needs `APIFY_TOKEN`, override with `YT_APIFY_ACTOR`) before giving up.
- **Apify:** with `APIFY_TOKEN` set, Instagram (profile / posts / reels / hashtag), TikTok profile / comments, Facebook posts and X use Apify FIRST (free sources are the backup). Apify wait time raised from 22 s to 55 s.
- Test: `node test/fallback.mjs`.

## v4.2
- **Social APIs work with no key:** YouTube search + comments, Reddit search, TikTok profile, Instagram profile / posts / reels, X profile tweets and Facebook page now use free public data first (Apify is only a backup when `APIFY_TOKEN` is set). TikTok search / hashtag / comments now use the free tikwm.com public API, and X search, Instagram hashtag and Facebook posts use Bing / DuckDuckGo (`site:` search, public indexed posts only). Instagram Comments was removed (no free source exists). YouTube and Reddit also fall back to public Piped / Invidious / PullPush mirrors when blocked. Instagram / X / TikTok sometimes refuse datacenter IPs; the admin *Run health check* shows which ones work on your Cloudflare Workers.
- **Music:** the 5 built-in songs are removed. The default is now one song (`https://youtu.be/-LDyd-Cba0A`). **Admin Panel > Background music**: paste any YouTube link + *Add song*, or *Remove* a song. Saved in Firestore `settings/music`; public list at `GET /api/music`; visitors pick up changes within ~30 s.

- **Removed (feeds were dead):** Tech (SL) TecRoom, Roar, TechKatha, Android Wedakarayo and News: Live @ SL.
- **Social fallbacks:** when Reddit / X / Instagram / TikTok refuse the Cloudflare Workers server (403 / 429), every Social API now falls back to a Bing / DuckDuckGo `site:` search (title + link + snippet of public posts) instead of failing.
- **Real test links:** the example links in the API docs / health check are now real public ones (TikTok `@scout2015`, Instagram `/p/fA9uwTtkSN/`, Facebook video, Pinterest pin, X `jack/status/20`) instead of fake ids. APIs that need your own file link or mailbox id (MediaFire, Google Drive, Pixeldrain, Tempmail mailbox / message) show *Not tested* in the health check.
- Reddit and X Profile also try public relay services (allorigins / r.jina.ai) when the server is blocked.
- **Status:** two new cards, **RAM** (memory used out of the function's limit) and **CPU** (% used + cores + load) of the server instance answering the request. They refresh with the other status cards.

## v4.1
- **Tempmail:** Guerrilla Mail is now tried first (mail.tm / mail.gw as backup). Same 3 endpoints, same `id` flow; an expired Guerrilla session is rebuilt automatically.
- **Switched-off APIs vanish for users:** the catalog is no longer cached, the server flag cache is 8 s, and the dashboard re-reads the API list every 30 s (and when the tab opens), so users no longer need to reload. A failed refresh keeps the current list.
- **Fix:** Admin > API manager: switching an API on/off no longer scrolls the page to the bottom (the list is no longer rebuilt on a toggle; scroll positions are kept when it is).
- **AI:** 9 more providers from free-ai-apis (Hugging Face, SambaNova, Together, Fireworks, DeepInfra, Hyperbolic, Novita, Cohere, AIML) join every model chain when their key is set. New: `/api/ai/translate` (keyless), `/api/ai/search` (Tavily key).
- **Social:** 16 `/api/social/*` endpoints (TikTok, Instagram, X, YouTube, Facebook, Reddit) powered by Apify actors from social-media-apis. Appear only when `APIFY_TOKEN` is set.

## v4.0 (fix release)
- **AI:** official-provider chain now also has Cerebras, Mistral, GitHub Models and Anthropic; Pollinations is last and its 45 s limit is remembered (no more 14 s timeouts). Set free keys (see `.env.example`). chatgpt.com / claude.ai themselves have no public API, so they are NOT scraped: official free APIs are the reliable way.
- **News:** each site tries its own feed + common alternate paths, then Google News (Sinhala + English, 7 days), then Bing News.
- **Web Search:** Brave (key) -> Bing RSS -> DuckDuckGo. **Tempmail:** mail.tm with mail.gw fallback. **YouTube DL:** 3 app clients + optional cobalt (`COBALT_API_URL`).
- Health check timeout 25 s. Tests: `node test/run.mjs` and `node test/fixes.mjs`.
- "NEEDS REAL INPUT" is normal: the example link in the test is fake, so that API is not proven broken.

## v3.9
- **Admin Panel > Feature switches:** turn the Daily claim and the Lucky Spin on/off for everyone (stored in Firestore `settings/features`). They are shown ONLY to signed-in normal users: guests and admins never see them (the server blocks them too).
- **Admin Panel > API manager:** *Run health check* tests every API from the live server (Cloudflare Workers) in small batches; *Switch off failed* hides the broken ones from the catalog (they answer 503). Every API also has its own on/off switch. Admins can still test switched-off APIs.
- **Removed:** `/api/thenux-ai`, `/api/twitter_v2`.
- **New:** `/api/video/hd` (best-quality links + every quality, with the "send as Document, not as Status" WhatsApp tip), `/api/tools/qr`, `/api/tools/ip`.
- **Mobile:** the menu is now a hamburger button (top right) that slides a drawer in from the right. Smaller logo + name in the bar.
- **Music:** 5 background songs with Play/Pause, Next and Previous in the menu. Browsers only allow sound after the first tap or click, so autoplay starts on the first touch. Pausing is remembered on that device.
- Not built on purpose: sinhalasub.lk (full movies / episodes = piracy), same rule as the other pirated sites below.

## v3.4: 14 more AI endpoints (ChatGPT, DeepSeek, Gemma, Kimi, GLM, MiniMax, Coder, BlackBox, Answer Engine, Quick Answers, NoteGPT, Sinhala Assistant, Flux image, Nano Banana). Model ids can be overridden with MODEL_* env vars.

## v3.5: scrapers/more_dl.js adds YouTube MP4/MP3/Thumbnail DL, TikTok/Facebook/Instagram/Pinterest DL, Twitter (X) video, Pixeldrain, Spotify info.

## v3.3 changes
- **Key system stays:** every API needs the user's PASIYA key (dashboard shows it). "Keyless" now only means the APIs use public sources and need **no third-party keys**. `ALLOW_KEYLESS=1` (optional) lets anonymous callers use free APIs.
- **Admin fix:** `ADMIN_EMAIL` is trimmed, case-insensitive, accepts a comma list, ignores Gmail dots/+tags. Admin also needs a *verified* e-mail (Google login is always verified). `/api/config` shows `adminConfigured`.
- **Pages:** `/login` (username or e-mail, Google) and `/register` (username, e-mail, confirm password, `SIGNUP_COINS` bonus). No GitHub, no Cloudflare check.
- **Endpoints:** `scrapers/newsfeeds.js` (36 news sites + all-in-one), `search.js`, `utility.js`, `extras.js` (F-Droid APK, Internet Archive music, TikTok public avatar, Wikimedia live wallpapers, Web2Zip).
- **Status:** one **USERS · REQUESTS 24H** card shows registered accounts (cached 60 s) and requests in the last 24 h. EDGE SERVER works on Cloudflare and Vercel.
- Not built on purpose: WhatsApp channel reacts (spam / engagement faking), WhatsApp DP saver (privacy), pirated APK / MP3 sites.

## One login with the OFC site (Vercel)
- `public/shell.js` + `shell.css` + `palette.css` give the same menu, footer and 4-colour theme as the OFC site.
- Set `OFC_ORIGIN` (Cloudflare > Settings > Variables) to the OFC site address so a user who opened this worker directly is carried to the OFC site already logged in (`POST /api/auth/handoff`).
- `/login?next=/path` returns to a same-site path after login.

## v6 (UI fixes)
- Blue theme colour was missing from `palette.css` (it fell back to red) - added. Login/Register logo bug (duplicate SVG gradient id) fixed.
- Login/Register return to the page the visitor came from (`?next=` + sessionStorage); Back button added.
- Settings popup: working "Sign in" button. Scroll panels can no longer stay invisible (reveal safety net). API list: skeleton + chunked rendering; Community activity has retry.
- New music player card (progress, volume), menu buttons as cards, Plus Jakarta Sans font. `shell.js`/`palette.css`/UI block of `shell.css` are identical in the OFC repo.

## v6.1
- **Admin Panel button in Settings:** when you are signed in with the admin Gmail (`ADMIN_EMAIL`, verified), the Settings popup (bottom bar on phones, gear on desktop) shows an **Admin Panel** button. On the API site it scrolls to the Admin Panel; on the OFC site it opens `/api#admin`. Normal users and guests never see it (the server decides the role).
- **Login / Register were turning white:** an old "light" value (`pasiya_theme`) saved in the browser by the removed theme button was applied to these pages. They are now always dark, clear that old value, use `color-scheme: dark` and have a coloured fallback background if the animated one cannot load.
- **Comments API (for the OFC site):** `GET /api/comments`, `POST /api/comments` (signed-in users, 250 chars, 1 per 15 s), `POST /api/comments/delete` (**admin only**). Stored in Firestore `comments` (server-side access only, `firestore.rules` unchanged). New file `system/comments.js`, `db.js` got `listOrdered` + `del`.
- Tests: `node test/comments.mjs` (offline, mocked Firebase).

## Vercel (also supported)
Import the repo in Vercel: Framework = Other, no build command, Output Directory = `public` (already in vercel.json). Add the same variables in Vercel > Settings > Environment Variables
(FIREBASE_PROJECT_ID, FIREBASE_WEB_API_KEY, FIREBASE_SERVICE_ACCOUNT_JSON, ADMIN_EMAIL, GEMINI_API_KEY, ...). `api/index.js` is the single function for every /api/* request.

## YouTube downloads
All YouTube download APIs use `scrapers/ytsave.js`, which scrapes `app.ytsave.to` (no key). Check it against the live site with `node test/ytsave-live.mjs <link>`.
This replaces the older YouTube notes in this README.

### CineSubz download-link behavior
CineSubz movie pages expose quality-specific links (for example WEB-DL 480p, 720p and 1080p) through `/zt-links/` interstitial pages. The API preserves each quality and its original link separately. These are download-page links, not guaranteed direct media URLs: CineSubz currently requires browser JavaScript on these interstitials, so server-side direct resolution may correctly return that a public direct file URL is unavailable.


## YouTube downloader (YTSAVE)

YouTube download endpoints use `scrapers/ytsave.js` (YTSAVE format lookup + SSE direct-link resolution). The generic social downloader no longer contains a separate YouTube implementation.

- `/api/yt/quality` — list available formats and qualities.
- `/api/ytmp4` — resolve a video download link; accepts `quality` (for example `720`).
- `/api/ytmp3` — resolve an audio download link.
- `/api/ytdl` — list formats when `type` is omitted; use `type=video` or `type=audio` to resolve a link.
- `/api/scraper/youtube/download` — backward-compatible route, defaults to video.
- `/api/video/hd` — best available video link plus an optional best-audio link.

The downloader fetches a fresh YTSAVE `dt` token automatically. `YTSAVE_DT` can override it, but should normally be left unset. If YTSAVE blocks requests from your deployment, set `YTSAVE_COOKIE` as a server-side secret (Cloudflare: `wrangler secret put YTSAVE_COOKIE`). Do not commit browser cookies or clearance tokens to Git.
