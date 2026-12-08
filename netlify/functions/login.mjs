// POST /api/login  { password }  -> sets HttpOnly session cookie
import { issueToken, json, passwordMatches, sessionCookie } from './_auth.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  let role;
  try {
    role = passwordMatches(body?.password);
  } catch (err) {
    return json({ error: 'server not configured' }, 503);
  }

  if (!role) {
    await sleep(400); // cheap brute-force damping
    return json({ error: 'wrong passphrase' }, 401);
  }

  return json({ ok: true, role }, 200, { 'set-cookie': sessionCookie(issueToken(role)) });
};
