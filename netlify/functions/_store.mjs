// Locates the published data bundle (site-data/) inside a Netlify function sandbox.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const CANDIDATES = [
  path.join(process.cwd(), 'site-data'),
  path.join(process.cwd(), '..', 'site-data'),
  path.join(process.cwd(), '..', '..', 'site-data'),
  path.join(here, '..', '..', 'site-data'),
  path.join(here, 'site-data'),
];

let cached = null;

export function dataRoot() {
  if (cached) return cached;
  for (const candidate of CANDIDATES) {
    try {
      if (fs.statSync(candidate).isDirectory()) {
        cached = candidate;
        return candidate;
      }
    } catch {
      /* keep looking */
    }
  }
  throw new Error(`site-data not found; tried ${CANDIDATES.join(', ')}`);
}

export function readDashboard() {
  const file = path.join(dataRoot(), 'dashboard.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
