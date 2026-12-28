# PASIYA OFC (portfolio, AI, QR, Bot, Music Admin)

Deploy: Vercel.

1. Mulinma `pasiya-api` deploy karala domain eka ganna.
2. `vercel.json` eke `YOUR-API-DOMAIN` (thun thanaka) oya API domain ekata maru karanna.
3. Deploy karanna. PASIYA AI walata `GEMINI_API_KEY` env variable eka danna (`.env.example` balanna).

`/api`, `/api/login`, `/api/register` saha anith `/api/*` requests OFC domain eken API site ekata proxy wenawa.
