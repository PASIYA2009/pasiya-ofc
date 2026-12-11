// PASIYA OFC - Christmas snow switch (admin only)
// GET  /api/snow            -> { on: true|false }                 (everybody; default = on)
// POST /api/snow {on:bool}  -> saves it (ONLY the admin, checked with the PASIYA API /api/me)
// Needs (Vercel > Settings > Environment Variables) a Firebase Realtime Database to remember the switch:
//   SNOW_DB_URL     e.g. https://your-project-default-rtdb.firebaseio.com      (FIREBASE_DB_URL also works)
//   SNOW_DB_SECRET  database secret / auth token (optional if the rules allow it) (FIREBASE_SECRET also works)
// The admin is whoever the PASIYA API says has role "admin" (ADMIN_EMAIL on the API worker): same Gmail login as the site.

export const config = { runtime: "edge" };

const API_ORIGIN = "https://pasiya-api-server-2.eshandinujaya86.workers.dev";
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const dbUrl = () => {
  const base = String(process.env.SNOW_DB_URL || process.env.FIREBASE_DB_URL || "").replace(/\/+$/, "");
  if (!base) return "";
  const secret = process.env.SNOW_DB_SECRET || process.env.FIREBASE_SECRET || "";
  return `${base}/pasiya-site/snow.json${secret ? `?auth=${encodeURIComponent(secret)}` : ""}`;
};

export default async function handler(request) {
  const url = dbUrl();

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
  let me;
  try {
    const r = await fetch(`${API_ORIGIN}/api/me`, { headers: { Authorization: auth }, cache: "no-store" });
    me = await r.json();
    if (!r.ok) return json({ error: "Sign in again." }, 401);
  } catch {
    return json({ error: "Could not verify the login. Try again." }, 502);
  }
  if (!me || me.role !== "admin") return json({ error: "Only the admin can change this." }, 403);
  if (!url) return json({ error: "Set SNOW_DB_URL (and SNOW_DB_SECRET) in the Vercel environment variables first." }, 503);

  let body = {};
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
