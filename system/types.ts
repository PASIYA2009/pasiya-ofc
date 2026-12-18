// Shared types for the whole server (system + scrapers + site functions).

/** Environment variables / secrets. On Cloudflare they come from `env`, on Vercel from `process.env`. */
export interface Env {
  /** every variable / secret you add in the dashboard (always strings at runtime) */
  [key: string]: any;
  ASSETS?: { fetch(input: Request | URL | string, init?: RequestInit): Promise<Response> };
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  ADMIN_EMAIL?: string;
  SIGNUP_COINS?: string | number;
  PLATFORM_START?: string;
  ALLOW_KEYLESS?: string;
  ANON_RATE_LIMIT_PER_MIN?: string | number;
  RATE_LIMIT_PER_MIN?: string | number;
  SCRAPER_URL?: string;
  SCRAPER_SHARED_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  OFC_ORIGIN?: string;
  SNOW_DB_URL?: string;
  SNOW_DB_SECRET?: string;
  FIREBASE_DB_URL?: string;
  FIREBASE_SECRET?: string;
}

/** Query-string + JSON-body parameters of an API call (always user input, so values are untrusted). */
export type Params = Record<string, any>;

/** A documented parameter of an endpoint (see `param()` in util.ts). */
export interface ParamDoc { name: string; example: string; desc: string; required: boolean }

/** Result of an endpoint: JSON-able data, or a binary download. */
export interface BinaryResult { __binary: BodyInit; contentType?: string; filename?: string }

/** One public API endpoint. Every scraper file default-exports `Endpoint[]`. */
export interface Endpoint {
  path: string;
  category?: string;
  name?: string;
  cost: number;
  desc?: string;
  params?: ParamDoc[];
  run: (p: Params, env: Env, req: Request) => Promise<any>;
  /** path on the optional downloader service */
  remote?: string;
  /** not shown in the docs */
  hidden?: boolean;
  /** only listed once all of these env vars are set */
  needsEnv?: string[];
  /** skip in the live health check */
  noProbe?: boolean;
  /** shows a "new" badge in the dashboard */
  isNew?: boolean;
}

export interface Flags { dailyEnabled: boolean; spinEnabled: boolean; disabledApis: string[] }

export interface Identity { uid: string; email: string; verified: boolean }
export interface Profile { uid?: string; email?: string | null; role?: string; coins?: number; totalRequests?: number; createdAt?: string; lastDailyClaim?: string | null; emailVerified?: boolean; [k: string]: any }
export interface Session { u: { uid: string; email: string | null; verified?: boolean }; p: Profile; isAdmin: boolean; anonymous?: boolean }
