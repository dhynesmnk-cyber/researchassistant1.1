// POST /api/logout -> clears the session cookie
import { clearCookie, json } from './_auth.mjs';

export default async () =>
  json({ ok: true }, 200, { 'set-cookie': clearCookie() });
