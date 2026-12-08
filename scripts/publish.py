#!/usr/bin/env python3
"""Build the dashboard data bundle from the Research Assistant workspace.

Reads the workspace (radar records, watchlist, competitors, digests, decks, attendees) and
writes site-data/dashboard.json plus a copy of every document the site serves. Nothing here
touches git: publish.py prepares data, then you commit (code only) and deploy (code + data).

    ./scripts/publish.py                      # default workspace ~/ResearchAssistant
    ./scripts/publish.py --workspace PATH     # another workspace
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import shutil
from pathlib import Path

DEFAULT_WORKSPACE = Path.home() / "ResearchAssistant"
REPO = Path(__file__).resolve().parents[1]
OUT = REPO / "site-data"
DOC_DIRS = {"decks/drafts", "decks/final", "digest", "attendees"}
VENDOR_DEFAULT = "https://t.me/hermes_vrya4uhpb6x25tnz_bot"


# ── small readers ─────────────────────────────────────────────────────────────
def read_text(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def yaml_scalar(text: str, key: str) -> str | None:
    match = re.search(rf"^\s*{re.escape(key)}\s*:\s*(.+?)\s*$", text, re.MULTILINE)
    if not match:
        return None
    return match.group(1).split("#")[0].strip().strip("\"'")


def yaml_int(text: str, key: str, default: int) -> int:
    value = yaml_scalar(text, key)
    try:
        return int(str(value))
    except (TypeError, ValueError):
        return default


def md_table_rows(text: str) -> list[list[str]]:
    rows: list[list[str]] = []
    for line in text.splitlines():
        line = line.strip()
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip("|").split("|")]
        if not cells or all(set(c) <= set("-: ") for c in cells):
            continue  # separator row
        rows.append(cells)
    return rows[1:] if rows else []  # drop header


def clean(value: str) -> str:
    return re.sub(r"[*_`]", "", value or "").strip()


def iso_date(value: str | None, fallback: dt.date | None = None) -> str:
    if value:
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%Y-%m-%dT%H:%M:%S%z"):
            try:
                return dt.datetime.strptime(value[:len(fmt) + 6], fmt).date().isoformat()
            except ValueError:
                continue
    return (fallback or dt.date.today()).isoformat()


def emit(src: Path, rel: str, files: list[dict], kind: str | None = None) -> None:
    """Copy a workspace document into the bundle and register it as servable."""
    target = OUT / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, target)
    files.append({"path": rel, "type": kind or src.suffix.lstrip(".").lower()})


def mtime_date(path: Path) -> str:
    return dt.date.fromtimestamp(path.stat().st_mtime).isoformat()


def pick(record: dict, *names, default=None):
    for name in names:
        for key, value in record.items():
            if key.lower().replace(" ", "_") == name:
                return value
    return default


# ── collectors ────────────────────────────────────────────────────────────────
def collect_projects(workspace: Path) -> list[dict]:
    projects = []
    radar = workspace / "radar"
    if not radar.is_dir():
        return projects
    for path in sorted(radar.glob("*.json")):
        try:
            record = json.loads(read_text(path))
        except json.JSONDecodeError:
            continue
        if not isinstance(record, dict):
            continue
        capacity = pick(record, "capacity_mw", "mw", "capacity")
        try:
            mw = float(str(capacity).lower().replace("mw", "").strip())
            mw = int(mw) if mw.is_integer() else mw
        except (TypeError, ValueError):
            mw = None
        source = pick(record, "source_url", "source", "url")
        projects.append(
            {
                "developer": clean(str(pick(record, "developer", "company", default=""))) or path.stem,
                "location": clean(str(pick(record, "location", "site", "state", default=""))),
                "mw": mw,
                "timeline": clean(str(pick(record, "timeline", "cod", "target_date", default=""))),
                "power": clean(str(pick(record, "power_strategy", "power", "generation", default=""))),
                "score": pick(record, "score"),
                "source_url": str(source) if source else "",
                "retrieved": iso_date(str(pick(record, "retrieved", "retrieval_date", "date", default="")), dt.date.fromtimestamp(path.stat().st_mtime)),
                "added": iso_date(str(pick(record, "added", "collected", default="")), dt.date.fromtimestamp(path.stat().st_mtime)),
            }
        )
    projects.sort(key=lambda p: (p["added"], p["score"] or 0), reverse=True)
    return projects


def collect_watchlist(workspace: Path) -> list[dict]:
    rows = md_table_rows(read_text(workspace / "watchlist.md"))
    out = []
    for cells in rows:
        cells += [""] * (6 - len(cells))
        if not clean(cells[0]):
            continue
        out.append(
            {
                "account": clean(cells[0]),
                "segment": clean(cells[1]),
                "state": clean(cells[2]),
                "mw": clean(cells[3]),
                "status": clean(cells[4]),
                "reviewed": iso_date(cells[5], None) if cells[5] else "",
            }
        )
    return out


def collect_competitors(workspace: Path) -> list[dict]:
    rows = md_table_rows(read_text(workspace / "competitors.md"))
    out = []
    for cells in rows:
        cells += [""] * (3 - len(cells))
        if not clean(cells[0]):
            continue
        out.append(
            {
                "name": clean(cells[0]),
                "confirmed": iso_date(cells[1], None) if cells[1] else "",
                "notes": clean(cells[2]),
            }
        )
    return out


def collect_digests(workspace: Path, files: list[dict]) -> list[dict]:
    digest_dir = workspace / "digest"
    out = []
    if not digest_dir.is_dir():
        return out
    for path in sorted(digest_dir.glob("*.md"), reverse=True):
        text = read_text(path)
        match = re.match(r"(\d{4}-\d{2}-\d{2})", path.stem)
        date = match.group(1) if match else mtime_date(path)
        # first meaningful line after the title becomes the summary line
        excerpt = ""
        for line in text.splitlines():
            line = clean(line)
            if line and not line.startswith("#"):
                excerpt = line[:160]
                break
        rel = f"digest/{path.name}"
        emit(path, rel, files, "md")
        out.append({"date": date, "title": f"Weekly digest — {date}", "path": rel, "excerpt": excerpt})
    return out


def collect_decks(workspace: Path, files: list[dict]) -> list[dict]:
    out = []
    for folder, status in (("decks/drafts", "draft"), ("decks/final", "final")):
        directory = workspace / folder
        if not directory.is_dir():
            continue
        for path in sorted(directory.iterdir(), reverse=True):
            if not path.is_file() or path.name.startswith("."):
                continue
            rel = f"{folder}/{path.name}"
            emit(path, rel, files)
            out.append(
                {
                    "name": path.stem.replace("_", " "),
                    "status": status,
                    "updated": mtime_date(path),
                    "path": rel,
                    "size": path.stat().st_size,
                }
            )
    out.sort(key=lambda d: d["updated"], reverse=True)
    return out


def collect_attendees(workspace: Path, files: list[dict]) -> list[dict]:
    out = []
    directory = workspace / "attendees"
    if not directory.is_dir():
        return out
    for path in sorted(directory.glob("*.json")):
        count = None
        try:
            payload = json.loads(read_text(path))
            if isinstance(payload, list):
                count = len(payload)
            elif isinstance(payload, dict):
                for key in ("attendees", "records", "people", "data"):
                    if isinstance(payload.get(key), list):
                        count = len(payload[key])
                        break
        except json.JSONDecodeError:
            pass
        rel = f"attendees/{path.name}"
        emit(path, rel, files, "json")
        report = directory / f"{path.stem}-ranking.md"
        report_path = None
        if report.exists():
            report_rel = f"attendees/{report.name}"
            emit(report, report_rel, files, "md")
            report_path = report_rel
        out.append(
            {
                "file": rel,
                "name": path.stem.replace("_", " ").replace("-", " "),
                "count": count,
                "added": mtime_date(path),
                "report_path": report_path,
            }
        )
    return out


# ── assembly ──────────────────────────────────────────────────────────────────
def build(workspace: Path) -> dict:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    policy = read_text(workspace / "config" / "policy.yaml")
    site_cfg = read_text(workspace / "config" / "site.yaml")
    watchlist_max = yaml_int(policy, "watchlist_max", 100)
    freshness_days = yaml_int(policy, "volatile_numbers_days", 30)
    telegram_url = yaml_scalar(site_cfg, "telegram_invite_url") or VENDOR_DEFAULT

    files: list[dict] = []
    projects = collect_projects(workspace)
    watchlist = collect_watchlist(workspace)
    competitors = collect_competitors(workspace)
    digests = collect_digests(workspace, files)
    decks = collect_decks(workspace, files)
    attendees = collect_attendees(workspace, files)

    activity = []
    for p in projects:
        detail = " · ".join(x for x in [f"{p['mw']} MW" if p["mw"] else "", p["timeline"], p["power"]] if x)
        activity.append({"date": p["added"], "kind": "radar", "title": f"{p['developer']}{' — ' + p['location'] if p['location'] else ''}", "detail": detail})
    for d in digests:
        activity.append({"date": d["date"], "kind": "digest", "title": d["title"], "detail": d["excerpt"]})
    for d in decks:
        activity.append({"date": d["updated"], "kind": "deck", "title": f"{'Draft' if d['status'] == 'draft' else 'Approved'}: {d['name']}", "detail": ""})
    for c in competitors:
        activity.append({"date": c["confirmed"] or "", "kind": "competitor", "title": f"Competitor confirmed: {c['name']}", "detail": c["notes"]})
    for a in attendees:
        activity.append({"date": a["added"], "kind": "attendee", "title": f"Attendee list: {a['name']}", "detail": f"{a['count']} records" if a["count"] is not None else ""})
    activity = [a for a in activity if a["date"]]
    activity.sort(key=lambda a: a["date"], reverse=True)

    cutoff = (dt.date.today() - dt.timedelta(days=freshness_days)).isoformat()
    attention = []
    for d in decks:
        if d["status"] == "draft":
            attention.append({"tag": "deck", "title": f"Draft awaiting approval: {d['name']}", "detail": "Approve in the Telegram group, then it renders final."})
    stale = [p for p in projects if p["retrieved"] and p["retrieved"] < cutoff]
    if stale:
        attention.append({"tag": "radar", "title": f"{len(stale)} project{'s' if len(stale) > 1 else ''} with figures older than {freshness_days} days", "detail": "Backlog, lead-time and MW numbers need re-verification."})
    proposed = [w for w in watchlist if "propos" in w["status"].lower()]
    if proposed:
        attention.append({"tag": "list", "title": f"{len(proposed)} proposed account{'s' if len(proposed) > 1 else ''} to keep or drop", "detail": "Reply in chat with the numbers you want to keep."})

    published = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()

    dashboard = {
        "generated_at": published,
        "site": {
            "owner": "Sean Hughes",
            "org": "Wartsila USA",
            "telegram_url": telegram_url,
        },
        "stats": {
            "projects": len(projects),
            "watchlist": len(watchlist),
            "watchlist_max": watchlist_max,
            "competitors": len(competitors),
            "digests": len(digests),
            "drafts": sum(1 for d in decks if d["status"] == "draft"),
            "finals": sum(1 for d in decks if d["status"] != "draft"),
            "attendees": len(attendees),
            "last_digest": digests[0]["date"] if digests else None,
        },
        "freshness_days": freshness_days,
        "activity": activity,
        "attention": attention,
        "projects": projects,
        "watchlist": watchlist,
        "competitors": competitors,
        "digests": digests,
        "decks": decks,
        "attendees": attendees,
        "files": files,
    }

    (OUT / "dashboard.json").write_text(json.dumps(dashboard, indent=2), encoding="utf-8")
    return dashboard


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish workspace data for the dashboard.")
    parser.add_argument("--workspace", type=Path, default=DEFAULT_WORKSPACE)
    args = parser.parse_args()

    workspace = args.workspace.expanduser().resolve()
    if not workspace.is_dir():
        print(f"workspace not found: {workspace}")
        return 1

    dashboard = build(workspace)
    stats = dashboard["stats"]
    print(
        f"published → {OUT}\n"
        f"  projects {stats['projects']} · watchlist {stats['watchlist']} · competitors {stats['competitors']} · "
        f"digests {stats['digests']} · drafts {stats['drafts']} · finals {stats['finals']} · "
        f"attendees {stats['attendees']} · files {len(dashboard['files'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
