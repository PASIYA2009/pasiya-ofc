// PASIYA OFC - Christmas snow switch (admin only)
// GET  /api/snow            -> { on: true|false }                 (everybody; default = on)
// POST /api/snow {on:bool}  -> saves it (ONLY the admin, checked with the PASIYA API /api/me)
// Needs (Vercel > Settings > Environment Variables) a Firebase Realtime Database to remember the switch:
//   SNOW_DB_URL     e.g. https://your-project-default-rtdb.firebaseio.com      (FIREBASE_DB_URL also works)
//   SNOW_DB_SECRET  database secret / auth token (optional if the rules allow it) (FIREBASE_SECRET also works)
// The admin is whoever the PASIYA API says has role "admin" (ADMIN_EMAIL on the API worker): same Gmail login as the site.
import type { Env } from '../system/types.js';


const json = (data: any, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const dbUrl = (env: Env): string => {
  const base = String(env.SNOW_DB_URL || env.FIREBASE_DB_URL || "").replace(/\/+$/, "");
  if (!base) return "";
  const secret = env.SNOW_DB_SECRET || env.FIREBASE_SECRET || "";
  return `${base}/pasiya-site/snow.json${secret ? `?auth=${encodeURIComponent(secret)}` : ""}`;
};

export default async function handler(request: Request, env: Env = {}, me_fn: (r: Request, e: Env) => Promise<Response>): Promise<Response> {
  const url = dbUrl(env);

  if (request.method === "GET") {
    if (!url) return json({ on: true, stored: false });
    try {
      const v = await (await fetch(url, { cache: "no-store" })).json();
      return json({ on: v === null || v === undefined ? true : v === true || v === "true", stored: v !== null });
    } catch {
      return json({ on: true, stored: false });
    }
  }

  if (request.method !== "POST") return json({ error: "GET or POST only" }, 405);

  const auth = request.headers.get("Authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: "Sign in first." }, 401);
  let me: { role?: string } | null;
  try {
    const r = await me_fn(new Request(new URL("/api/me", request.url), { headers: { Authorization: auth } }), env);
    me = await r.json();
    if (!r.ok) return json({ error: "Sign in again." }, 401);
  } catch {
    return json({ error: "Could not verify the login. Try again." }, 502);
  }
  if (!me || me.role !== "admin") return json({ error: "Only the admin can change this." }, 403);
  if (!url) return json({ error: "Set SNOW_DB_URL (and SNOW_DB_SECRET) in the Cloudflare Worker variables first." }, 503);

  let body: { on?: boolean | string } = {};
  try { body = await request.json(); } catch {}
  const on = body.on === true || body.on === "true";
  try {
    const r = await fetch(url, { method: "PUT", body: JSON.stringify(on) });
    if (!r.ok) return json({ error: "Could not save (database refused: " + r.status + ")." }, 502);
  } catch {
    return json({ error: "Could not reach the database." }, 502);
  }
  return json({ on });
}
