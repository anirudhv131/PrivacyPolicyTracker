#!/usr/bin/env python3
"""
PolicyWatch daily checker.

Runs inside GitHub Actions (see .github/workflows/scrape.yml). You never need
to run it on your own computer. For every document listed in data/apps.json it:

  1. fetches the page politely (robots.txt, 5+ seconds between requests to the
     same site, timeouts, retries),
  2. extracts the readable policy text and normalizes it,
  3. compares it with yesterday's copy in data/snapshots/,
  4. if it changed, saves a paragraph- and word-level diff to data/changes/,
     flags AI / model-training language and gives it a severity,
  5. writes a run summary to data/last-run.json.

Command-line options exist mainly for testing:
  python scripts/scrape.py --only slack,zoom --delay 5
"""
from __future__ import annotations

import argparse
import datetime as dt
import difflib
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
from collections import OrderedDict, deque
from pathlib import Path
from urllib import robotparser
from urllib.parse import urlparse

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent

# ---------------------------------------------------------------------------
# Settings you might want to edit
# ---------------------------------------------------------------------------

BOT_NAME = "PolicyWatchBot"
_repo = os.environ.get("GITHUB_REPOSITORY")
CONTACT = f"https://github.com/{_repo}" if _repo else "https://github.com"
USER_AGENT = (f"Mozilla/5.0 (compatible; {BOT_NAME}/1.0; +{CONTACT}) "
              "checks public privacy policies once a day")

REQUEST_TIMEOUT = 30          # seconds
MIN_DELAY_SAME_SITE = 5.0     # seconds between requests to the same domain
MIN_TEXT_CHARS = 600          # below this the page probably needs JavaScript
SHRINK_GUARD = 0.35           # new text < 35% of old length => treat as a fetch problem
MAX_PARAGRAPH_CHARS = 6000

# AI / data-training vocabulary. Each entry: (label shown on the site, regex).
# "train" only counts when it sits near a model/AI word, so "we train our staff" isn't flagged.
_TRAIN_NEAR = (r"\b(?:train\w*|retrain\w*|fine[\s-]?tun\w*)\b(?:\W+\w+){0,8}?\W+(?:models?|AI|artificial|machine|"
               r"algorithms?|systems?|LLMs?|neural)\b|\b(?:models?|AI|algorithms?|LLMs?|systems?)\b(?:\W+\w+){0,8}?\W+"
               r"(?:train\w*|retrain\w*|fine[\s-]?tun\w*)\b")
AI_TERMS = [
    ("artificial intelligence", r"artificial[\s-]+intelligence"),
    ("AI", r"\bA\.?I\.?\b(?![\s-]*(?:compliance|accessibility))"),
    ("machine learning", r"machine[\s-]+learning"),
    ("ML", r"\bML\b"),
    ("model training", _TRAIN_NEAR),
    ("models", r"\b(?:AI|ML|language|foundation|generative|machine[\s-]+learning|our|third[\s-]party)\s+models?\b"),
    ("generative AI", r"generative\s+(?:AI|artificial|models?|features?)"),
    ("large language model", r"large[\s-]+language[\s-]+models?|\bLLMs?\b"),
    ("foundation model", r"foundation[\s-]+models?"),
    ("neural network", r"neural[\s-]+networks?"),
    ("AI partners", r"(?:third[\s-]party|external|AI)\s+(?:AI\s+)?(?:partners?|providers?|collaborators?|vendors?)"),
    ("algorithm", r"\balgorithm\w*"),
    ("improve our services", r"improv\w+\s+(?:and\s+develop\w*\s+)?(?:our|the)\s+(?:services?|products?|models?|technolog\w+)"),
    ("de-identified data", r"de[\s-]?identified|anonymi[sz]ed|aggregated"),
    ("legitimate interest", r"legitimate\s+interests?"),
]
TRAINING_RE = re.compile(_TRAIN_NEAR + r"|machine[\s-]+learning|artificial[\s-]+intelligence\s+models?|\bAI\s+models?", re.I)
NEGATION_RE = re.compile(r"\b(?:not|never|no longer|won't|will not|do not|does not|don't|doesn't|neither|nor)\b", re.I)
USER_CONTENT_RE = re.compile(
    r"\b(?:your|user|users'?|customer|member|student|personal)\s+(?:content|data|information|inputs?|posts?|messages?|files?|"
    r"conversations?|chats?|submissions?|recordings?|videos?|photos?|works?)\b|\b(?:content you|information you|data you)\b", re.I)
