// Minimal Firestore REST client (no firebase SDK needed). The Google access token is signed once and reused ~55 min.
import { HttpError } from './util.js';

import type { Env } from './types.js';
const enc = new TextEncoder();
const b64u = (buf: any) => {
  const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
};

const tok: { value: string | null; exp: number; pending: Promise<string> | null; cryptoKey: CryptoKey | null; keySrc: string | null } = { value: null, exp: 0, pending: null, cryptoKey: null, keySrc: null };

interface ServiceAccount { client_email: string; private_key: string; token_uri?: string; project_id?: string }

// Imports the service-account private key once and reuses it until the key text changes.
async function signingKey(sa: ServiceAccount): Promise<CryptoKey> {
  if (tok.cryptoKey && tok.keySrc === sa.private_key) return tok.cryptoKey;
  const pem = sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  tok.cryptoKey = key;
  tok.keySrc = sa.private_key;
  return key;
}

// Reads the service account secret. Tolerates a value pasted with surrounding quotes or with \\n instead of real line breaks (common on Vercel).
export function serviceAccount(env: Env): ServiceAccount {
  let raw = String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is missing in the server environment variables.');
  let sa: any;
  try { sa = JSON.parse(raw); if (typeof sa === 'string') sa = JSON.parse(sa); }
  catch { throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON. Paste the WHOLE downloaded file on one line.'); }
  if (!sa.client_email || !sa.private_key) throw new HttpError(503, 'FIREBASE_SERVICE_ACCOUNT_JSON has no client_email / private_key.');
  sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');
  return sa;
}
export const projectId = (env: Env) => env.FIREBASE_PROJECT_ID || (() => { try { return serviceAccount(env).project_id; } catch { return ''; } })() || 'pasiya-api';

async function mintToken(env: Env): Promise<string> {
  const sa = serviceAccount(env);
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64u(enc.encode(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  })));
  const key = await signingKey(sa);
  const sig = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + claim)));
  const r = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sig })
  });
  const d = await r.json();
  if (!r.ok) throw new HttpError(503, d.error_description || 'Firebase service authentication failed.');
  const value: string = d.access_token;
  tok.value = value;
  tok.exp = Date.now() + Math.max(60, (d.expires_in || 3600) - 300) * 1000;
  return value;
}

// Firebase custom token (RS256, signed with the service account key). Used to carry a login to another origin (OFC site <-> workers.dev). Valid 5 minutes.
export async function customToken(env: Env, uid: string) {
  const sa = serviceAccount(env), now = Math.floor(Date.now() / 1000);
  const key = await signingKey(sa);
  const head = b64u(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64u(enc.encode(JSON.stringify({ iss: sa.client_email, sub: sa.client_email, aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: now, exp: now + 300, uid })));
  return head + '.' + claim + '.' + b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + claim)));
}

async function token(env: Env) {
  if (tok.value && tok.exp > Date.now()) return tok.value;
  if (!tok.pending) tok.pending = mintToken(env).finally(() => { tok.pending = null; });
  return tok.pending;
}

// ---- value encoding ---------------------------------------------------
export type FsValue = Record<string, any>;
export type Doc = Record<string, any>;
export type Col = string;

export function field(v: any): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(field) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, field(x)])) } };
}
export function unfield(v: any): any {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, unfield(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(unfield);
  return null;
}
const decode = (d: any): Doc => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, unfield(v)]));
const toFields = (o: Doc) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, field(v)]));

const root = (env: Env) => `projects/${projectId(env)}/databases/(default)/documents`;
export const docName = (env: Env, col: Col, id: string) => `${root(env)}/${col}/${encodeURIComponent(id)}`;

