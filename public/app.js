// Research Assistant dashboard — read side of the workspace.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let STATE = null;

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
};

const fmtBytes = (n) => {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};

/* ── markdown (small, safe subset) ─────────────────────────────────────── */
function renderMarkdown(text) {
  const lines = esc(text).split('\n');
  const out = [];
  let listOpen = false;

  const inline = (s) =>
    s
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');

  for (const raw of lines) {
    const line = raw.trimEnd();
    const listItem = line.match(/^\s*[-*]\s+(.*)$/);
    const ordered = line.match(/^\s*\d+\.\s+(.*)$/);

    if (listItem || ordered) {
      if (!listOpen) { out.push('<ul>'); listOpen = true; }
      out.push(`<li>${inline((listItem || ordered)[1])}</li>`);
      continue;
    }
    if (listOpen) { out.push('</ul>'); listOpen = false; }

    if (!line.trim()) continue;
    if (/^###\s+/.test(line)) out.push(`<h3>${inline(line.replace(/^###\s+/, ''))}</h3>`);
    else if (/^##\s+/.test(line)) out.push(`<h2>${inline(line.replace(/^##\s+/, ''))}</h2>`);
    else if (/^#\s+/.test(line)) out.push(`<h1>${inline(line.replace(/^#\s+/, ''))}</h1>`);
    else if (/^---+$/.test(line.trim())) out.push('<hr />');
    else out.push(`<p>${inline(line)}</p>`);
  }
  if (listOpen) out.push('</ul>');
  return out.join('\n');
}

/* ── auth ─────────────────────────────────────────────────────────────── */
async function loadState() {
  const res = await fetch('/api/state', { credentials: 'same-origin' });
  if (res.status === 401) return null;
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

function showGate(message) {
  $('#app').hidden = true;
  $('#gate').hidden = false;
  if (message) {
    const el = $('#login-error');
    el.textContent = message;
    el.hidden = false;
  }
}

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#login-submit');
  const error = $('#login-error');
  button.disabled = true;
  button.textContent = 'Checking…';
  error.hidden = true;

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: $('#passphrase').value }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error === 'server not configured' ? 'Site is not configured yet (missing passphrase env vars).' : 'That passphrase is not right.');
    }
    await boot();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = 'Enter';
  }
});

$('#logout').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  location.reload();
});

/* ── renderers ────────────────────────────────────────────────────────── */
function pageHead(title, lede) {
  return `<div class="page-head"><div><h2>${esc(title)}</h2><p>${esc(lede)}</p></div></div>`;
}

function emptyBlock(title, body) {
  return `<div class="empty"><strong>${esc(title)}</strong>${esc(body)}</div>`;
}

function statTiles(s) {
  const draftAlert = s.drafts > 0 ? ' alert' : '';
  return `<div class="tiles">
    <div class="tile"><div class="k">Projects tracked</div><div class="v">${s.projects}</div></div>
    <div class="tile"><div class="k">Watchlist</div><div class="v">${s.watchlist} <small>of ${s.watchlist_max}</small></div></div>
    <div class="tile${draftAlert}"><div class="k">Drafts awaiting approval</div><div class="v">${s.drafts}</div></div>
    <div class="tile"><div class="k">Last digest</div><div class="v">${s.last_digest ? fmtDate(s.last_digest) : '—'}</div></div>
  </div>`;
}

function activityList(items) {
  if (!items.length) return emptyBlock('Nothing yet', 'The daily radar run and the Monday digest will populate this feed.');
  return `<ul class="activity">${items
    .map(
      (a) => `<li>
        <time>${fmtDate(a.date)}</time>
        <div>
          <div class="what"><span class="pill ${esc(a.kind)}">${esc(a.kind)}</span>${esc(a.title)}</div>
          ${a.detail ? `<div class="detail">${esc(a.detail)}</div>` : ''}
        </div>
      </li>`,
    )
    .join('')}</ul>`;
}

