# YouTube APIs Render server ekakata ganna

Me site eke YouTube APIs (`/api/yt/mp4-dl`, `/api/yt/mp3-dl`, `/api/yt/quality`, `/api/video/hd` (YouTube links), `/api/scraper/youtube/download|search|details`)
dan wenama `pasiya-yt-server` (Render) eke run wenna puluwan. Anith api okkoma Vercel ekema.

## Setup
1. `pasiya-yt-server` zip eka Render ekata deploy karanna (eke README eke steps).
2. Vercel > Project > Settings > **Environment Variables** add karanna:
   - `YT_SERVER_URL` = `https://NAMA.onrender.com`  (aga slash nathuwa)
   - `YT_SERVER_SECRET` = Render eke `SHARED_SECRET` ekama
3. **Redeploy** karanna (Deployments > ... > Redeploy). Env variables add kalama redeploy karanama ona.
4. Test: `https://YOUR-SITE/api/yt/mp4-dl?url=https://youtu.be/dQw4w9WgXcQ&apikey=YOUR_KEY` -> `result.download.url` eka Render link ekak wenna oni.

`YT_SERVER_URL` / `YT_SERVER_SECRET` nathnam, kalin wage built-in code eka run wenawa (hamawelema wada karanne nae).

## Me zip eke wenas kale
- `system/ytserver.js` (aluth) + `system/registry.js` eke tika line (YouTube APIs Render ekata forward karanawa)
- `index.js` -> `api/index.js` (Vercel ekata ona thana; vercel.json eke `api/index.js` kiyala thibuna)
- `vercel.json`: maxDuration 30 -> 60 (Render sleep unata ye wakeup eka wait karanna)
- `.env.example`: YT_SERVER_URL / YT_SERVER_SECRET add kala
- `test/ytserver.mjs` (offline integration test)
