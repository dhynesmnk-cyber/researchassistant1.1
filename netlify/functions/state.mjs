// GET /api/state -> the whole dashboard payload, for a signed-in session only.
import { json, readSession, unauthorized } from './_auth.mjs';
import { readDashboard } from './_store.mjs';

export default async (req) => {
  const session = readSession(req);
  if (!session) return unauthorized();

  let dashboard;
  try {
    dashboard = readDashboard();
  } catch (err) {
    return json({ error: 'no published data yet', detail: String(err.message || err) }, 503);
  }

  return json({ ...dashboard, viewer: { role: session.role } });
};