function attentionList(rows) {
  if (!rows.length) return emptyBlock('All clear', 'No drafts waiting, no stale figures, no accounts flagged for pruning.');
  return `<ul class="activity">${rows
    .map(
      (r) => `<li>
        <time>${esc(r.tag || '')}</time>
        <div><div class="what">${esc(r.title)}</div>${r.detail ? `<div class="detail">${esc(r.detail)}</div>` : ''}</div>
      </li>`,
    )
    .join('')}</ul>`;
}

const VIEWS = {
  overview() {
    return `${pageHead('Overview', 'Everything the assistant has done recently, and everything waiting on a decision.')}
      ${statTiles(STATE.stats)}
      <div class="cols">
        <section class="card">
          <div class="card-head"><h3>Recent activity</h3><span class="aside">last 40 events</span></div>
          <div class="card-body flush">${activityList(STATE.activity.slice(0, 40))}</div>
        </section>
        <section class="card">
          <div class="card-head"><h3>Needs attention</h3><span class="aside">${STATE.attention.length}</span></div>
          <div class="card-body flush">${attentionList(STATE.attention)}</div>
        </section>
      </div>`;
  },

  radar() {
    const rows = STATE.projects;
    const body = rows.length
      ? `<table><thead><tr>
          <th>Developer</th><th>Location</th><th class="num">MW</th><th>Timeline</th>
          <th>Power strategy</th><th class="num">Score</th><th>Source</th>
        </tr></thead><tbody>${rows
          .map(
            (p) => `<tr>
              <td><strong>${esc(p.developer || '—')}</strong></td>
              <td>${esc(p.location || '—')}</td>
              <td class="num">${p.mw ?? '—'}</td>
              <td>${esc(p.timeline || '—')}</td>
              <td class="sub">${esc(p.power || '—')}</td>
              <td class="num">${p.score ?? '—'}</td>
              <td>${p.source_url ? `<a href="${esc(p.source_url)}" target="_blank" rel="noopener">link</a>` : '—'}
                  <div class="sub">${fmtDate(p.retrieved)}</div></td>
            </tr>`,
          )
          .join('')}</tbody></table>`
      : emptyBlock('No projects captured yet', 'The 06:00 radar run writes one record per announcement, deduped on developer + location + capacity.');

    return `${pageHead('Project radar', 'US datacentre announcements, scored. Off-grid and behind-the-meter projects score highest for prime power.')}
      <section class="card"><div class="card-body flush">${body}</div></section>
      <p class="note">Dedup key: developer + location + capacity. Volatile figures are re-verified after ${STATE.freshness_days} days.</p>`;
  },

  watchlist() {
    const rows = STATE.watchlist;
    const body = rows.length
      ? `<table><thead><tr><th>Account</th><th>Segment</th><th>State</th><th class="num">MW</th><th>Status</th><th>Last reviewed</th></tr></thead>
         <tbody>${rows
           .map(
             (w) => `<tr><td><strong>${esc(w.account)}</strong></td><td>${esc(w.segment || '—')}</td>
               <td>${esc(w.state || '—')}</td><td class="num">${esc(w.mw || '—')}</td>
               <td>${esc(w.status || '—')}</td><td class="sub">${fmtDate(w.reviewed)}</td></tr>`,
           )
           .join('')}</tbody></table>`
      : emptyBlock('Watchlist is empty', 'Hermes drafts accounts from announcements; you prune them. Keep, drop or add a note in the Telegram chat.');

    return `${pageHead('Target accounts', `Accounts Hermes is tracking for Sean. Cap is ${STATE.stats.watchlist_max}.`) }
      <section class="card"><div class="card-body flush">${body}</div></section>`;
  },

  competitors() {
    const rows = STATE.competitors;
    const body = rows.length
      ? `<table><thead><tr><th>Competitor</th><th>Confirmed</th><th>Notes</th></tr></thead><tbody>${rows
          .map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td class="sub">${fmtDate(c.confirmed)}</td><td>${esc(c.notes || '—')}</td></tr>`)
          .join('')}</tbody></table>`
      : emptyBlock('No competitors confirmed', 'This list only changes when Sean confirms an addition or removal in chat — then it is versioned in git.');

    return `${pageHead('Competitive watch', 'Confirmed competitors only, with the date Sean confirmed each one. Turbine OEM backlog and lead time is the core comparison.')}
      <section class="card"><div class="card-body flush">${body}</div></section>`;
  },

  digests() {
    const rows = STATE.digests;
    const body = rows.length
      ? `<ul class="doclist">${rows
          .map(
            (d) => `<li>
              <div>
                <div class="name">${esc(d.title || d.date)}</div>
                <div class="meta">${fmtDate(d.date)}${d.excerpt ? ` · ${esc(d.excerpt)}` : ''}</div>
              </div>
              <div class="actions">
                <button class="btn small ghost" data-open-md="${esc(d.path)}" data-title="${esc(d.title || d.date)}">Read</button>
                <a class="btn small ghost" href="/api/file?path=${encodeURIComponent(d.path)}">Download</a>
              </div>
            </li>`,
          )
          .join('')}</ul>`
      : emptyBlock('No digests yet', 'The first Monday digest lands at 07:00 Orlando time and is archived here.');

    return `${pageHead('Weekly digests', 'Monday 07:00 Orlando time. New projects, watchlist changes, competitor moves, regulatory changes, accounts to prune, hours saved.')}
      <section class="card"><div class="card-body flush">${body}</div></section>`;
  },

  decks() {
    const drafts = STATE.decks.filter((d) => d.status === 'draft');
    const finals = STATE.decks.filter((d) => d.status !== 'draft');

    const row = (d) => `<li>
        <div>
          <div class="name">${esc(d.name)}</div>
          <div class="meta">${fmtDate(d.updated)} · ${fmtBytes(d.size)} ${d.status === 'draft' ? '· watermarked draft' : '· approved'}</div>
        </div>
        <div class="actions">
          <span class="badge ${d.status === 'draft' ? 'draft' : 'final'}">${d.status === 'draft' ? 'draft' : 'final'}</span>
          <button class="btn small ghost" data-open-pdf="${esc(d.path)}" data-title="${esc(d.name)}">Preview</button>
          <a class="btn small ghost" href="/api/file?path=${encodeURIComponent(d.path)}">Download</a>
          ${d.status === 'draft' && STATE.site.telegram_url ? `<a class="btn small" href="${esc(STATE.site.telegram_url)}" target="_blank" rel="noopener">Approve in chat</a>` : ''}
        </div>
      </li>`;

    return `${pageHead('Deck factory', 'Drafts are watermarked and stay drafts until Sean approves them in chat. Only approved decks are customer-facing.')}
      <section class="card">
        <div class="card-head"><h3>Awaiting approval</h3><span class="aside">${drafts.length}</span></div>
        <div class="card-body flush">${drafts.length ? `<ul class="doclist">${drafts.map(row).join('')}</ul>` : emptyBlock('No drafts waiting', 'Send Hermes a text or voice note in chat and it builds from your master template.')}</div>
      </section>
      <section class="card" style="margin-top:22px">
        <div class="card-head"><h3>Approved</h3><span class="aside">${finals.length}</span></div>
        <div class="card-body flush">${finals.length ? `<ul class="doclist">${finals.map(row).join('')}</ul>` : emptyBlock('Nothing approved yet', 'Approved decks land here, ready to send.')}</div>
      </section>`;
  },

  attendees() {
    const rows = STATE.attendees;
    const body = rows.length
      ? `<table><thead><tr><th>List</th><th class="num">Records</th><th>Uploaded</th><th></th></tr></thead><tbody>${rows
          .map(
            (a) => `<tr><td><strong>${esc(a.name)}</strong><div class="sub">${esc(a.file)}</div></td>
              <td class="num">${a.count ?? '—'}</td><td class="sub">${fmtDate(a.added)}</td>
              <td><a class="btn small ghost" href="/api/file?path=${encodeURIComponent(a.file)}">Download</a>
              ${a.report_path ? `<button class="btn small ghost" data-open-md="${esc(a.report_path)}" data-title="${esc(a.name)} ranking">Ranking</button>` : ''}</td></tr>`,
          )
          .join('')}</tbody></table>`
      : emptyBlock('No attendee lists yet', 'Drop a JSON attendee export into the workspace and the ranking appears here.');

    return `${pageHead('Attendee intelligence', 'Conference lists, ranked by decision-making authority over power, energy, facilities and site development.')}
      <section class="card"><div class="card-body flush">${body}</div></section>`;
  },
};

/* ── drawer ───────────────────────────────────────────────────────────── */
function openDrawer(title, url, download) {
  $('#viewer-title').textContent = title;
  $('#viewer-frame').src = url;
  const link = $('#viewer-download');
  link.href = download;
  $('#viewer').hidden = false;
}

$('#viewer-close').addEventListener('click', () => {
  $('#viewer').hidden = true;
  $('#viewer-frame').src = 'about:blank';
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#viewer').hidden) $('#viewer-close').click();
});

async function openMarkdown(path, title) {
  const res = await fetch(`/api/file?path=${encodeURIComponent(path)}&inline=1`);
  if (!res.ok) return;
  const text = await res.text();
  const body = `<main class="main"><div class="page-head"><div><h2>${esc(title)}</h2><p>${esc(path)}</p></div></div><article class="prose">${renderMarkdown(text)}</article></main>`;
  $('#viewer-title').textContent = title;
  const frame = $('#viewer-frame');
  frame.src = 'about:blank';
  frame.onload = () => {
    const doc = frame.contentDocument;
    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/styles.css"></head><body>${body}</body></html>`);
    doc.close();
  };
  $('#viewer-download').href = `/api/file?path=${encodeURIComponent(path)}`;
  $('#viewer').hidden = false;
  // page reads its own stylesheet from the site root
  frame.removeEventListener('load', () => {});
}

