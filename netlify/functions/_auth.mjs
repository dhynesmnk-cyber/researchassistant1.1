// Shared session helpers: HMAC-signed cookie, no server-side store.
import crypto from 'node:crypto';

export const COOKIE_NAME = 'ra_session';
export const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function secret() {
  const s = process.env.DASH_SECRET || '';
  if (s.length < 24) throw new Error('DASH_SECRET missing or too short (need 24+ chars)');
  return s;
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function issueToken(role) {
  const payload = b64url(JSON.stringify({ r: role, exp: Math.floor(Date.now() / 1000) + MAX_AGE }));
  return `${payload}.${sign(payload)}`;
}

export function readSession(req) {
  const header = req.headers.get('cookie') || '';
  const raw = header
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!raw) return null;
  const token = raw.slice(COOKIE_NAME.length + 1);
  const [payload, mac] = token.split('.');
  if (!payload || !mac) return null;

  const expected = sign(payload);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let claims;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) return null;
  if (!['admin', 'member'].includes(claims.r)) return null;
  return { role: claims.r };
}

export function passwordMatches(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0) return null;
  const given = Buffer.from(candidate);
  for (const role of ['admin', 'member']) {
    const expected = Buffer.from(process.env[role === 'admin' ? 'DASH_ADMIN_PASS' : 'DASH_MEMBER_PASS'] || '');
    if (expected.length === 0) continue;
    if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) return role;
  }
  return null;
}

export function sessionCookie(token) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE}`;
}

export function clearCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function unauthorized() {
  return json({ error: 'unauthorized' }, 401);
}