OPTOUT_RE = re.compile(r"opt[\s-]?out|object(?:ion)?\b|withdraw\s+(?:your\s+)?consent|turn\s+off|disable", re.I)
COMPILED_TERMS = [(label, re.compile(rx, re.I if label not in ("AI", "ML") else 0)) for label, rx in AI_TERMS]
# Terms common in every privacy policy: they count only next to a training term.
WEAK_TERMS = {"algorithm", "improve our services", "de-identified data", "legitimate interest", "AI partners"}

# Lines that change on every edit but carry no meaning, removed before comparing.
NOISE_LINE_RE = re.compile(
    r"^(?:(?:last|date)\s+(?:updated|modified|revised|amended)|updated|revised|effective(?:\s+(?:date|as of|from|on))?|"
    r"version|©|copyright|\(c\)\s*\d{4})\b[^.]{0,80}$", re.I)
BLOCK_MARKERS = re.compile(
    r"captcha|are you a robot|access denied|request blocked|just a moment|checking your browser|"
    r"enable javascript and cookies|unusual traffic|cf-chl|attention required", re.I)

STRIP_TAGS = ["script", "style", "noscript", "svg", "iframe", "form", "button", "nav", "footer",
              "header", "aside", "template", "select", "input", "picture", "video", "audio", "canvas"]
STRIP_ATTR_RE = re.compile(r"cookie|consent|gdpr-banner|onetrust|banner|breadcrumb|skip-link|site-nav|"
                           r"navbar|menu|footer|header|newsletter|share|social|modal|popup|toast", re.I)
BLOCK_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "td", "th", "dt", "dd", "blockquote", "pre", "summary", "caption"]


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def now_utc() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def iso(t: dt.datetime) -> str:
    return t.isoformat().replace("+00:00", "Z")


