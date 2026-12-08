// Local preview: serves public/ and maps /api/* onto the Netlify functions.
// No Netlify CLI needed.   node scripts/devserver.mjs [port]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const fnDir = path.join(root, 'netlify', 'functions');
const port = Number(process.argv[2] || 4173);

// minimal .env loader for DASH_* during local runs
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
}

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);

  if (url.pathname.startsWith('/api/')) {
    // DEV ONLY: DEV_ROLE=admin|member pre-signs requests so the UI can be previewed/screenshotted.
    // This lives in the local dev server only; the Netlify functions always enforce the cookie.
    if (process.env.DEV_ROLE && !(req.headers.cookie || '').includes('ra_session=')) {
      const auth = await import(pathToFileURL(path.join(fnDir, '_auth.mjs')).href);
      req.headers.cookie = `${auth.COOKIE_NAME}=${auth.issueToken(process.env.DEV_ROLE)}`;
    }
    const name = url.pathname.slice('/api/'.length);
    const file = path.join(fnDir, `${name}.mjs`);
    if (!fs.existsSync(file)) {
      res.writeHead(404).end('no such function');
      return;
    }
    try {
      const mod = await import(pathToFileURL(file).href);
      let body;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        body = Buffer.concat(chunks);
      }
      const response = await mod.default(
        new Request(url.toString(), { method: req.method, headers: req.headers, body }),
        {},
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (err) {
      console.error(err);
      res.writeHead(500).end(String(err));
    }
    return;
  }

  let filePath = path.join(publicDir, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(publicDir, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(filePath)] || 'application/octet-stream' });
  res.end(fs.readFileSync(filePath));
});

server.listen(port, () => console.log(`preview on http://localhost:${port}`));
