"""Builds one plain HTML page per app ("How to opt out of AI training on X")
plus opt-out/index.html and sitemap.xml, so search engines can read every
guide without running JavaScript.

Run it after changing data/apps.json:
    python scripts/build_guides.py
It only reads data/apps.json and data/settings.json.
"""
import html
import json
from datetime import date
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


def friction_html(n):
    pips = "".join(f'<span class="friction__pip{" is-on" if i <= n else ""}"></span>' for i in range(1, 6))
    label = FRICTION[0][0] if n == 0 else f"{n} – {FRICTION[n][0]}"
    return (f'<span class="friction" data-score="{n}"><span class="friction__pips" aria-hidden="true">{pips}</span>'
            f'<span class="friction__label"><span class="visually-hidden">Opt-out difficulty </span>{e(label)}</span></span>')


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
    related = sorted((a for a in apps if a["category"] == app["category"] and a["id"] != app["id"]), key=lambda a: a["name"].lower())[:12]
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
    <dl class="facts">{facts}<dt>Checked</dt><dd>{e(checked_txt)}</dd></dl>
    {notes}
    {src}
  </section>
  <div class="guide__side">
    <section aria-labelledby="w-h">
      <h2 id="w-h">Pages AI Privacy Policy Tracker checks every day</h2>
      <ul class="plainlist">{docs}</ul>
      <p><a href="../app.html?id={e(app["id"])}">See every change detected for {e(name)}</a></p>
    </section>
    <section aria-labelledby="s-h">
      <h2 id="s-h">What the score means</h2>
      <p class="small">{e(FRICTION[n][0])}: {e(FRICTION[n][1])} Scores run from 1 (one click) to 5 (no real opt-out). <a href="../leaderboard.html">See how every app ranks</a>.</p>
    </section>
  </div>
</div>
<section class="section" aria-labelledby="r-h">
  <h2 id="r-h">More {e(CAT.get(app["category"], "apps").lower())}</h2>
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
  <p>Guides for {len(apps)} apps. Each one says whether the company trains AI on your content, how to stop it, how hard that is, and where the information comes from.</p>
</header>
{"".join(parts)}
"""
    return head(title, desc, f"{base}opt-out/", "../", "guide", gc) + body + FOOT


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

    today = date.today().isoformat()
    urls = [("", "daily"), ("timeline.html", "weekly"), ("apps.html", "weekly"), ("leaderboard.html", "weekly"),
            ("about.html", "monthly"), ("opt-out/", "weekly")] + [(f"opt-out/{a['id']}.html", "monthly") for a in apps]
    xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path, freq in urls:
        xml.append(f"  <url><loc>{e(base + path)}</loc><lastmod>{today}</lastmod><changefreq>{freq}</changefreq></url>")
    xml.append("</urlset>")
    (ROOT / "sitemap.xml").write_text("\n".join(xml) + "\n", encoding="utf-8")
    print(f"Wrote {len(apps)} guides, opt-out/index.html and sitemap.xml ({len(urls)} URLs).")


if __name__ == "__main__":
    main()
