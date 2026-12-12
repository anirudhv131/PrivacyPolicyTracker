#!/usr/bin/env python3
"""
PolicyWatch archive backfill.

Fills the timeline with REAL past changes by comparing old copies of every
tracked policy page saved by the Internet Archive's Wayback Machine.

For each document in data/apps.json it:
  1. asks the Wayback Machine for one saved copy per month (CDX API),
  2. downloads each copy in its original form (no Wayback toolbar),
  3. extracts the policy text the same way the daily check does,
  4. compares each month with the previous one and saves every real change
     to data/changes/ (marked "archived": true, with links to both copies).

It runs inside GitHub Actions (.github/workflows/backfill.yml). It is polite to
the Internet Archive (one request every few seconds) and stops before GitHub's
time limit, saving its progress. Run it again and it continues where it left off.

  python scripts/backfill.py --from-year 2023 --minutes 320
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
import scrape as S  # noqa: E402  (reuses the daily checker's extraction and diff code)

WAYBACK = os.environ.get("WAYBACK_BASE", "https://web.archive.org").rstrip("/")
LANG_RE = re.compile(r"<html[^>]*\blang=[\"']?([a-zA-Z-]+)", re.I)


def log(msg: str) -> None:
    print(msg, flush=True)


def list_captures(fetcher: S.Fetcher, url: str, year_from: int) -> list[tuple[str, str]]:
    """One successful HTML capture per month: [(timestamp, original_url), ...] oldest first."""
    params = [
        ("url", url), ("output", "json"), ("fl", "timestamp,original,statuscode,mimetype"),
        ("filter", "statuscode:200"), ("filter", "mimetype:text/html"),
        ("collapse", "timestamp:6"), ("from", str(year_from)),
    ]
    fetcher._wait(WAYBACK)
    for attempt in range(4):
        try:
            r = fetcher.session.get(f"{WAYBACK}/cdx/search/cdx", params=params, timeout=60)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(30 * (attempt + 1))
                continue
            if r.status_code != 200 or not r.text.strip():
                return []
            rows = r.json()
            return [(row[0], row[1]) for row in rows[1:] if len(row) >= 2]
        except (requests.RequestException, ValueError):
            time.sleep(15 * (attempt + 1))
    return []


def fetch_capture(fetcher: S.Fetcher, ts: str, original: str) -> str | None:
    fetcher._wait(WAYBACK)
    for attempt in range(4):
        try:
            r = fetcher.session.get(f"{WAYBACK}/web/{ts}id_/{original}", timeout=60)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(30 * (attempt + 1))
                continue
            if r.status_code != 200:
                return None
            return r.text
        except requests.RequestException:
            time.sleep(15 * (attempt + 1))
    return None


def usable_text(html: str) -> list[str] | None:
    """Policy paragraphs, or None if this copy looks broken, blocked, or not in English."""
    if not html:
        return None
    m = LANG_RE.search(html[:5000])
    if m and not m.group(1).lower().startswith("en"):
        return None
    if S.BLOCK_MARKERS.search(html[:20000]) and len(html) < 60000:
        return None
    paras = S.extract_paragraphs(html)
    if sum(len(p) for p in paras) < S.MIN_TEXT_CHARS:
        return None
    return paras


def ts_iso(ts: str) -> str:
    t = dt.datetime.strptime(ts[:14].ljust(14, "0"), "%Y%m%d%H%M%S")
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def run(args) -> int:
    data_dir = Path(args.data).resolve()
    apps = S.load_json(Path(args.apps).resolve(), {"apps": []})["apps"]
    index = S.load_json(data_dir / "changes.json", {"changes": []})
    progress = S.load_json(data_dir / "backfill-state.json", {"from_year": args.from_year, "docs": {}})
    if progress.get("from_year") != args.from_year:
        progress = {"from_year": args.from_year, "docs": {}}
    changes_dir = data_dir / "changes"
    changes_dir.mkdir(parents=True, exist_ok=True)
    existing_ids = {c["id"] for c in index["changes"]}

    only = set(filter(None, (args.only or "").split(",")))
    work = []
    seen_urls: dict[str, str] = {}
    for a in apps:
        if only and a["id"] not in only:
            continue
        for d in a.get("documents", []):
            if d.get("active", True) and d.get("url", "").startswith("http"):
                work.append({**d, "app_id": a["id"], "app_name": a["name"], "category": a.get("category")})

    deadline = time.monotonic() + args.minutes * 60
    fetcher = S.Fetcher(args.delay)
    cache: dict[str, list] = {}   # url -> list of (ts, original, paragraphs) for pages shared by several apps
    stats = {"docs_done": 0, "snapshots": 0, "changes": 0, "ai_changes": 0}
    total_left = sum(1 for w in work if not progress["docs"].get(S.doc_key(w["app_id"], w["type"]), {}).get("done"))
    log(f"Archive backfill from {args.from_year}: {total_left} of {len(work)} documents left to process.")

    for w in work:
        key = S.doc_key(w["app_id"], w["type"])
        if progress["docs"].get(key, {}).get("done"):
            continue
        if time.monotonic() > deadline:
            log("Time budget used up; progress saved. Run the backfill again to continue.")
            break
        log(f"- {w['app_name']} – {w['label']}")

        if w["url"] in cache:
            versions = cache[w["url"]]
        else:
            captures = list_captures(fetcher, w["url"], args.from_year)
            if args.max_snapshots and len(captures) > args.max_snapshots:
                step = len(captures) / args.max_snapshots
                captures = [captures[int(i * step)] for i in range(args.max_snapshots)]
            versions = []
            for ts, original in captures:
                if time.monotonic() > deadline:
                    break
                paras = usable_text(fetch_capture(fetcher, ts, original) or "")
                stats["snapshots"] += 1
                if paras:
                    versions.append((ts, original, paras))
            else:
                cache[w["url"]] = versions
            if time.monotonic() > deadline:
                log("Time budget used up mid-document; it will be redone next run.")
                break

        found = 0
        prev = None
        for ts, original, paras in versions:
            if prev is None:
                prev = (ts, original, paras)
                continue
            p_ts, p_orig, p_paras = prev
            if paras == p_paras:
                prev = (ts, original, paras)
                continue
            old_chars, new_chars = sum(map(len, p_paras)), sum(map(len, paras))
            if new_chars < old_chars * S.SHRINK_GUARD or old_chars < new_chars * S.SHRINK_GUARD:
                # Looks like a different page or a broken capture, not a policy edit.
                prev = (ts, original, paras)
                continue
            blocks = S.diff_paragraphs(p_paras, paras)
            info = S.analyze(blocks)
            if not info["ai_related"] and not args.include_non_ai:
                # Only AI / model-training changes go on the timeline.
                prev = (ts, original, paras)
                continue
            cid = f"a-{ts[:8]}-{key}".replace("_", "-")
            if cid not in existing_ids:
                record = {
                    "id": cid, "app_id": w["app_id"], "app_name": w["app_name"], "category": w.get("category"),
                    "doc_type": w["type"], "doc_label": w["label"], "url": w["url"],
                    "detected_at": ts_iso(ts), "previous_check": ts_iso(p_ts)[:10],
                    "wayback_url": f"https://web.archive.org/web/{ts}/{original}",
                    "previous_wayback_url": f"https://web.archive.org/web/{p_ts}/{p_orig}",
                    "archived": True, "reviewed": False, "reviewer_note": "", **info,
                }
                S.save_json(changes_dir / f"{cid}.json", {**record, "blocks": blocks})
                index["changes"].append(record)
                existing_ids.add(cid)
                found += 1
                stats["changes"] += 1
                if info["ai_related"]:
                    stats["ai_changes"] += 1
            prev = (ts, original, paras)

        progress["docs"][key] = {"done": True, "versions": len(versions), "changes": found,
                                 "finished": S.iso(S.now_utc())}
        stats["docs_done"] += 1
        log(f"    {len(versions)} usable archived copies, {found} AI-related changes found")
        # Save as we go so a cancelled run loses at most one document.
        index["changes"].sort(key=lambda c: c["detected_at"], reverse=True)
        S.save_json(data_dir / "changes.json", index)
        S.save_json(data_dir / "backfill-state.json", progress)

    fetcher.close()
    remaining = sum(1 for w in work if not progress["docs"].get(S.doc_key(w["app_id"], w["type"]), {}).get("done"))
    progress["last_run"] = {**stats, "remaining": remaining, "finished": S.iso(S.now_utc())}
    index["changes"].sort(key=lambda c: c["detected_at"], reverse=True)
    S.save_json(data_dir / "changes.json", index)
    S.save_json(data_dir / "backfill-state.json", progress)
    log(f"\nDone for now: {stats['docs_done']} documents processed, {stats['snapshots']} archived copies read, "
        f"{stats['changes']} AI-related changes found. "
        f"{remaining} documents left" + (" — run the backfill again to continue." if remaining else ". Backfill complete!"))
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--apps", default=str(S.ROOT / "data" / "apps.json"))
    p.add_argument("--data", default=str(S.ROOT / "data"))
    p.add_argument("--from-year", type=int, default=2023)
    p.add_argument("--minutes", type=float, default=320, help="stop after this many minutes and save progress")
    p.add_argument("--delay", type=float, default=3.0, help="seconds between requests to the Internet Archive")
    p.add_argument("--max-snapshots", type=int, default=0, help="limit archived copies per page (0 = one per month)")
    p.add_argument("--only", help="comma-separated app ids")
    p.add_argument("--include-non-ai", action="store_true", help="also save changes with no AI wording")
    return run(p.parse_args())


if __name__ == "__main__":
    sys.exit(main())