function wireActions() {
  $$('[data-open-md]').forEach((btn) =>
    btn.addEventListener('click', () => openMarkdown(btn.dataset.openMd, btn.dataset.title || 'Document')),
  );
  $$('[data-open-pdf]').forEach((btn) =>
    btn.addEventListener('click', () =>
      openDrawer(btn.dataset.title || 'Deck', `/api/file?path=${encodeURIComponent(btn.dataset.openPdf)}&inline=1`, `/api/file?path=${encodeURIComponent(btn.dataset.openPdf)}`),
    ),
  );
}

/* ── router ───────────────────────────────────────────────────────────── */
const ORDER = ['overview', 'radar', 'watchlist', 'competitors', 'digests', 'decks', 'attendees'];

function render() {
  const view = ORDER.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  $('#main').innerHTML = VIEWS[view]();
  $$('.topnav a').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  wireActions();
}

async function boot() {
  try {
    STATE = await loadState();
  } catch (err) {
    showGate(err.message);
    return;
  }
  if (!STATE) {
    showGate('');
    return;
  }

  $('#gate').hidden = true;
  $('#app').hidden = false;

  const role = STATE.viewer?.role || 'member';
  $('#role-chip').textContent = role;
  $('#role-chip').classList.toggle('admin', role === 'admin');
  $('#foot-published').textContent = `Published ${new Date(STATE.generated_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`;
  $('#foot-role').textContent = `${STATE.site.org} · ${STATE.site.owner} · signed in as ${role}`;
  $('#brand-sub').textContent = `${STATE.site.org} · ${STATE.site.owner}`;

  const tg = $('#telegram-btn');
  if (STATE.site.telegram_url) tg.href = STATE.site.telegram_url;
  else tg.hidden = true;

  render();
}

window.addEventListener('hashchange', () => STATE && render());
boot();
