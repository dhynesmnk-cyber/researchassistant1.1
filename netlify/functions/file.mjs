// GET /api/file?path=decks/drafts/foo.pdf -> streams a published file after auth.
// Only paths listed in dashboard.files are served, so no traversal and no guessing.
import fs from 'node:fs';
import path from 'node:path';
import { json, readSession, unauthorized } from './_auth.mjs';
import { dataRoot, readDashboard } from './_store.mjs';

const TYPES = {
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

export default async (req) => {
  if (!readSession(req)) return unauthorized();

  const requested = new URL(req.url).searchParams.get('path') || '';
  const normalised = path.posix.normalize(requested).replace(/^\/+/, '');
  if (!normalised || normalised.startsWith('..') || normalised.includes('..')) {
    return json({ error: 'bad path' }, 400);
  }

  let dashboard;
  try {
    dashboard = readDashboard();
  } catch {
    return json({ error: 'no published data yet' }, 503);
  }

  const allowed = new Set((dashboard.files || []).map((f) => f.path));
  if (!allowed.has(normalised)) return json({ error: 'not found' }, 404);

  let stat;
  const absolute = path.join(dataRoot(), normalised);
  try {
    stat = fs.statSync(absolute);
    if (!stat.isFile()) throw new Error('not a file');
  } catch {
    return json({ error: 'file missing from bundle' }, 410);
  }

  const type = TYPES[path.extname(normalised).toLowerCase()] || 'application/octet-stream';
  const inline = new URL(req.url).searchParams.get('inline') === '1';
  const name = path.basename(normalised);

  return new Response(fs.readFileSync(absolute), {
    status: 200,
    headers: {
      'content-type': type,
      'content-length': String(stat.size),
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/"/g, '')}"`,
      'cache-control': 'private, no-store',
    },
  });
};
