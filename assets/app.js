/* AI Privacy Policy Tracker site script. Plain JavaScript, no libraries, no external requests.
   Each page sets <body data-page="..."> and this file renders it from /data. */
(function () {
  "use strict";

  // ------------------------------------------------------------------ helpers
  const $ = (sel, root) => (root || document).querySelector(sel);
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const param = (k) => new URLSearchParams(location.search).get(k);
  const safeUrl = (u) => (typeof u === "string" && /^(https?:|mailto:)/i.test(u) ? u : null);

  const ROOT = (document.body && document.body.dataset.root) || "";
  const cache = {};
  function load(name) {
    if (!cache[name]) {
      cache[name] = fetch(ROOT + "data/" + name, { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error(name + " returned " + r.status);
        return r.json();
      });
    }
    return cache[name];
  }
  const loadOpt = (name, fallback) => load(name).catch(() => fallback);

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDate(s) {
    if (!s) return "";
    const m = String(s).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
    if (!m) return esc(s);
    const mon = MONTHS[parseInt(m[2], 10) - 1];
    return m[3] ? `${mon} ${parseInt(m[3], 10)}, ${m[1]}` : `${mon} ${m[1]}`;
  }
  const sortKey = (s) => { const d = String(s || "").slice(0, 10); return d.length === 7 ? d + "-15" : d; };
  const yearOf = (s) => String(s || "").slice(0, 4);

  // Highlighter for AI wording (mirrors the checker's vocabulary).
  const HL_CI = /\b(?:artificial[\s-]+intelligence|machine[\s-]+learning|generative\s+(?:AI|artificial|models?|features?)|large[\s-]+language[\s-]+models?|foundation[\s-]+models?|neural[\s-]+networks?|(?:train(?:s|ed|ing)?|retrain\w*|fine[\s-]?tun\w*)(?=(?:\W+\w+){0,8}?\W+(?:models?|AI|artificial|machine|algorithms?|systems?|LLMs?|neural)\b)|(?:language|foundation|AI|ML|our|third[\s-]party)\s+models?|third[\s-]party\s+AI(?:\s+(?:partners?|providers?|collaborators?))?|model\s+training)\b/gi;
  const HL_CS = /\b(?:A\.I\.|AI|ML|LLMs?)\b/g;
  function hl(text) {
    const s = String(text == null ? "" : text);
    const ranges = [];
    for (const rx of [HL_CI, HL_CS]) {
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(s))) { if (m[0]) ranges.push([m.index, m.index + m[0].length]); if (!m[0]) rx.lastIndex++; }
    }
    ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let out = "", pos = 0;
    for (const [a, b] of ranges) {
      if (a < pos) continue;
      out += esc(s.slice(pos, a)) + "<mark>" + esc(s.slice(a, b)) + "</mark>";
      pos = b;
    }
    return out + esc(s.slice(pos));
  }

  const FRICTION = {
    0: ["No opt-out needed", "The company says it doesn't train AI on your content unless you opt in."],
    1: ["One click", "A clearly labeled toggle in settings."],
    2: ["Buried setting", "A toggle exists but is hard to find or vaguely named."],
    3: ["Form or ticket", "You must fill in a web form or contact support."],
    4: ["Email or manual request", "You (or an admin) must email the company and wait."],
    5: ["No real opt-out", "No opt-out, or only for some regions or account types."],
  };
  function frictionHTML(score, opts) {
    opts = opts || {};
    const n = parseInt(score, 10);
    if (isNaN(n) || !FRICTION[n]) {
      return `<span class="friction friction--none"><span class="friction__pips" aria-hidden="true">${"<span class=\"friction__pip\"></span>".repeat(5)}</span><span class="friction__label">Not rated yet</span></span>`;
    }
    let pips = "";
    for (let i = 1; i <= 5; i++) pips += `<span class="friction__pip${i <= n ? " is-on" : ""}"></span>`;
    const label = opts.short ? (n === 0 ? "0" : `${n}/5`) : (n === 0 ? FRICTION[0][0] : `${n} – ${FRICTION[n][0]}`);
    return `<span class="friction" data-score="${n}" title="${n === 0 ? esc(FRICTION[0][1]) : `Opt-out difficulty ${n} of 5: ${esc(FRICTION[n][0])}`}"><span class="friction__pips" aria-hidden="true">${pips}</span><span class="friction__label"><span class="visually-hidden">Opt-out difficulty </span>${esc(label)}</span></span>`;
  }
  const isRated = (a) => !!(a && a.optout) && a.optout.friction !== null && a.optout.friction !== undefined && a.optout.friction !== "" && !isNaN(parseInt(a.optout.friction, 10));
  const sevHTML = (sev) => sev ? `<span class="sev sev--${esc(sev)}">${esc(sev)}</span>` : "";
  const CAT = { consumer: "Consumer", workplace: "Workplace", edtech: "EdTech" };
  const DOC = { privacy: "Privacy Policy", tos: "Terms of Service", ai: "AI / data-use policy" };

  function reviewTag(c) {
    if (c.example) return `<span class="tag tag--example">Example</span>`;
    if (c.archived && !c.reviewed) return `<span class="tag" title="Found by comparing copies saved by the Internet Archive">Found in web archive</span>`;
    return c.reviewed ? `<span class="tag tag--reviewed">Reviewed</span>`
      : `<span class="tag tag--unreviewed" title="Found automatically; no person has checked it yet">Automated, not yet reviewed</span>`;
  }

  function optoutButton(app, label) {
    const o = app && app.optout;
    const url = o && safeUrl(o.url);
    if (!url) return "";
    return `<a class="btn btn--optout" href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(label || (parseInt(o.friction, 10) === 0 ? "Read policy" : "Opt out"))}</a>`;
  }

  // ------------------------------------------------------------------ layout
  const NAV = [
    ["index.html", "Changes", "home"],
    ["timeline.html", "Timeline", "timeline"],
    ["apps.html", "Apps", "apps"],
    ["leaderboard.html", "Opt-out difficulty", "leaderboard"],
    ["about.html", "How it works", "about"],
  ];
  const MARK = `<svg class="brand__mark" viewBox="0 0 26 30" aria-hidden="true"><rect x="1" y="1" width="24" height="28" rx="2" style="fill:var(--sheet);stroke:var(--ink)" stroke-width="1.6"/><rect x="4.2" y="7" width="2.6" height="16" rx="1.2" style="fill:var(--red)"/><g style="stroke:var(--ink-3)" stroke-width="1.6" stroke-linecap="round"><line x1="10" y1="8.5" x2="21" y2="8.5"/><line x1="10" y1="13" x2="21" y2="13"/><line x1="10" y1="17.5" x2="18" y2="17.5"/><line x1="10" y1="22" x2="20" y2="22"/></g></svg>`;

  function renderChrome(page) {
    const header = $("#site-header");
    if (header) {
      header.className = "site-header";
      header.innerHTML = `<div class="wrap site-header__inner">
        <a class="brand" href="${ROOT}index.html">${MARK}<span>AI Privacy Policy Tracker</span></a>
        <nav class="site-nav" aria-label="Main">
          ${NAV.map(([href, label, key]) => `<a href="${ROOT}${href}"${key === page ? ' aria-current="page"' : ""}>${label}</a>`).join("")}
          <button class="theme-toggle" type="button" id="theme-toggle"></button>
        </nav></div>`;
      setupTheme();
    }
    const footer = $("#site-footer");
    if (footer) {
      footer.className = "site-footer";
      footer.innerHTML = `<div class="wrap site-footer__grid">
        <div><p><strong>AI Privacy Policy Tracker</strong> checks public privacy policies and terms every day and flags wording about AI and model training. It is not legal advice, and automated flags can be wrong. Always read the original page.</p>
        <p id="privacy-line">No ads, no cookies, no outside fonts.</p></div>
        <div><p><a href="${ROOT}opt-out/">Opt-out guides for every app</a><br><a href="${ROOT}about.html">How it works</a><br><a href="${ROOT}about.html#status">Checker status</a><br><a href="${ROOT}about.html#help">Report a missed change</a></p></div>
      </div>`;
    }
    setupAnalytics();
  }

  // Anonymous visit counting with GoatCounter (no cookies, no personal data).
  // Turned on by putting your GoatCounter code in data/settings.json.
  function setupAnalytics() {
    loadOpt("settings.json", {}).then((st) => {
      const code = String((st && st.goatcounter) || "").trim().toLowerCase();
      if (!/^[a-z0-9-]+$/.test(code)) return;
      const line = $("#privacy-line");
      if (line) line.innerHTML = `No ads, no cookies. Visits are counted anonymously with <a href="https://www.goatcounter.com/" rel="noopener noreferrer" target="_blank">GoatCounter</a>.`;
      if (location.hostname === "localhost" || location.hostname === "127.0.0.1" || location.protocol === "file:") return;
      const sc = document.createElement("script");
      sc.async = true;
      sc.src = "https://gc.zgo.at/count.js";
      sc.dataset.goatcounter = `https://${code}.goatcounter.com/count`;
      document.head.appendChild(sc);
    });
  }

  function setupTheme() {
    const btn = $("#theme-toggle");
    if (!btn) return;
    const root = document.documentElement;
    const isDark = () => root.dataset.theme === "dark" ||
      (!root.dataset.theme && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
    const paint = () => { btn.textContent = isDark() ? "Light mode" : "Dark mode"; btn.setAttribute("aria-pressed", String(isDark())); };
    btn.addEventListener("click", () => {
      const next = isDark() ? "light" : "dark";
      root.dataset.theme = next;
      try { localStorage.setItem("pw-theme", next); } catch (e) { /* storage unavailable */ }
      paint();
    });
    paint();
  }

  function fail(el, err) {
    console.warn(err);
    el.innerHTML = `<div class="empty"><h3>The data didn't load</h3><p>${esc(err.message || err)}. If you opened this file straight from your computer, that's expected: browsers block it. The site works once it's on GitHub Pages.</p></div>`;
  }

  // ------------------------------------------------------------------ shared pieces
  function changeItem(c, appsById) {
    const app = appsById[c.app_id];
    return `<li class="docket__item" data-sev="${esc(c.severity)}">
      <div class="docket__date">${fmtDate(c.detected_at)}</div>
      <div>
        <h3 class="docket__title"><a href="change.html?id=${encodeURIComponent(c.id)}">${esc(c.app_name)}</a></h3>
        <div class="docket__meta"><span>${esc(c.doc_label || DOC[c.doc_type] || "")}</span>${sevHTML(c.severity)}${reviewTag(c)}</div>
        <p class="docket__summary">${esc(c.summary)}</p>
        ${c.also && c.also.length ? `<p class="small muted">The same page also covers ${esc(c.also.join(", "))}.</p>` : ""}
        ${c.excerpt ? `<p class="docket__excerpt">${hl(c.excerpt)}</p>` : ""}
      </div>
      <div class="docket__side">
        ${app ? frictionHTML(app.optout && app.optout.friction) : ""}
        ${optoutButton(app)}
        <a class="small" href="change.html?id=${encodeURIComponent(c.id)}">See the exact change</a>
      </div></li>`;
  }

  // Several apps can share one policy page (e.g. Google's privacy policy). Show one entry per page per day.
  function groupShared(changes) {
    const seen = {}, out = [];
    for (const c of changes) {
      const k = (c.url || c.id) + "|" + String(c.detected_at || "").slice(0, 10);
      if (seen[k]) { seen[k].also.push(c.app_name); continue; }
      const copy = Object.assign({}, c, { also: [] });
      seen[k] = copy; out.push(copy);
    }
    return out;
  }

  function lastRunLine(site, apps) {
    const docs = apps.reduce((n, a) => n + (a.documents || []).filter((d) => d.active !== false).length, 0);
    if (!site.last_run) return `Tracking ${docs} documents from ${apps.length} apps. The first daily check hasn't run yet.`;
    return `Tracking ${docs} documents from ${apps.length} apps. Last checked ${fmtDate(site.last_run)}.`;
  }

  // ------------------------------------------------------------------ pages
  const pages = {};

  pages.home = async function () {
    const feed = $("#recent-list");
    try {
      const [appsDoc, changesDoc, site, historyDoc] = await Promise.all([
        load("apps.json"), loadOpt("changes.json", { changes: [] }), loadOpt("site.json", {}), loadOpt("history.json", { entries: [] }),
      ]);
      const apps = appsDoc.apps || [];
      const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
      $("#hero-status").textContent = lastRunLine(site, apps);

      const all = changesDoc.changes || [];
      const toggle = $("#show-all");
      const draw = () => {
        const list = groupShared(all.filter((c) => toggle.checked || c.ai_related)).slice(0, 12);
        if (!list.length) {
          feed.innerHTML = `<div class="empty"><h3>${all.length ? "No AI-related changes yet" : "No changes detected yet"}</h3>
            <p>${site.launch_date ? `Daily tracking started ${fmtDate(site.launch_date)}. ` : ""}The checker compares each policy with the previous day's copy, so changes show up here after a page is edited. Meanwhile, the <a href="timeline.html">timeline</a> covers major changes from past years.</p></div>`;
          return;
        }
        const ex = list.some((c) => c.example)
          ? `<p class="notice">These are made-up examples that show how the site works. They disappear after the first real daily check.</p>` : "";
        feed.innerHTML = ex + `<ol class="docket">${list.map((c) => changeItem(c, byId)).join("")}</ol>`;
      };
      toggle.addEventListener("change", draw);
      draw();

      const ranked = apps.filter(isRated)
        .sort((a, b) => b.optout.friction - a.optout.friction || a.name.localeCompare(b.name)).slice(0, 6);
      $("#hardest").innerHTML = ranked.length
        ? `<ol class="ranklist">${ranked.map((a) => `<li><a href="app.html?id=${encodeURIComponent(a.id)}">${esc(a.name)}</a>${frictionHTML(a.optout.friction)}</li>`).join("")}</ol>`
        : `<p class="muted">No apps rated yet.</p>`;

      const hist = (historyDoc.entries || []).filter((e) => e.major)
        .sort((a, b) => sortKey(b.date).localeCompare(sortKey(a.date))).slice(0, 4);
      $("#history-teaser").innerHTML = `<ul class="datelist">${hist.map((e) => `<li><span class="small muted">${fmtDate(e.date)}</span><a href="timeline.html#${encodeURIComponent(e.id)}">${esc(e.headline)}</a></li>`).join("")}</ul>`;
    } catch (e) { fail(feed, e); }
  };

  pages.apps = async function () {
    const out = $("#apps-out");
    try {
      const [appsDoc, changesDoc] = await Promise.all([load("apps.json"), loadOpt("changes.json", { changes: [] })]);
      const apps = appsDoc.apps || [];
      const lastChange = {};
      (changesDoc.changes || []).forEach((c) => { if (!c.example && (!lastChange[c.app_id] || c.detected_at > lastChange[c.app_id])) lastChange[c.app_id] = c.detected_at; });

      const q = $("#q"), fr = $("#friction"), sort = $("#sort"), seg = $("#cat");
      let cat = param("cat") || "all";
      const paintSeg = () => seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cat === cat)));
      seg.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; cat = b.dataset.cat; paintSeg(); draw(); });
      [q, fr, sort].forEach((el) => el.addEventListener("input", draw));
      if (param("q")) q.value = param("q");

      function draw() {
        const term = q.value.trim().toLowerCase();
        let list = apps.filter((a) => (cat === "all" || a.category === cat) &&
          (!term || (a.name + " " + a.company).toLowerCase().includes(term)));
        const f = fr.value;
        if (f === "none") list = list.filter((a) => !isRated(a));
        else if (f) list = list.filter((a) => isRated(a) && String(a.optout.friction) === f);
        const s = sort.value;
        list.sort((a, b) => {
          if (s === "hardest") return (isRated(b) ? b.optout.friction : -1) - (isRated(a) ? a.optout.friction : -1) || a.name.localeCompare(b.name);
          if (s === "recent") return (lastChange[b.id] || "").localeCompare(lastChange[a.id] || "") || a.name.localeCompare(b.name);
          return a.name.localeCompare(b.name);
        });
        $("#count").textContent = `Showing ${list.length} of ${apps.length} apps`;
        if (!list.length) { out.innerHTML = `<div class="empty"><h3>No apps match</h3><p>Try a different name or clear the filters. To track a new app, add it to <code>data/apps.json</code> (see the README).</p></div>`; return; }
        out.innerHTML = `<table class="directory"><thead><tr><th scope="col">App</th><th scope="col">Category</th><th scope="col">Opt-out difficulty</th><th scope="col">Last change</th><th scope="col"><span class="visually-hidden">Opt out</span></th></tr></thead><tbody>
          ${list.map((a) => `<tr>
            <td class="directory__name"><a href="app.html?id=${encodeURIComponent(a.id)}">${esc(a.name)}</a><span class="directory__company">${esc(a.company)}</span></td>
            <td data-label="Category">${esc(CAT[a.category] || a.category)}</td>
            <td data-label="Opt-out">${frictionHTML(isRated(a) ? a.optout.friction : null)}</td>
            <td data-label="Last change">${lastChange[a.id] ? fmtDate(lastChange[a.id]) : '<span class="muted">None detected</span>'}</td>
            <td>${optoutButton(a)}</td></tr>`).join("")}
        </tbody></table>`;
      }
      paintSeg();
      draw();
    } catch (e) { fail(out, e); }
  };

  function optoutCard(app) {
    const o = app.optout;
    if (!o) {
      return `<section class="optout-card" aria-labelledby="oo-h"><h2 id="oo-h">How to opt out</h2>
        ${frictionHTML(null)}
        <p class="muted" style="margin-top:1rem">Nobody has checked ${esc(app.name)}'s opt-out options yet. Opt-out details are entered by hand so they can be trusted. If you know the steps, add them to <code>data/apps.json</code>; the README explains how.</p></section>`;
    }
    const url = safeUrl(o.url);
    return `<section class="optout-card" data-score="${esc(o.friction)}" aria-labelledby="oo-h">
      <h2 id="oo-h">How to opt out</h2>
      ${frictionHTML(o.friction)}
      ${o.method ? `<p style="margin:0.75rem 0 0"><strong>${esc(o.method)}</strong></p>` : ""}
      ${(o.steps || []).length ? `<ol>${o.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
      ${url ? `<p>${optoutButton(app, url.startsWith("mailto:") ? "Write the opt-out email" : (parseInt(o.friction, 10) === 0 ? "Read the company's statement" : "Go to the opt-out page"))}</p>` : ""}
      <dl class="facts">
        ${o.default ? `<dt>Default</dt><dd>${esc(o.default)}</dd>` : ""}
        ${o.regions ? `<dt>Available</dt><dd>${esc(o.regions)}</dd>` : ""}
        ${o.retroactive ? `<dt>Covers past data</dt><dd>${esc(o.retroactive)}</dd>` : ""}
        <dt>Checked</dt><dd>${o.verified && o.last_verified ? `Verified by a person on ${fmtDate(o.last_verified)}` : "Not yet verified by a person"}</dd>
      </dl>
      ${o.notes ? `<p class="small">${esc(o.notes)}</p>` : ""}
      ${safeUrl(o.source) ? `<p class="small"><a href="${esc(o.source)}" rel="noopener noreferrer" target="_blank">Source for these steps</a></p>` : ""}
      <p class="small"><a href="${ROOT}opt-out/${encodeURIComponent(app.id)}.html">Printable opt-out guide</a></p>
    </section>`;
  }

  const STATUS = {
    ok: ["ok", "Checked, no change"], baseline: ["baseline", "First copy saved"], changed: ["changed", "Changed on last check"],
    robots_blocked: ["problem", "Site asks bots not to check it"], fetch_error: ["problem", "Couldn't reach the page"],
    http_error: ["problem", "Page error (URL may have moved)"], not_html: ["problem", "Not a web page"],
    bot_check: ["problem", "Blocked by a bot check"], too_short: ["problem", "Too little text found"],
    suspicious_shrink: ["problem", "Fetch looked broken; kept old copy"],
  };

  pages.app = async function () {
    const out = $("#app-out");
    try {
      const id = param("id");
      const [appsDoc, changesDoc, historyDoc, state] = await Promise.all([
        load("apps.json"), loadOpt("changes.json", { changes: [] }), loadOpt("history.json", { entries: [] }), loadOpt("state.json", {}),
      ]);
      const apps = appsDoc.apps || [];
      const app = apps.find((a) => a.id === id);
      if (!app) {
        out.innerHTML = `<div class="page-head"><h1>App not found</h1><p>There's no app with the id “${esc(id)}”. <a href="apps.html">Browse all apps</a>.</p></div>`;
        return;
      }
      document.title = `${app.name}: AI policy changes and opt-out | AI Privacy Policy Tracker`;
      const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
      const changes = (changesDoc.changes || []).filter((c) => c.app_id === app.id);
      const hist = (historyDoc.entries || []).filter((e) => (e.app_ids || []).includes(app.id))
        .sort((a, b) => sortKey(b.date).localeCompare(sortKey(a.date)));
      const docs = (app.documents || []).map((d) => {
        const st = state[`${app.id}__${d.type}`] || {};
        const [cls, label] = STATUS[st.status] || ["", "Not checked yet"];
        return `<li><span><a href="${esc(safeUrl(d.url) || "#")}" rel="noopener noreferrer" target="_blank">${esc(d.label)}</a>${d.active === false ? ' <span class="tag">Paused</span>' : ""}</span>
          <span class="status${cls ? " status--" + cls : ""}" title="${esc(st.detail || "")}">${esc(label)}${st.last_checked ? `, ${fmtDate(st.last_checked)}` : ""}</span></li>`;
      }).join("");

      out.innerHTML = `
        <header class="app-head">
          <p class="small"><a href="apps.html">All apps</a></p>
          <h1>${esc(app.name)}</h1>
          <div class="app-head__meta"><span>${esc(app.company)}</span><span class="tag">${esc(CAT[app.category] || app.category)}</span>${safeUrl(app.homepage) ? `<a href="${esc(app.homepage)}" rel="noopener noreferrer" target="_blank">Website</a>` : ""}</div>
        </header>
        <div class="split">
          <div>
            <section class="section" style="margin-top:1rem" aria-labelledby="ch-h">
              <div class="section__head"><h2 id="ch-h">Changes AI Privacy Policy Tracker detected</h2></div>
              ${changes.length ? `<ol class="docket">${changes.map((c) => changeItem(c, byId)).join("")}</ol>`
                : `<div class="empty"><p>No changes detected yet. AI Privacy Policy Tracker compares these pages every day and will list edits here.</p></div>`}
            </section>
            ${hist.length ? `<section class="section" aria-labelledby="hi-h"><div class="section__head"><h2 id="hi-h">Earlier history</h2><a href="timeline.html">Full timeline</a></div>
              <ol class="docket">${hist.map((e) => `<li class="docket__item" data-sev="${esc(e.impact)}"><div class="docket__date">${fmtDate(e.date)}</div><div>
                <h3 class="docket__title"><a href="timeline.html#${encodeURIComponent(e.id)}">${esc(e.headline)}</a></h3>
                <p class="docket__summary">${esc(e.summary)}</p><p class="small muted"><b>Outcome:</b> ${esc(e.outcome)}</p></div><div class="docket__side">${sevHTML(e.impact)}</div></li>`).join("")}</ol></section>` : ""}
            <section class="section" aria-labelledby="dl-h"><div class="section__head"><h2 id="dl-h">Pages we check</h2></div><ul class="doclist">${docs}</ul></section>
          </div>
          <aside style="margin-top:1rem">${optoutCard(app)}</aside>
        </div>`;
    } catch (e) { fail(out, e); }
  };

  function renderBlocksInline(blocks, onlyAI) {
    let html = "", lastWasGap = false, shown = 0;
    for (const b of blocks) {
      const keep = !onlyAI || b.kind === "gap" || (b.ai_terms && b.ai_terms.length);
      if (!keep || b.kind === "same" && onlyAI) {
        if (!lastWasGap) { html += `<div class="diff__gap">Unchanged or non-AI text hidden</div>`; lastWasGap = true; }
        continue;
      }
      if (b.kind === "gap") {
        if (!lastWasGap) html += `<div class="diff__gap">Unchanged text hidden</div>`;
        lastWasGap = true; continue;
      }
      lastWasGap = false; shown++;
      if (b.kind === "same") html += `<div class="diff__block diff__block--same"><p class="diff__text" style="margin:0">${hl(b.text)}</p></div>`;
      else if (b.kind === "add") html += `<div class="diff__block diff__block--add"><span class="diff__label">Added</span><p class="diff__text" style="margin:0">${hl(b.after)}</p></div>`;
      else if (b.kind === "remove") html += `<div class="diff__block diff__block--remove"><span class="diff__label">Removed</span><p class="diff__text" style="margin:0">${hl(b.before)}</p></div>`;
      else if (b.kind === "change") {
        const w = (b.words || []).map(([op, t]) => op === "+" ? `<ins>${hl(t)}</ins>` : op === "-" ? `<del>${hl(t)}</del>` : hl(t)).join("");
        html += `<div class="diff__block diff__block--change"><span class="diff__label">Edited</span><p class="diff__text" style="margin:0">${w}</p></div>`;
      }
    }
    return { html, shown };
  }

  function renderBlocksSbs(blocks, onlyAI) {
    let html = `<div class="diff__colhead"><span>Before</span><span>After</span></div>`, lastWasGap = false, shown = 0;
    for (const b of blocks) {
      const keep = !onlyAI || (b.ai_terms && b.ai_terms.length);
      if (b.kind === "gap" || !keep) {
        if (!lastWasGap) html += `<div class="diff__gap">Unchanged${onlyAI ? " or non-AI" : ""} text hidden</div>`;
        lastWasGap = true; continue;
      }
      lastWasGap = false; shown++;
      const empty = (msg) => `<div class="is-empty">${msg}</div>`;
      if (b.kind === "same") html += `<div class="diff__pair"><div class="is-same">${hl(b.text)}</div><div class="is-same">${hl(b.text)}</div></div>`;
      else if (b.kind === "add") html += `<div class="diff__pair">${empty("Not in the old version")}<div class="is-after"><span class="visually-hidden">Added: </span>${hl(b.after)}</div></div>`;
      else if (b.kind === "remove") html += `<div class="diff__pair"><div class="is-before"><span class="visually-hidden">Removed: </span><del>${hl(b.before)}</del></div>${empty("Removed in the new version")}</div>`;
      else if (b.kind === "change") {
        const before = (b.words || []).filter(([op]) => op !== "+").map(([op, t]) => op === "-" ? `<del>${hl(t)}</del>` : hl(t)).join("");
        const after = (b.words || []).filter(([op]) => op !== "-").map(([op, t]) => op === "+" ? `<ins>${hl(t)}</ins>` : hl(t)).join("");
        html += `<div class="diff__pair"><div class="is-before">${before}</div><div class="is-after">${after}</div></div>`;
      }
    }
    return { html, shown };
  }

  pages.change = async function () {
    const out = $("#change-out");
    try {
      const id = param("id");
      if (!id || !/^[\w.-]+$/.test(id)) throw new Error("No change was specified in the link");
      const [c, appsDoc] = await Promise.all([
        fetch(ROOT + "data/changes/" + encodeURIComponent(id) + ".json", { cache: "no-cache" }).then((r) => {
          if (!r.ok) throw new Error("This change couldn't be found (it may have been an example that was cleared)");
          return r.json();
        }),
        load("apps.json"),
      ]);
      // Review status is edited in data/changes.json, so that file wins.
      const idx = await loadOpt("changes.json", { changes: [] });
      const entry = (idx.changes || []).find((x) => x.id === c.id);
      if (entry) ["reviewed", "reviewer_note", "severity"].forEach((k) => { if (k in entry) c[k] = entry[k]; });
      const app = (appsDoc.apps || []).find((a) => a.id === c.app_id);
      document.title = `${c.app_name} ${c.doc_label} change, ${fmtDate(c.detected_at)} | AI Privacy Policy Tracker`;
      const url = safeUrl(c.url);
      const anyAI = (c.blocks || []).some((b) => b.ai_terms && b.ai_terms.length);
      out.innerHTML = `
        <header class="change-head">
          <p class="small">${app ? `<a href="app.html?id=${encodeURIComponent(app.id)}">${esc(app.name)}</a>` : esc(c.app_name)}</p>
          <h1>${esc(c.doc_label)} changed on ${fmtDate(c.detected_at)}</h1>
          <div class="change-head__meta">${sevHTML(c.severity)}<span class="tag">${esc(c.direction || "")}</span>${reviewTag(c)}</div>
        </header>
        ${c.example ? `<p class="notice">This is a made-up example so you can see how a detected change looks. It isn't a real company or policy.</p>` : ""}
        ${c.archived ? `<p class="notice notice--info">This change was found by comparing two copies of the page saved by the Internet Archive, on ${fmtDate(c.previous_check)} and ${fmtDate(c.detected_at)}. The edit happened somewhere between those dates.</p>` : ""}
        ${!c.reviewed && !c.example ? `<p class="notice notice--info">This flag was produced automatically and hasn't been checked by a person yet. Automated flags can be wrong; read the live page before drawing conclusions.</p>` : ""}
        <div class="summary-box">
          <p>${esc(c.summary)}</p>
          ${c.reviewer_note ? `<p class="small"><b>Reviewer note:</b> ${esc(c.reviewer_note)}</p>` : ""}
          <div class="linkrow">
            ${url ? `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">Read the live page</a>` : ""}
            ${c.archived && safeUrl(c.previous_wayback_url) ? `<a href="${esc(c.previous_wayback_url)}" rel="noopener noreferrer" target="_blank">Archived copy before (${fmtDate(c.previous_check)})</a>` : ""}
            ${safeUrl(c.wayback_url) ? `<a href="${esc(c.wayback_url)}" rel="noopener noreferrer" target="_blank">${c.archived ? `Archived copy after (${fmtDate(c.detected_at)})` : "Archived copy from this day"}</a>` : ""}
            ${url && !c.example ? `<a href="https://web.archive.org/web/*/${esc(url)}" rel="noopener noreferrer" target="_blank">All archived versions</a>` : ""}
            ${c.previous_check && !c.archived ? `<span class="muted">Compared with the copy from ${fmtDate(c.previous_check)}</span>` : ""}
          </div>
        </div>
        <div class="${app ? "split" : ""}">
          <div>
            <div class="controls">
              <div class="field"><span id="view-l">View</span>
                <div class="segmented" role="group" aria-labelledby="view-l">
                  <button type="button" data-view="inline" aria-pressed="true">Marked-up text</button>
                  <button type="button" data-view="sbs" aria-pressed="false">Side by side</button>
                </div></div>
              <label class="check"><input type="checkbox" id="only-ai" ${anyAI ? "" : "disabled"}> Only show paragraphs with AI wording</label>
            </div>
            <div id="diff" class="diff" aria-live="polite"></div>
            <p class="small muted" style="margin-top:0.75rem">Green with + is new text, red with − and strikethrough is removed text. <mark>Highlighted</mark> words are AI or model-training terms.</p>
          </div>
          ${app ? `<aside>${optoutCard(app)}</aside>` : ""}
        </div>`;
      let view = "inline";
      const diffEl = $("#diff"), only = $("#only-ai");
      const draw = () => {
        const r = view === "inline" ? renderBlocksInline(c.blocks || [], only.checked) : renderBlocksSbs(c.blocks || [], only.checked);
        diffEl.className = "diff" + (view === "sbs" ? " diff--sbs" : "");
        diffEl.innerHTML = r.shown ? r.html : `<div class="diff__gap">No paragraphs to show with this filter.</div>`;
      };
      out.querySelector(".segmented").addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        view = b.dataset.view;
        out.querySelectorAll(".segmented button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        draw();
      });
      only.addEventListener("change", draw);
      draw();
    } catch (e) { fail(out, e); }
  };

  pages.timeline = async function () {
    const out = $("#timeline-out");
    try {
      const [historyDoc, changesDoc, site, appsDoc] = await Promise.all([
        loadOpt("history.json", { entries: [] }), loadOpt("changes.json", { changes: [] }), loadOpt("site.json", {}), load("apps.json"),
      ]);
      const apps = appsDoc.apps || [];
      const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
      const items = [];
      (historyDoc.entries || []).forEach((e) => items.push({
        kind: "historical", id: e.id, date: e.date, key: sortKey(e.date), category: e.category, company: e.company,
        major: !!e.major, sev: e.impact, e,
      }));
      groupShared((changesDoc.changes || []).filter((c) => c.ai_related)).forEach((c) => {
        const app = byId[c.app_id];
        items.push({ kind: "detected", id: c.id, date: c.detected_at, key: sortKey(c.detected_at), category: c.category || (app && app.category),
          company: app ? app.company : c.app_name, major: c.severity === "High", sev: c.severity, c });
      });

      const companies = [...new Set(items.map((i) => i.company).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      const compSel = $("#tl-company");
      compSel.innerHTML = `<option value="">All companies</option>` + companies.map((c) => `<option>${esc(c)}</option>`).join("");
      let kind = "all";
      const seg = $("#tl-kind"), catSel = $("#tl-cat"), major = $("#tl-major");
      seg.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        kind = b.dataset.kind;
        seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        draw();
      });
      [catSel, compSel, major].forEach((el) => el.addEventListener("input", draw));

      const launch = site.launch_date ? sortKey(site.launch_date) : null;

      function itemHTML(i) {
        if (i.kind === "historical") {
          const e = i.e;
          return `<li class="tl-item" id="${esc(e.id)}" data-kind="historical" data-sev="${esc(e.impact)}" data-major="${!!e.major}">
            <div class="tl-item__date">${fmtDate(e.date)}</div><div class="tl-item__dot" aria-hidden="true"></div>
            <div class="tl-item__body">
              <h3>${esc(e.headline)}</h3>
              <div class="tl-item__meta"><span>${esc(e.company)}</span><span class="tag">${esc(CAT[e.category] || e.category)}</span>${sevHTML(e.impact)}${e.direction === "restricts" ? `<span class="tag tag--dir-restricts">Protects users</span>` : ""}<span class="tag">Historical</span></div>
              <p class="tl-item__summary">${esc(e.summary)}</p>
              <p class="tl-item__facts"><b>What changed:</b> ${esc(e.what_changed)}<br><b>Outcome:</b> ${esc(e.outcome)}</p>
              <ul class="tl-item__sources">${(e.sources || []).filter((s) => safeUrl(s.url)).map((s) => `<li><a href="${esc(s.url)}" rel="noopener noreferrer" target="_blank">${esc(s.title)}</a></li>`).join("")}</ul>
              ${(e.app_ids || []).filter((id) => byId[id]).length ? `<p class="small" style="margin-top:0.5rem">${e.app_ids.filter((id) => byId[id]).map((id) => `<a href="app.html?id=${encodeURIComponent(id)}">${esc(byId[id].name)}: changes and opt-out</a>`).join(" &nbsp; ")}</p>` : ""}
            </div></li>`;
        }
        const c = i.c;
        return `<li class="tl-item" id="${esc(c.id)}" data-kind="detected" data-sev="${esc(c.severity)}" data-major="${c.severity === "High"}">
          <div class="tl-item__date">${fmtDate(c.detected_at)}</div><div class="tl-item__dot" aria-hidden="true"></div>
          <div class="tl-item__body">
            <h3><a href="change.html?id=${encodeURIComponent(c.id)}">${esc(c.app_name)}: ${esc(c.doc_label)} changed</a></h3>
            <div class="tl-item__meta"><span>${c.archived ? "Found in archived copies" : "Detected by AI Privacy Policy Tracker"}</span>${sevHTML(c.severity)}${reviewTag(c)}</div>
            <p class="tl-item__summary">${esc(c.summary)}</p>
            ${c.also && c.also.length ? `<p class="small muted">The same page also covers ${esc(c.also.join(", "))}.</p>` : ""}
            ${c.excerpt ? `<p class="docket__excerpt" style="margin-bottom:0.5rem">${hl(c.excerpt)}</p>` : ""}
          </div></li>`;
      }

      function draw() {
        const cat = catSel.value, comp = compSel.value;
        const list = items.filter((i) => (kind === "all" || i.kind === kind) && (!cat || i.category === cat) &&
          (!comp || i.company === comp) && (!major.checked || i.major))
          .sort((a, b) => b.key.localeCompare(a.key));
        $("#tl-count").textContent = `${list.length} ${list.length === 1 ? "entry" : "entries"}`;
        let html = "";
        if (!launch && kind !== "historical") html += `<p class="notice notice--info">Daily tracking starts the first time the checker runs. After that, new changes appear at the top of this timeline, above the historical entries.</p>`;
        if (!list.length) { out.innerHTML = html + `<div class="empty"><h3>Nothing matches these filters</h3><p>Try “All” or clear the company filter.</p></div>`; return; }
        let year = null, launched = false, open = false;
        const launchHTML = () => `<li class="tl-launch" aria-label="AI Privacy Policy Tracker started tracking on ${fmtDate(launch)}"><div class="tl-launch__date">${fmtDate(launch)}</div><div class="tl-launch__line">AI Privacy Policy Tracker started daily tracking here</div></li>`;
        for (const i of list) {
          const y = yearOf(i.key);
          if (launch && !launched && kind === "all" && i.key < launch) {
            if (yearOf(launch) !== year) { if (open) html += `</ol>`; html += `<h2 class="timeline__year">${yearOf(launch)}</h2><ol class="timeline__list">`; open = true; year = yearOf(launch); }
            html += launchHTML(); launched = true;
          }
          if (y !== year) { if (open) html += `</ol>`; html += `<h2 class="timeline__year">${esc(y)}</h2><ol class="timeline__list">`; open = true; year = y; }
          html += itemHTML(i);
        }
        if (launch && !launched && kind === "all" && !list.some((i) => i.key < launch)) { /* everything is after launch */ }
        if (open) html += `</ol>`;
        out.innerHTML = html;
      }
      draw();
      if (location.hash) { const t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t) t.scrollIntoView(); }
    } catch (e) { fail(out, e); }
  };

  pages.leaderboard = async function () {
    const out = $("#board-out");
    try {
      const appsDoc = await load("apps.json");
      const apps = appsDoc.apps || [];
      $("#rubric").innerHTML = [5, 4, 3, 2, 1, 0].map((n) => `<li>${frictionHTML(n, { short: true })}<span><strong>${esc(FRICTION[n][0])}.</strong> ${esc(FRICTION[n][1])}</span></li>`).join("");
      const rated = apps.filter(isRated).sort((a, b) => b.optout.friction - a.optout.friction || a.name.localeCompare(b.name));
      const unrated = apps.filter((a) => !isRated(a));
      out.innerHTML = `<div class="table-scroll"><table class="directory"><thead><tr><th scope="col">App</th><th scope="col">Difficulty</th><th scope="col">How you opt out</th><th scope="col">Default</th></tr></thead><tbody>
        ${rated.map((a) => `<tr><td class="directory__name"><a href="opt-out/${encodeURIComponent(a.id)}.html">${esc(a.name)}</a><span class="directory__company">${esc(a.company)}</span></td>
          <td data-label="Difficulty">${frictionHTML(a.optout.friction)}</td><td data-label="How">${esc(a.optout.method || "")}</td><td data-label="Default">${esc(a.optout.default || "")}</td></tr>`).join("")}
        </tbody></table></div>
        ${unrated.length ? `<p class="small muted" style="margin-top:1rem">${unrated.length} more apps haven't been rated yet: ${unrated.slice(0, 40).map((a) => `<a href="app.html?id=${encodeURIComponent(a.id)}">${esc(a.name)}</a>`).join(", ")}${unrated.length > 40 ? ", and others" : ""}.</p>` : ""}`;
    } catch (e) { fail(out, e); }
  };

  pages.about = async function () {
    const out = $("#status-out");
    try {
      const [run, site] = await Promise.all([loadOpt("last-run.json", null), loadOpt("site.json", {})]);
      if (!run) { out.innerHTML = `<div class="empty"><p>The checker hasn't run yet. After you turn on GitHub Actions, start it once by hand (see the README); results appear here.</p></div>`; return; }
      const probs = run.problems || [];
      out.innerHTML = `<p>Last run finished ${fmtDate(run.finished)}${site.launch_date ? `. Tracking since ${fmtDate(site.launch_date)}` : ""}. It checked ${run.checked} pages: ${run.unchanged || 0} unchanged, ${run.changed || 0} changed (${run.ai_flagged || 0} with AI wording), ${run.baseline || 0} saved for the first time, and ${probs.length} with problems.</p>
        ${probs.length ? `<p class="muted">Pages with problems aren't compared until they load again. Most fixes mean updating the URL in <code>data/apps.json</code>.</p>
        <div class="table-scroll"><table class="problems"><thead><tr><th scope="col">App</th><th scope="col">Page</th><th scope="col">Problem</th></tr></thead><tbody>
        ${probs.map((p) => `<tr><td><a href="app.html?id=${encodeURIComponent(p.app_id)}">${esc(p.app_name)}</a></td><td><a href="${esc(safeUrl(p.url) || "#")}" rel="noopener noreferrer" target="_blank">${esc(p.doc)}</a></td><td>${esc(p.detail)}</td></tr>`).join("")}
        </tbody></table></div>` : ""}`;
    } catch (e) { fail(out, e); }
  };

  // ------------------------------------------------------------------ boot
  document.addEventListener("DOMContentLoaded", () => {
    const page = document.body.dataset.page;
    renderChrome({ app: "apps", change: "home", guide: "leaderboard" }[page] || page);
    if (pages[page]) pages[page]();
  });
})();