async function call(env: Env, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<any> {
  const r = await fetch(`https://firestore.googleapis.com/v1/${root(env)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await token(env)}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 404) return null;
  if (r.status === 409 || d.error?.status === 'ALREADY_EXISTS') throw new HttpError(409, 'already exists');
  if (!r.ok) throw new HttpError(503, d.error?.message || 'Database error.');
  return d;
}

export async function get(env: Env, col: Col, id: string): Promise<Doc | null> {
  const d = await call(env, 'GET', `/${col}/${encodeURIComponent(id)}`);
  return d ? decode(d) : null;
}
export async function set(env: Env, col: Col, id: string, obj: Doc) {
  await call(env, 'PATCH', `/${col}/${encodeURIComponent(id)}`, { fields: toFields(obj) });
}
export async function add(env: Env, col: Col, obj: Doc): Promise<string> {
  const d = await call(env, 'POST', `/${col}`, { fields: toFields(obj) });
  return d.name.split('/').pop();
}
export async function query(env: Env, col: Col, whereField: string | null, whereValue: unknown, limit = 50): Promise<Doc[]> {
  const q = { structuredQuery: { from: [{ collectionId: col }], limit,
    ...(whereField ? { where: { fieldFilter: { field: { fieldPath: whereField }, op: 'EQUAL', value: field(whereValue) } } } : {}) } };
  const a = await call(env, 'POST', ':runQuery', q);
  return (a || []).filter((x: any) => x.document).map((x: any) => ({ id: x.document.name.split('/').pop(), ...decode(x.document) }));
}
// newest-first style listing (single-field orderBy needs no composite index)
export async function listOrdered(env: Env, col: Col, orderField: string, limit = 50, desc = true): Promise<Doc[]> {
  const a = await call(env, 'POST', ':runQuery', { structuredQuery: { from: [{ collectionId: col }], limit,
    orderBy: [{ field: { fieldPath: orderField }, direction: desc ? 'DESCENDING' : 'ASCENDING' }] } });
  return (a || []).filter((x: any) => x.document).map((x: any) => ({ id: x.document.name.split('/').pop(), ...decode(x.document) }));
}
export async function del(env: Env, col: Col, id: string) {
  await call(env, 'DELETE', `/${col}/${encodeURIComponent(id)}`);
}
export async function count(env: Env, col: Col): Promise<number> {
  const a = await call(env, 'POST', ':runAggregationQuery', {
    structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: col }] }, aggregations: [{ alias: 'n', count: {} }] }
  });
  return Number(a?.[0]?.result?.aggregateFields?.n?.integerValue || 0);
}
export async function batchGet(env: Env, col: Col, ids: string[]): Promise<Doc[]> {
  const a = await call(env, 'POST', ':batchGet', { documents: ids.map((i) => docName(env, col, i)) });
  return (a || []).filter((x: any) => x.found).map((x: any) => ({ id: x.found.name.split('/').pop(), ...decode(x.found) }));
}

// Atomic writes in ONE request. ops: { inc: {doc:[col,id], by:{field:n}} } | { create:[col, obj] } | { createId:[col,id,obj] } | { merge:[col,id,obj] }
export type CommitOp =
  | { inc: { doc: [Col, string]; by: Record<string, number> } }
  | { create: [Col, Doc] }
  | { createId: [Col, string, Doc] }
  | { merge: [Col, string, Doc] };

export async function commit(env: Env, ops: CommitOp[]) {
  const writes: Record<string, unknown>[] = [];
  for (const op of ops) {
    if ('inc' in op) {
      writes.push({
        update: { name: docName(env, op.inc.doc[0], op.inc.doc[1]), fields: {} },
        updateMask: { fieldPaths: [] },
        updateTransforms: Object.entries(op.inc.by).map(([fieldPath, n]) => ({ fieldPath, increment: { integerValue: String(n) } }))
      });
    } else if ('create' in op) {
      const id = crypto.randomUUID().replace(/-/g, '');
      writes.push({ update: { name: docName(env, op.create[0], id), fields: toFields(op.create[1]) }, currentDocument: { exists: false } });
    } else if ('createId' in op) {
      // fixed id + "must not exist" precondition = atomic once-only guard (used for daily claim / spin)
      writes.push({ update: { name: docName(env, op.createId[0], op.createId[1]), fields: toFields(op.createId[2]) }, currentDocument: { exists: false } });
    } else if ('merge' in op) {
      const obj = op.merge[2];
      writes.push({ update: { name: docName(env, op.merge[0], op.merge[1]), fields: toFields(obj) }, updateMask: { fieldPaths: Object.keys(obj) } });
    }
  }
  await call(env, 'POST', ':commit', { writes });
}