def load_json(path: Path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default
    except json.JSONDecodeError as e:
        sys.exit(f"ERROR: {path} is not valid JSON ({e}). Fix the file on GitHub and run again.")


def save_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    tmp.replace(path)


def doc_key(app_id: str, doc_type: str) -> str:
    return f"{app_id}__{doc_type}"


def log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------------------
# Text extraction & normalization
# ---------------------------------------------------------------------------

def normalize_line(s: str) -> str:
    s = unicodedata.normalize("NFKC", s)
    s = (s.replace("‘", "'").replace("’", "'").replace("“", '"').replace("”", '"')
          .replace("–", "-").replace("—", "-").replace(" ", " ").replace("​", ""))
    s = re.sub(r"\s+", " ", s).strip()
    return s


def extract_paragraphs(html: str) -> list[str]:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(STRIP_TAGS):
        tag.decompose()
    for el in soup.find_all(True):
        if el.attrs is None:
            continue
        ident = " ".join([el.get("id") or "", " ".join(el.get("class") or []), el.get("role") or "",
                          el.get("aria-label") or ""])
        if ident.strip() and STRIP_ATTR_RE.search(ident) and el.name not in ("html", "body", "main", "article"):
            # Only remove small chrome blocks, never the whole document body.
            if len(el.get_text(" ", strip=True)) < 2500:
                el.decompose()
    root = (soup.find("main") or soup.find("article") or soup.find(attrs={"role": "main"}) or soup.body or soup)

    paragraphs: list[str] = []
    for el in root.find_all(BLOCK_TAGS):
        # Skip containers whose text is already captured by a nested block (e.g. <li><p>..</p></li>)
        if el.find(BLOCK_TAGS):
            continue
        text = normalize_line(el.get_text(" ", strip=True))
        if text:
            paragraphs.append(text)
    if sum(len(p) for p in paragraphs) < MIN_TEXT_CHARS:
        # Fallback: pages built from <div>s only.
        raw = root.get_text("\n", strip=True)
        paragraphs = [normalize_line(x) for x in raw.split("\n")]

    cleaned: list[str] = []
    for p in paragraphs:
        if not p or len(p) < 2:
            continue
        if NOISE_LINE_RE.match(p):
            continue
        p = p[:MAX_PARAGRAPH_CHARS]
        if cleaned and cleaned[-1] == p:
            continue
        cleaned.append(p)
    return cleaned


def text_hash(paragraphs: list[str]) -> str:
    return hashlib.sha256("\n".join(paragraphs).encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# Polite fetching
# ---------------------------------------------------------------------------

class Fetcher:
    def __init__(self, delay: float):
        self.delay = delay
        self.session = requests.Session()
        self.session.headers.update({
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
            "Accept-Language": "en-US,en;q=0.8",
        })
        self.last_hit: dict[str, float] = {}
        self.robots: dict[str, robotparser.RobotFileParser | None] = {}
        self._browser = None
        self._playwright = None

    def _wait(self, host: str) -> None:
        last = self.last_hit.get(host)
        if last is not None:
            gap = time.monotonic() - last
            if gap < self.delay:
                time.sleep(self.delay - gap)
        self.last_hit[host] = time.monotonic()

    def allowed(self, url: str) -> bool:
        parts = urlparse(url)
        base = f"{parts.scheme}://{parts.netloc}"
        if base not in self.robots:
            rp = robotparser.RobotFileParser()
            try:
                self._wait(parts.netloc)
                r = self.session.get(base + "/robots.txt", timeout=REQUEST_TIMEOUT)
                if r.status_code >= 400:
                    rp = None            # no robots.txt => everything allowed
                else:
                    rp.parse(r.text.splitlines())
            except requests.RequestException:
                rp = None
            self.robots[base] = rp
        rp = self.robots[base]
        return True if rp is None else rp.can_fetch(BOT_NAME, url)

    def get(self, url: str) -> requests.Response:
        host = urlparse(url).netloc
        last_err: Exception | None = None
        for attempt in range(3):
            self._wait(host)
            try:
                r = self.session.get(url, timeout=REQUEST_TIMEOUT, allow_redirects=True)
                if r.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                    time.sleep((attempt + 1) * 10)
                    continue
                return r
            except requests.RequestException as e:
                last_err = e
                time.sleep((attempt + 1) * 5)
        raise last_err or RuntimeError("request failed")

    def render(self, url: str) -> str | None:
        """Render a JavaScript-built page with a headless browser, if installed.
        Never used to get past CAPTCHAs or bot checks."""
        try:
            if self._browser is None:
                from playwright.sync_api import sync_playwright  # type: ignore
                self._playwright = sync_playwright().start()
                self._browser = self._playwright.chromium.launch()
            page = self._browser.new_page(user_agent=USER_AGENT)
            self._wait(urlparse(url).netloc)
            page.goto(url, wait_until="networkidle", timeout=REQUEST_TIMEOUT * 1000)
            html = page.content()
            page.close()
            return html
        except Exception as e:  # playwright missing or page failed
            log(f"    (browser render unavailable: {type(e).__name__})")
            return None

    def close(self) -> None:
        try:
            if self._browser:
                self._browser.close()
            if self._playwright:
                self._playwright.stop()
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Diffing
# ---------------------------------------------------------------------------

TOKEN_RE = re.compile(r"\s+|[\w'-]+|[^\w\s]")


def word_diff(before: str, after: str) -> list[list[str]]:
    a, b = TOKEN_RE.findall(before), TOKEN_RE.findall(after)
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    out: list[list[str]] = []

    def push(op: str, text: str):
        if not text:
            return
        if out and out[-1][0] == op:
            out[-1][1] += text
        else:
            out.append([op, text])

    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            push("=", "".join(a[i1:i2]))
        else:
            push("-", "".join(a[i1:i2]))
            push("+", "".join(b[j1:j2]))
    return out


def similarity(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def diff_paragraphs(old: list[str], new: list[str], context: int = 1) -> list[dict]:
    """Returns blocks: {kind: same|add|remove|change|gap, before, after, words}."""
    sm = difflib.SequenceMatcher(None, old, new, autojunk=False)
    raw: list[dict] = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                raw.append({"kind": "same", "before": old[i1 + k], "after": new[j1 + k]})
        elif tag == "delete":
            raw.extend({"kind": "remove", "before": p} for p in old[i1:i2])
        elif tag == "insert":
            raw.extend({"kind": "add", "after": p} for p in new[j1:j2])
        else:  # replace: pair up similar paragraphs in order
            olds, news = old[i1:i2], new[j1:j2]
            oi = 0
            for nj, np_ in enumerate(news):
                best, best_k = 0.0, None
                for k in range(oi, min(len(olds), oi + 6)):
                    s = similarity(olds[k], np_)
                    if s > best:
                        best, best_k = s, k
                if best_k is not None and best >= 0.45:
                    for k in range(oi, best_k):
                        raw.append({"kind": "remove", "before": olds[k]})
                    raw.append({"kind": "change", "before": olds[best_k], "after": np_,
                                "words": word_diff(olds[best_k], np_)})
                    oi = best_k + 1
                else:
                    raw.append({"kind": "add", "after": np_})
            for k in range(oi, len(olds)):
                raw.append({"kind": "remove", "before": olds[k]})

    # keep only `context` unchanged paragraphs around changes
    changed_idx = [i for i, b in enumerate(raw) if b["kind"] != "same"]
    keep = set()
    for i in changed_idx:
        keep.update(range(max(0, i - context), min(len(raw), i + context + 1)))
    blocks: list[dict] = []
    last = -1
    for i in sorted(keep):
        if last != -1 and i != last + 1:
            blocks.append({"kind": "gap"})
        b = raw[i]
        if b["kind"] == "same":
            blocks.append({"kind": "same", "text": b["after"]})
        else:
            blocks.append(b)
        last = i
    return blocks


def find_terms(text: str) -> list[str]:
    found = [label for label, rx in COMPILED_TERMS if rx.search(text)]
    strong = [t for t in found if t not in WEAK_TERMS]
    if not strong:
        return []
    return found


def analyze(blocks: list[dict]) -> dict:
    """Severity, flagged terms and a plain summary for a set of diff blocks."""
    added = [b for b in blocks if b["kind"] == "add"]
    removed = [b for b in blocks if b["kind"] == "remove"]
    changed = [b for b in blocks if b["kind"] == "change"]

    new_terms: set[str] = set()
    gone_terms: set[str] = set()
    high = False
    removed_promise = False
    optout_mentioned = False
    excerpt = None
    for b in blocks:
        if b["kind"] in ("add", "change"):
            after_t = set(find_terms(b["after"]))
            before_t = set(find_terms(b.get("before", ""))) if b["kind"] == "change" else set()
            if b["kind"] == "change":
                inserted = " ".join(t for op, t in b["words"] if op == "+")
                deleted = " ".join(t for op, t in b["words"] if op == "-")
                if (NEGATION_RE.search(deleted) and TRAINING_RE.search(b.get("before", ""))
                        and not NEGATION_RE.search(inserted)):
                    removed_promise = True
                # Any edit inside a paragraph that talks about AI is worth a look,
                # even when no new AI words appear (e.g. "never" was deleted).
                hit = after_t | before_t
            else:
                hit = after_t
            b["ai_terms"] = sorted(hit)
            if hit:
                new_terms |= hit
                txt = b["after"]
                if TRAINING_RE.search(txt) and USER_CONTENT_RE.search(txt):
                    high = True
                if OPTOUT_RE.search(txt):
                    optout_mentioned = True
                if excerpt is None:
                    excerpt = txt
        elif b["kind"] == "remove":
            t = set(find_terms(b["before"]))
            b["ai_terms"] = sorted(t)
            if t and NEGATION_RE.search(b["before"]) and TRAINING_RE.search(b["before"]):
                removed_promise = True
            gone_terms |= t
            if t and excerpt is None:
                excerpt = b["before"]

    ai_related = bool(new_terms or gone_terms or removed_promise)
    if removed_promise:
        high = True
    if high:
        severity = "High"
    elif new_terms:
        severity = "Medium"
    elif gone_terms:
        severity = "Low"
    else:
        severity = "Info"

    if removed_promise:
        direction = "removes a promise about AI training"
    elif new_terms and not gone_terms:
        direction = "adds AI language"
    elif gone_terms and not new_terms:
        direction = "removes AI language"
    elif new_terms:
        direction = "rewrites AI language"
    else:
        direction = "no AI language"

    def n_par(n):
        return f"{n} paragraph{'s' if n != 1 else ''}"
    parts = []
    if added:
        parts.append(f"{n_par(len(added))} added")
    if changed:
        parts.append(f"{n_par(len(changed))} edited")
    if removed:
        parts.append(f"{n_par(len(removed))} removed")
    summary = ", ".join(parts).capitalize() + "."
    if new_terms:
        summary += " Changed wording mentions " + ", ".join(f"“{t}”" for t in sorted(new_terms)[:5]) + "."
    elif gone_terms:
        summary += " Wording that mentioned " + ", ".join(f"“{t}”" for t in sorted(gone_terms)[:5]) + " was removed."
    if removed_promise:
        summary += " A sentence that limited AI training appears to have been removed or weakened."
    elif high:
        summary += " It appears to cover training on user content."
    if excerpt and len(excerpt) > 320:
        excerpt = excerpt[:317].rsplit(" ", 1)[0] + "…"
    return {
        "ai_related": ai_related, "severity": severity, "direction": direction,
        "ai_terms": sorted(new_terms | gone_terms), "summary": summary,
        "excerpt": excerpt, "mentions_opt_out": optout_mentioned, "removed_promise": removed_promise,
        "stats": {"added": len(added), "removed": len(removed), "edited": len(changed)},
    }


# ---------------------------------------------------------------------------
# Main run
# ---------------------------------------------------------------------------

def round_robin(items: list[dict]) -> list[dict]:
    """Interleave documents by domain so we rarely wait on the same site."""
    buckets: "OrderedDict[str, deque]" = OrderedDict()
    for it in items:
        buckets.setdefault(urlparse(it["url"]).netloc, deque()).append(it)
    out = []
    while buckets:
        for host in list(buckets):
            out.append(buckets[host].popleft())
            if not buckets[host]:
                del buckets[host]
    return out


def wayback_save(fetcher: Fetcher, url: str) -> None:
    try:
        fetcher._wait("web.archive.org")
        fetcher.session.get("https://web.archive.org/save/" + url, timeout=40)
    except requests.RequestException:
        pass


def fetch_text(fetcher: "Fetcher", url: str, args) -> dict:
    """Fetch one URL and return {"paragraphs": [...]} or {"problem": (status, detail)}."""
    out: dict = {}
    try:
        if not fetcher.allowed(url):
            return {"problem": ("robots_blocked", "This site's robots.txt asks bots not to fetch this page. Skipped.")}
        r = fetcher.get(url)
    except Exception as e:
        return {"problem": ("fetch_error", f"{type(e).__name__}: {str(e)[:160]}")}
    out["http_status"] = r.status_code
    out["final_url"] = r.url
    if r.status_code >= 400:
        out["problem"] = ("http_error", f"The page returned HTTP {r.status_code}. The URL may have moved; check it in apps.json.")
        return out
    ctype = r.headers.get("content-type", "")
    if "html" not in ctype and "text" not in ctype:
        out["problem"] = ("not_html", f"The URL returned '{ctype or 'unknown'}', not a web page (PDFs aren't supported yet).")
        return out
    html = r.text
    if BLOCK_MARKERS.search(html[:20000]) and len(html) < 60000:
        out["problem"] = ("bot_check", "The site showed a bot check or 'access denied' page. Skipped, not bypassed.")
        return out
    paragraphs = extract_paragraphs(html)
    if sum(len(p) for p in paragraphs) < MIN_TEXT_CHARS and not args.no_browser:
        rendered = fetcher.render(url)
        if rendered and not BLOCK_MARKERS.search(rendered[:20000]):
            paragraphs = extract_paragraphs(rendered)
            out["rendered"] = True
    chars = sum(len(p) for p in paragraphs)
    if chars < MIN_TEXT_CHARS:
        out["problem"] = ("too_short", f"Only {chars} characters of text found; the page may need JavaScript or have moved.")
        return out
    out["paragraphs"] = paragraphs
    return out


def run(args) -> int:
    data_dir = Path(args.data).resolve()
    apps_doc = load_json(Path(args.apps).resolve(), None)
    if not apps_doc or "apps" not in apps_doc:
        sys.exit("ERROR: apps.json is missing or has no \"apps\" list.")
    apps = apps_doc["apps"]
    site = load_json(data_dir / "site.json", {})
    state = load_json(data_dir / "state.json", {})
    index = load_json(data_dir / "changes.json", {"changes": []})
    snap_dir = data_dir / "snapshots"
    changes_dir = data_dir / "changes"
    snap_dir.mkdir(parents=True, exist_ok=True)
    changes_dir.mkdir(parents=True, exist_ok=True)

    started = now_utc()
    today = started.date().isoformat()

    # First real run: clear the sample changes that ship with the site.
    if any(c.get("example") for c in index["changes"]):
        for c in index["changes"]:
            if c.get("example"):
                (changes_dir / f"{c['id']}.json").unlink(missing_ok=True)
        index["changes"] = [c for c in index["changes"] if not c.get("example")]
        log("Removed example changes.")
    if not site.get("launch_date"):
        site["launch_date"] = today
        log(f"Tracking starts today ({today}).")

    only = set(filter(None, (args.only or "").split(",")))
    work = []
    for a in apps:
        if only and a["id"] not in only:
            continue
        for d in a.get("documents", []):
            if d.get("active", True) and d.get("url", "").startswith("http"):
                work.append({**d, "app_id": a["id"], "app_name": a["name"], "category": a.get("category")})
    work = round_robin(work)
    if args.limit:
        work = work[: args.limit]

    fetcher = Fetcher(args.delay)
    url_cache: dict[str, dict] = {}   # several apps can share one policy page
    archived: set[str] = set()
    summary = {"started": iso(started), "checked": 0, "unchanged": 0, "changed": 0, "ai_flagged": 0,
               "baseline": 0, "problems": []}
    log(f"Checking {len(work)} documents from {len(set(w['app_id'] for w in work))} apps…")

    for n, w in enumerate(work, 1):
        key = doc_key(w["app_id"], w["type"])
        st = state.get(key, {})
        st.update({"app_id": w["app_id"], "type": w["type"], "url": w["url"], "last_checked": iso(now_utc())})
        log(f"[{n}/{len(work)}] {w['app_name']} – {w['label']}")

        def problem(status: str, detail: str):
            st["status"] = status
            st["detail"] = detail
            st["consecutive_failures"] = st.get("consecutive_failures", 0) + 1
            summary["problems"].append({"app_id": w["app_id"], "app_name": w["app_name"], "doc": w["label"],
                                        "url": w["url"], "status": status, "detail": detail})
            log(f"    ! {status}: {detail}")

        summary["checked"] += 1
        if w["url"] not in url_cache:
            url_cache[w["url"]] = fetch_text(fetcher, w["url"], args)
        res = url_cache[w["url"]]
        for k in ("http_status", "final_url", "rendered"):
            if k in res:
                st[k] = res[k]
        if res.get("problem"):
            problem(*res["problem"])
            state[key] = st
            continue
        paragraphs = res["paragraphs"]
        chars = sum(len(p) for p in paragraphs)

        new_hash = text_hash(paragraphs)
        snap_path = snap_dir / f"{key}.txt"
        old_paragraphs = snap_path.read_text(encoding="utf-8").split("\n") if snap_path.exists() else None

        if old_paragraphs is None:
            snap_path.write_text("\n".join(paragraphs), encoding="utf-8")
            st.update({"status": "baseline", "detail": "First copy saved. Future changes will be compared to it.",
                       "hash": new_hash, "chars": chars, "first_seen": today, "consecutive_failures": 0})
            summary["baseline"] += 1
            state[key] = st
            log("    baseline saved")
            continue

        old_chars = sum(len(p) for p in old_paragraphs)
        if new_hash == st.get("hash") or old_paragraphs == paragraphs:
            st.update({"status": "ok", "detail": "No change.", "hash": new_hash, "chars": chars,
                       "consecutive_failures": 0})
            summary["unchanged"] += 1
            state[key] = st
            continue

        if old_chars and chars < old_chars * SHRINK_GUARD:
            problem("suspicious_shrink",
                    f"Text shrank from {old_chars} to {chars} characters, which looks like a broken fetch. "
                    "Kept the old copy; if the page really got shorter, delete its snapshot file to reset.")
            state[key] = st
            continue

        blocks = diff_paragraphs(old_paragraphs, paragraphs)
        info = analyze(blocks)
        stamp = now_utc()
        change_id = f"{today}-{key}".replace("_", "-")
        suffix = 2
        while (changes_dir / f"{change_id}.json").exists():
            change_id = f"{today}-{key}-{suffix}".replace("_", "-")
            suffix += 1

        record = {
            "id": change_id, "app_id": w["app_id"], "app_name": w["app_name"], "category": w.get("category"),
            "doc_type": w["type"], "doc_label": w["label"], "url": w["url"],
            "detected_at": iso(stamp), "previous_check": st.get("last_ok") or st.get("first_seen"),
            "wayback_url": f"https://web.archive.org/web/{stamp.strftime('%Y%m%d%H%M%S')}/{w['url']}",
            "reviewed": False, "reviewer_note": "", **info,
        }
        save_json(changes_dir / f"{change_id}.json", {**record, "blocks": blocks})
        index["changes"].insert(0, record)
        snap_path.write_text("\n".join(paragraphs), encoding="utf-8")
        st.update({"status": "changed", "detail": info["summary"], "hash": new_hash, "chars": chars,
                   "last_changed": today, "consecutive_failures": 0})
        summary["changed"] += 1
        if info["ai_related"]:
            summary["ai_flagged"] += 1
        log(f"    CHANGED ({info['severity']}): {info['summary']}")
        if not args.no_wayback and w["url"] not in archived:
            archived.add(w["url"])
            wayback_save(fetcher, w["url"])
        state[key] = st

    for k, st in state.items():
        if st.get("status") in ("ok", "changed", "baseline"):
            st["last_ok"] = today

    fetcher.close()
    summary["finished"] = iso(now_utc())
    site["last_run"] = summary["finished"]
    index["changes"].sort(key=lambda c: c["detected_at"], reverse=True)
    save_json(data_dir / "changes.json", index)
    save_json(data_dir / "state.json", state)
    save_json(data_dir / "site.json", site)
    save_json(data_dir / "last-run.json", summary)
    log(f"\nDone. {summary['checked']} checked, {summary['changed']} changed "
        f"({summary['ai_flagged']} AI-related), {summary['baseline']} new baselines, "
        f"{len(summary['problems'])} problems.")
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--apps", default=str(ROOT / "data" / "apps.json"))
    p.add_argument("--data", default=str(ROOT / "data"))
    p.add_argument("--only", help="comma-separated app ids to check")
    p.add_argument("--limit", type=int, default=0, help="check at most N documents")
    p.add_argument("--delay", type=float, default=MIN_DELAY_SAME_SITE)
    p.add_argument("--no-wayback", action="store_true", help="don't ask the Wayback Machine to archive changes")
    p.add_argument("--no-browser", action="store_true", help="don't use a headless browser for JS pages")
    args = p.parse_args()
    args.delay = max(args.delay, 0.0)
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
