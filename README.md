# Research Assistant — web home base

The read side of Sean Hughes' research workspace. The assistant does the work in Telegram;
this site is where Sean and Dave see what happened, review drafts, and download documents.

- **Overview** — recent activity, what needs a decision
- **Radar** — announced US datacentre projects, scored, with source + retrieval date
- **Watchlist / Competitors** — the accounts and competitors Sean has confirmed
- **Digests** — every Monday digest, read in place or downloaded
- **Decks** — watermarked drafts awaiting approval, and approved finals
- **Attendees** — uploaded conference lists and their rankings

Approval and pruning stay in chat. Nothing here writes back to the workspace.

## How it is put together

```
public/                 static app (no build step, no framework)
netlify/functions/      auth, state and file delivery
scripts/publish.py      workspace  ->  site-data/   (data + document copies)
scripts/devserver.mjs   local preview: serves public/ and the functions
site-data/              generated bundle — gitignored, never committed
```

`site-data/` is uploaded with the deploy (via `included_files`) but never enters git. This
repository is public; the watchlist, competitor list, digests and decks are not.

Data flow:

```bash
cd ~/researchassistant1.1
./scripts/publish.py                 # ~/ResearchAssistant -> site-data/
npx netlify deploy --prod            # ships public/ + functions/ + site-data/
```

## Environment

Set on the Netlify site, not in the repo:

| Variable | Purpose |
|---|---|
| `DASH_ADMIN_PASS` | Dave's passphrase (admin) |
| `DASH_MEMBER_PASS` | Sean's passphrase (member) |
| `DASH_SECRET` | HMAC key for the session cookie (24+ chars) |

```bash
npx netlify env:import .env --site <site-id>
```

Changing these needs a redeploy. Sessions last 30 days; rotating `DASH_SECRET` signs everyone out.

## Security model

- Every data and file request goes through a function that checks an HMAC-signed, HttpOnly
  cookie. `public/` holds no content.
- `/api/file` only serves paths listed in the published manifest, so no traversal and no
  guessing a deck URL.
- The role in the cookie is cosmetic (header chip, footer); both users see the same data on
  purpose — Sean needs the competitor list and the drafts.

What this is not: per-document ACLs, audit logging, or SSO. If the content ever has to satisfy
a real access-control requirement, that is a backend, not a passphrase gate.

## Local development

```bash
printf 'DASH_ADMIN_PASS=dev-admin\nDASH_MEMBER_PASS=dev-member\nDASH_SECRET=%s\n' "$(openssl rand -base64 32)" > .env
./scripts/publish.py --workspace /path/to/workspace
node scripts/devserver.mjs 4173
```

`DEV_ROLE=admin node scripts/devserver.mjs 4174` pre-signs requests so the UI can be previewed
without typing a passphrase — local only, the deployed functions always enforce the cookie.
