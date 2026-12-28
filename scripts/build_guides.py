"""Builds one plain HTML page per app ("How to opt out of AI training on X")
plus opt-out/index.html and sitemap.xml, so search engines can read every
guide without running JavaScript.

Run it after changing data/apps.json:
    python scripts/build_guides.py
It reads data/apps.json, data/settings.json and data/changes.json, and also
writes the alert feeds: feed.xml (every AI-related change) and feeds/<app>.xml.
"""
import html
import json
from datetime import date, datetime, timezone
from email.utils import format_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "opt-out"

FRICTION = {
    0: ("No opt-out needed", "The company says it doesn't train AI on your content unless you opt in."),
    1: ("One click", "A clearly labeled toggle in settings."),
    2: ("Buried setting", "A toggle exists but is hard to find or vaguely named."),
    3: ("Form or ticket", "You must fill in a web form or contact support."),
    4: ("Email or manual request", "You (or an admin) must email the company and wait."),
    5: ("No real opt-out", "No opt-out, or only for some regions or account types."),
}
CAT = {"consumer": "Consumer apps", "workplace": "Workplace apps", "edtech": "School and learning apps"}
DOC = {"privacy": "Privacy Policy", "tos": "Terms of Service", "ai": "AI / data-use policy"}

e = lambda s: html.escape(str(s or ""), quote=True)


GRADE = {0: "A", 1: "B", 2: "C", 3: "D", 4: "E", 5: "F"}
KOFI = "https://ko-fi.com/aipolicytracker"
# Same order as POPULAR in assets/app.js: well-known apps get listed first under "Apps people check next".
POPULAR = ["chatgpt", "instagram", "tiktok", "snapchat", "youtube", "google", "gmail", "facebook", "whatsapp", "reddit", "x", "discord",
           "spotify", "linkedin", "pinterest", "grammarly", "canvas", "quizlet", "duolingo", "notion", "zoom", "claude", "gemini", "meta-ai",
           "capcut", "amazon", "microsoft", "apple", "playstation", "ea", "strava", "twitch"]


def friction_html(n):
    return (f'<span class="friction" data-score="{n}"><span class="grade" data-score="{n}" aria-hidden="true">{GRADE[n]}</span>'
            f'<span class="friction__label"><span class="visually-hidden">Grade {GRADE[n]}: </span>{e(FRICTION[n][0])}</span></span>')


def verdict(app, n):
    name, co = app["name"], app["company"]
    return {
        0: f"{co} says it doesn't train AI on your {name} content, so there's nothing to turn off.",
        1: f"{name} has a clear opt-out setting. It takes about a minute.",
        2: f"{name} has an opt-out setting, but it's easy to miss.",
        3: f"You can opt out of {name}, but you'll need to fill in a form or contact support.",
        4: f"Opting out of {name} takes an email or a manual request.",
        5: f"There's no real way to opt out of AI training on {name}.",
    }[n]


def clip(s, n=158):
    s = " ".join(s.split())
    return s if len(s) <= n else s[: n - 1].rsplit(" ", 1)[0] + "…"


def head(title, desc, canonical, root, page, gc):
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{e(canonical)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="AI Privacy Policy Tracker">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{e(canonical)}">
<meta name="twitter:card" content="summary">
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="icon" href="{root}assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{root}assets/style.css">
<script>
  document.documentElement.classList.add("js");
  try {{ var t = localStorage.getItem("pw-theme"); if (t) document.documentElement.dataset.theme = t; }} catch (e) {{}}
</script>
<script src="{root}assets/app.js" defer></script>
</head>
<body data-page="{page}" data-root="{root}">
<a class="skip-link" href="#main">Skip to content</a>
<header id="site-header"></header>
<main id="main" class="wrap">
"""


FOOT = """</main>
<footer id="site-footer"></footer>
</body>
</html>
"""


def guide(app, apps, base, gc):
    o = app["optout"]
    n = int(o["friction"])
    name = app["name"]
    if n == 0:
        title = f"Does {name} train AI on your data? | AI Privacy Policy Tracker"
        h1 = f"Does {name} train AI on your data?"
    else:
        title = f"How to opt out of AI training on {name} | AI Privacy Policy Tracker"
        h1 = f"How to opt out of AI training on {name}"
    first = (o.get("steps") or [""])[0]
    desc = clip(f"{verdict(app, n)} {first} Steps, sources and policy changes tracked daily.")
    url = f"{base}opt-out/{app['id']}.html"
    steps = "".join(f"<li>{e(s)}</li>" for s in o.get("steps") or [])
    link = o.get("url") or ""
    btn_label = "Read the company's statement" if n == 0 else ("Write the opt-out email" if link.startswith("mailto:") else "Go to the opt-out page")
    btn = f'<p><a class="btn btn--optout" href="{e(link)}" rel="noopener noreferrer" target="_blank">{btn_label}</a></p>' if link.startswith(("http", "mailto:")) else ""
    facts = "".join(f"<dt>{k}</dt><dd>{e(v)}</dd>" for k, v in
                    (("Default", o.get("default")), ("Available", o.get("regions")), ("Covers past data", o.get("retroactive"))) if v)
    checked = o.get("last_verified")
    if checked:
        try:
            checked = date.fromisoformat(checked).strftime("%b %d, %Y").replace(" 0", " ")
        except ValueError:
            pass
    checked_txt = (f"Verified by a person on {checked}" if o.get("verified") else
                   f"Researched {checked}; not yet verified by a person" if checked else "Not yet verified by a person")
    notes = f'<p class="small">{e(o["notes"])}</p>' if o.get("notes") else ""
    src = f'<p class="small"><a href="{e(o["source"])}" rel="noopener noreferrer" target="_blank">Source for these steps</a></p>' if str(o.get("source") or "").startswith("http") else ""
    docs = "".join(
        f'<li><a href="{e(d["url"])}" rel="noopener noreferrer" target="_blank">{e(d.get("label") or DOC.get(d["type"], d["type"]))}</a></li>'
        for d in app.get("documents", []) if d.get("active", True) is not False)
    rank = {i: k for k, i in enumerate(POPULAR)}
    related = sorted((a for a in apps if a["id"] != app["id"] and (a["id"] in rank or a["category"] == app["category"])),
                     key=lambda a: (rank.get(a["id"], 999), a["name"].lower()))[:12]
    rel = "".join(f'<li><a href="{e(a["id"])}.html">{e(a["name"])}</a> {friction_html(int(a["optout"]["friction"]))}</li>' for a in related)
    body = f"""<nav class="crumbs small" aria-label="Breadcrumb"><a href="index.html">Opt-out guides</a> / {e(CAT.get(app["category"], ""))}</nav>
<header class="page-head">
  <h1>{e(h1)}</h1>
  <p>{e(verdict(app, n))}</p>
</header>
<div class="guide">
  <section class="optout-card" data-score="{n}" aria-labelledby="oo-h">
    <h2 id="oo-h">{"What the company says" if n == 0 else "How to opt out"}</h2>
    {friction_html(n)}
    <p style="margin:0.75rem 0 0"><strong>{e(o.get("method"))}</strong></p>
    <ol>{steps}</ol>
    {btn}
    <p class="tip-line">Found this useful? This site is free and built by one college student. <a href="{KOFI}" rel="noopener" target="_blank">Leave a $3 tip on Ko-fi</a></p>
    <dl class="facts">{facts}<dt>Checked</dt><dd>{e(checked_txt)}</dd></dl>
    {notes}
    {src}
    <div data-share-app="{e(app["id"])}"></div>
  </section>
  <div class="guide__side">
    <section aria-labelledby="w-h">
      <h2 id="w-h">Pages AI Privacy Policy Tracker checks every day</h2>
      <ul class="plainlist">{docs}</ul>
      <p><a href="../app.html?id={e(app["id"])}">See every change detected for {e(name)}</a></p>
    </section>
    <section aria-labelledby="s-h">
      <h2 id="s-h">What the grade means</h2>
      <p class="small">Grade {GRADE[n]}, {e(FRICTION[n][0].lower())}: {e(FRICTION[n][1])} Grades run from A (the company says it doesn't train on your content) to F (no real opt-out). <a href="../leaderboard.html">See every app's grade</a>.</p>
    </section>
    <section aria-labelledby="a-h">
      <h2 id="a-h">Get alerts</h2>
      <div data-alerts-app="{e(app["id"])}"><p class="small"><a href="../feeds/{e(app["id"])}.xml">RSS feed of {e(name)} policy changes</a></p></div>
    </section>
    <section aria-labelledby="c-h">
      <h2 id="c-h">Check your other apps</h2>
      <p class="small">Pick the apps you use and get your own grade. <a href="../check.html">Check my apps</a></p>
    </section>
  </div>
</div>
<section class="section" aria-labelledby="r-h">
  <h2 id="r-h">Apps people check next</h2>
  <ul class="ranklist ranklist--plain">{rel}</ul>
  <p class="small"><a href="index.html">All opt-out guides</a></p>
</section>
"""
    return head(title, desc, url, "../", "guide", gc) + body + FOOT


def index_page(apps, base, gc):
    title = "How to opt out of AI training: guides for every app | AI Privacy Policy Tracker"
    desc = clip(f"Step-by-step guides to stop {len(apps)} apps, including TikTok, Instagram, LinkedIn, ChatGPT and Zoom, from using your data to train AI. Each one is rated and sourced.")
    parts = []
    for cat in ("consumer", "workplace", "edtech"):
        group = sorted((a for a in apps if a["category"] == cat), key=lambda a: a["name"].lower())
        if not group:
            continue
        items = "".join(f'<li><a href="{e(a["id"])}.html">{e(a["name"])}</a> {friction_html(int(a["optout"]["friction"]))}</li>' for a in group)
        parts.append(f'<section class="section" aria-labelledby="c-{cat}"><h2 id="c-{cat}">{e(CAT[cat])}</h2><ul class="ranklist ranklist--plain guide-index">{items}</ul></section>')
    body = f"""<header class="page-head">
  <h1>How to opt out of AI training</h1>
  <p>Guides for {len(apps)} apps, each graded from A (doesn't train on your content) to F (no real way out). Each one says whether the company trains AI on your content, how to stop it, and where the information comes from. <a href="../check.html">Get a grade for the apps you use</a>.</p>
</header>
{"".join(parts)}
"""
    return head(title, desc, f"{base}opt-out/", "../", "guide", gc) + body + FOOT


def rss_date(s):
    try:
        d = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except ValueError:
        try:
            d = datetime.fromisoformat(str(s)[:10])
        except ValueError:
            d = datetime.now(timezone.utc)
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return format_datetime(d)


def rss(title, link, desc, self_url, items):
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>',
           f"<title>{e(title)}</title><link>{e(link)}</link><description>{e(desc)}</description><language>en</language>",
           f'<atom:link href="{e(self_url)}" rel="self" type="application/rss+xml"/>']
    for it in items:
        out.append(f"<item><title>{e(it['title'])}</title><link>{e(it['link'])}</link><guid isPermaLink=\"false\">{e(it['guid'])}</guid>"
                   f"<pubDate>{rss_date(it['date'])}</pubDate><description>{e(it['desc'])}</description></item>")
    out.append("</channel></rss>")
    return "\n".join(out) + "\n"


def write_feeds(apps, base):
    """feed.xml lists every AI-related change; feeds/<id>.xml lists one app's."""
    path = DATA / "changes.json"
    changes = json.loads(path.read_text(encoding="utf-8")).get("changes", []) if path.exists() else []
    changes = [c for c in changes if c.get("ai_related") and not c.get("example")]
    changes.sort(key=lambda c: str(c.get("detected_at", "")), reverse=True)

    def item(c):
        return {"title": f"{c.get('app_name')}: {c.get('doc_label') or 'policy'} changed",
                "link": f"{base}change.html?id={c.get('id')}", "guid": str(c.get("id")),
                "date": c.get("detected_at"), "desc": c.get("summary") or ""}
    (ROOT / "feed.xml").write_text(rss("AI Privacy Policy Tracker: AI policy changes", base,
                                       "New AI-training wording in the privacy policies and terms of popular apps.",
                                       f"{base}feed.xml", [item(c) for c in changes[:50]]), encoding="utf-8")
    fd = ROOT / "feeds"
    fd.mkdir(exist_ok=True)
    keep = set()
    for a in apps:
        mine = [item(c) for c in changes if c.get("app_id") == a["id"]][:30]
        name = f"{a['id']}.xml"
        (fd / name).write_text(rss(f"{a['name']}: AI policy changes | AI Privacy Policy Tracker", f"{base}opt-out/{a['id']}.html",
                                   f"Changes to {a['name']}'s privacy policy and terms that mention AI or model training.",
                                   f"{base}feeds/{name}", mine), encoding="utf-8")
        keep.add(name)
    for p in fd.glob("*.xml"):
        if p.name not in keep:
            p.unlink()


def main():
    settings = json.loads((DATA / "settings.json").read_text(encoding="utf-8"))
    base = settings["base_url"].rstrip("/") + "/"
    gc = settings.get("goatcounter", "")
    apps = [a for a in json.loads((DATA / "apps.json").read_text(encoding="utf-8"))["apps"]
            if a.get("optout") and str(a["optout"].get("friction", "")).strip() != ""]
    OUT.mkdir(exist_ok=True)
    keep = set()
    for a in apps:
        p = OUT / f"{a['id']}.html"
        p.write_text(guide(a, apps, base, gc), encoding="utf-8")
        keep.add(p.name)
    (OUT / "index.html").write_text(index_page(apps, base, gc), encoding="utf-8")
    keep.add("index.html")
    for p in OUT.glob("*.html"):
        if p.name not in keep:
            p.unlink()

    write_feeds(apps, base)

    today = date.today().isoformat()
    urls = [("", "daily"), ("check.html", "weekly"), ("timeline.html", "weekly"), ("apps.html", "weekly"), ("leaderboard.html", "weekly"),
            ("press.html", "weekly"), ("about.html", "monthly"), ("opt-out/", "weekly")] + [(f"opt-out/{a['id']}.html", "monthly") for a in apps]
    xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path, freq in urls:
        xml.append(f"  <url><loc>{e(base + path)}</loc><lastmod>{today}</lastmod><changefreq>{freq}</changefreq></url>")
    xml.append("</urlset>")
    (ROOT / "sitemap.xml").write_text("\n".join(xml) + "\n", encoding="utf-8")
    print(f"Wrote {len(apps)} guides, opt-out/index.html and sitemap.xml ({len(urls)} URLs).")


if __name__ == "__main__":
    main()
