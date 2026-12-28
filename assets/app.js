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
  // Letter grades: A = the company says it doesn't train on your content, F = no real way out.
  const GRADE = { 0: "A", 1: "B", 2: "C", 3: "D", 4: "E", 5: "F" };
  const gradeOf = (n) => GRADE[parseInt(n, 10)] || "?";
  const gradeHTML = (n, big) => `<span class="grade${big ? " grade--big" : ""}" data-score="${parseInt(n, 10)}" aria-hidden="true">${gradeOf(n)}</span>`;
  function frictionHTML(score, opts) {
    opts = opts || {};
    const n = parseInt(score, 10);
    if (isNaN(n) || !FRICTION[n]) {
      return `<span class="friction friction--none"><span class="grade grade--none" aria-hidden="true">?</span><span class="friction__label">Not rated yet</span></span>`;
    }
    const label = opts.short ? "" : FRICTION[n][0];
    return `<span class="friction" data-score="${n}" title="Grade ${GRADE[n]}: ${esc(FRICTION[n][0])}. ${esc(FRICTION[n][1])}">${gradeHTML(n)}<span class="friction__label"><span class="visually-hidden">Grade ${GRADE[n]}${label ? ": " : ""}</span>${esc(label)}</span></span>`;
  }

  // One-sentence verdict, shared by the guide pages and the share cards.
  function verdict(app) {
    const n = parseInt(app.optout && app.optout.friction, 10), name = app.name, co = app.company;
    return ({
      0: `${co} says it doesn't train AI on your ${name} content.`,
      1: `${name} trains AI on your data, but there's a clear opt-out setting.`,
      2: `${name} trains AI on your data. The opt-out setting is easy to miss.`,
      3: `${name} can train AI on your data. Opting out takes a form or a support ticket.`,
      4: `${name} can train AI on your data. Opting out takes an email or a manual request.`,
      5: `${name} can use your data for AI, and there's no real way to opt out.`,
    })[n] || "";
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

  // ------------------------------------------------------------------ stats, citations, alerts, share cards
  const SITE_URL = "https://anirudhv131.github.io/PrivacyPolicyTracker/";
  const SITE_SHORT = "anirudhv131.github.io/PrivacyPolicyTracker";
  const absUrl = (path) => { try { return new URL(ROOT + path, location.href).href; } catch (e) { return SITE_URL + path; } };

  function statsOf(apps) {
    const rated = apps.filter(isRated);
    const by = (f) => rated.filter((a) => parseInt(a.optout.friction, 10) === f).length;
    const updated = rated.map((a) => a.optout.last_verified || "").sort().pop() || "";
    return { total: rated.length, none: by(5), hard: by(2) + by(3) + by(4), easy: by(1), clean: by(0), updated,
      counts: [0, 1, 2, 3, 4, 5].map(by) };
  }
  function citation(s) {
    return `AI Privacy Policy Tracker, "${s.none} of ${s.total} popular apps give users no real way to opt out of AI training," updated ${fmtDate(s.updated)}, ${SITE_URL}leaderboard.html`;
  }
  function copyText(text, btn) {
    const done = () => { if (!btn) return; const t = btn.textContent; btn.textContent = "Copied"; setTimeout(() => { btn.textContent = t; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => window.prompt("Copy this:", text));
    else window.prompt("Copy this:", text);
  }
  function wireCopy(root) {
    (root || document).querySelectorAll("[data-copy]").forEach((b) => {
      if (b.dataset.wired) return;
      b.dataset.wired = "1";
      b.addEventListener("click", () => copyText(b.dataset.copy, b));
    });
  }

  function alertsHTML(app) {
    const feed = absUrl(app ? `feeds/${app.id}.xml` : "feed.xml");
    return `<div class="alerts">
      <p class="alerts__lede">${app ? `Get told when ${esc(app.name)} changes its policy.` : "Get told when any of these apps changes its policy."}</p>
      <p class="small">Paste this feed link into a free feed-to-email service like <a href="https://blogtrottr.com/" rel="noopener noreferrer" target="_blank">Blogtrottr</a> to get each change by email, or into any RSS reader.</p>
      <div class="alerts__row"><code class="alerts__url">${esc(feed)}</code>
        <button type="button" class="btn btn--quiet" data-copy="${esc(feed)}">Copy feed link</button>
        <a class="btn btn--quiet" href="https://blogtrottr.com/" rel="noopener noreferrer" target="_blank">Open Blogtrottr</a></div>
    </div>`;
  }

  // Share cards: 1080 x 1350 images for Instagram, Stories, X and texts. Drawn in the browser, nothing uploaded.
  const CARD = { paper: "#e8ecf0", sheet: "#ffffff", ink: "#1c2533", ink2: "#4b5768", ink3: "#6b7686", red: "#b3261e", green: "#1d6a46", amber: "#8f5300", rule: "#cbd3dc" };
  const gradeColor = (n) => (n >= 4 ? CARD.red : n === 3 ? CARD.amber : CARD.green);
  function wrapLines(ctx, text, maxW) {
    const words = String(text).split(/\s+/), lines = [];
    let line = "";
    for (const w of words) {
      const t = line ? line + " " + w : w;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines;
  }
  async function drawCard(spec) {
    try { await Promise.all(["800 90px Archivo", "700 40px Archivo"].map((f) => document.fonts && document.fonts.load(f))); } catch (e) { /* fonts optional */ }
    const W = 1080, H = 1350, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d");
    const disp = (w, s) => `${w} ${s}px Archivo, "Segoe UI", Arial, sans-serif`;
    const body = (s) => `${s}px Charter, "Bitstream Charter", Georgia, serif`;
    x.fillStyle = CARD.paper; x.fillRect(0, 0, W, H);
    x.fillStyle = CARD.sheet; x.fillRect(60, 60, W - 120, H - 120);
    x.fillStyle = CARD.red; x.fillRect(100, 130, 8, H - 320);
    x.fillStyle = CARD.ink3; x.font = disp(700, 34); x.fillText("AI Privacy Policy Tracker", 150, 160);
    x.fillStyle = CARD.ink; x.font = disp(800, spec.title.length > 22 ? 64 : 84);
    let y = 270;
    for (const l of wrapLines(x, spec.title, W - 300)) { x.fillText(l, 150, y); y += spec.title.length > 22 ? 74 : 92; }
    // grade tile
    const hasList = spec.list && spec.list.length > 1;
    const g = spec.grade, gs = hasList ? 190 : 300, gx = 150, gy = y + 10;
    x.fillStyle = gradeColor(spec.score); x.fillRect(gx, gy, gs, gs);
    x.fillStyle = "#ffffff"; x.font = disp(800, Math.round(gs * 0.8)); x.textAlign = "center"; x.fillText(g, gx + gs / 2, gy + gs / 2 + gs * 0.28); x.textAlign = "left";
    x.fillStyle = CARD.ink; x.font = disp(700, 46);
    let ly = gy + 70;
    for (const l of wrapLines(x, spec.gradeLabel, W - gx - gs - 200)) { x.fillText(l, gx + gs + 40, ly); ly += 56; }
    y = gy + gs + (hasList ? 75 : 90);
    x.fillStyle = CARD.ink; x.font = body(hasList ? 40 : 46);
    for (const l of wrapLines(x, spec.line, W - 300).slice(0, 4)) { x.fillText(l, 150, y); y += hasList ? 54 : 62; }
    if (spec.sub) {
      y += 24; x.fillStyle = CARD.ink2; x.font = disp(700, 36);
      for (const l of wrapLines(x, spec.sub, W - 300).slice(0, 3)) { x.fillText(l, 150, y); y += 48; }
    }
    if (spec.list && spec.list.length) {
      y += 20;
      x.font = disp(700, 40);
      for (const it of spec.list.slice(0, Math.max(0, Math.floor((H - 205 - y) / 54)))) {
        x.fillStyle = gradeColor(it.score); x.fillRect(150, y - 36, 48, 48);
        x.fillStyle = "#ffffff"; x.textAlign = "center"; x.fillText(gradeOf(it.score), 174, y + 2); x.textAlign = "left";
        x.fillStyle = CARD.ink; x.fillText(it.name, 220, y);
        y += 54;
      }
    }
    x.fillStyle = CARD.rule; x.fillRect(150, H - 200, W - 300, 2);
    x.fillStyle = CARD.ink2; x.font = disp(700, 36); x.fillText(spec.footer || "Check your apps:", 150, H - 140);
    x.fillStyle = CARD.ink; x.font = disp(700, 38); x.fillText(SITE_SHORT, 150, H - 90);
    return new Promise((res) => c.toBlob(res, "image/png"));
  }
  window.PWCard = { draw: drawCard };
  async function shareCard(spec, filename, btn) {
    const old = btn ? btn.textContent : "";
    if (btn) btn.textContent = "Making image…";
    try {
      const blob = await drawCard(spec);
      const file = new File([blob], filename, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: spec.title, text: spec.line }); return; } catch (e) { if (e && e.name === "AbortError") return; }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { console.warn(e); alert("Sorry, this browser couldn't make the image."); }
    finally { if (btn) btn.textContent = old; }
  }
  function appCardSpec(app) {
    const n = parseInt(app.optout.friction, 10);
    return { title: app.name, grade: gradeOf(n), score: n, gradeLabel: FRICTION[n][0], line: verdict(app),
      sub: n === 0 ? "" : `How: ${app.optout.method || FRICTION[n][0]}`,
      footer: n === 0 ? "Check your other apps:" : "How to opt out, and your other apps:" };
  }
  function shareRowHTML(app) {
    return `<div class="share-row">
      <button type="button" class="btn btn--quiet" data-card="${esc(app.id)}">Share this grade</button>
      <button type="button" class="btn btn--quiet" data-copy="${esc(absUrl(`opt-out/${app.id}.html`))}">Copy link</button>
    </div>`;
  }
  function wireCards(root, byId) {
    (root || document).querySelectorAll("[data-card]").forEach((b) => {
      if (b.dataset.wired) return;
      b.dataset.wired = "1";
      b.addEventListener("click", () => { const a = byId[b.dataset.card]; if (a && isRated(a)) shareCard(appCardSpec(a), `${a.id}-ai-privacy-grade.png`, b); });
    });
    wireCopy(root);
  }

  // ------------------------------------------------------------------ layout
  const NAV = [
    ["index.html", "Changes", "home"],
    ["check.html", "Check my apps", "check"],
    ["timeline.html", "Timeline", "timeline"],
    ["apps.html", "Apps", "apps"],
    ["leaderboard.html", "Opt-out difficulty", "leaderboard"],
    ["about.html", "How it works", "about"],
  ];
  const MARK = `<svg class="brand__mark" viewBox="0 0 26 30" aria-hidden="true"><rect x="1" y="1" width="24" height="28" rx="2" style="fill:var(--sheet);stroke:var(--ink)" stroke-width="1.6"/><rect x="4.2" y="7" width="2.6" height="16" rx="1.2" style="fill:var(--red)"/><g style="stroke:var(--ink-3)" stroke-width="1.6" stroke-linecap="round"><line x1="10" y1="8.5" x2="21" y2="8.5"/><line x1="10" y1="13" x2="21" y2="13"/><line x1="10" y1="17.5" x2="18" y2="17.5"/><line x1="10" y1="22" x2="20" y2="22"/></g></svg>`;

  const KOFI = "https://ko-fi.com/aipolicytracker";
  function supportBanner(header) {
    const KEY = "pw-support-hidden";
    try { const t = parseInt(localStorage.getItem(KEY) || "0", 10); if (t && Date.now() - t < 7 * 864e5) return; } catch (e) { /* storage unavailable */ }
    const bar = document.createElement("div");
    bar.className = "support-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Support this project");
    bar.innerHTML = `<div class="wrap support-bar__inner">
      <p class="support-bar__text"><strong>This site is free and run by one college student.</strong> If it helped you, a tip keeps it checking 300 apps every day.</p>
      <a class="support-bar__btn" href="${KOFI}" rel="noopener" target="_blank">Support on Ko-fi</a>
      <button class="support-bar__close" type="button" aria-label="Hide this message">&times;</button></div>`;
    bar.querySelector(".support-bar__close").addEventListener("click", () => {
      bar.remove();
      try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { /* storage unavailable */ }
    });
    header.parentNode.insertBefore(bar, header);
  }

  // "Keep reading" block above the footer on every page: newest change, a popular app
  // with no opt-out, a third link, and a Ko-fi tip card.
  async function keepReading(page, footer) {
    const box = document.createElement("section");
    box.className = "wrap next-up";
    box.setAttribute("aria-labelledby", "next-up-h");
    const tip = `<div class="tip-card">
        <p class="tip-card__text"><strong>Did this help?</strong> AI Privacy Policy Tracker is free and built by one college student. A $3 tip keeps it checking 300 apps every day.</p>
        <a class="tip-card__btn" href="${KOFI}" rel="noopener" target="_blank">Leave a tip on Ko-fi</a></div>`;
    box.innerHTML = `<h2 id="next-up-h">Keep reading</h2><div class="next-up__grid"></div>${tip}`;
    footer.parentNode.insertBefore(box, footer);
    try {
      const [hist, appsData] = await Promise.all([loadOpt("history.json", { entries: [] }), loadOpt("apps.json", { apps: [] })]);
      const apps = (appsData.apps || []).filter(isRated);
      const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
      const slot = $("[data-share-app]");
      const here = (slot && slot.dataset.shareApp) || (page === "apps" ? param("id") : null);
      const cards = [];
      const latest = (hist.entries || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
      if (latest && page !== "timeline") {
        cards.push(`<a class="next-up__card" href="${ROOT}timeline.html#${encodeURIComponent(latest.id)}">
          <span class="next-up__kicker">Latest change, ${esc(fmtDate(latest.date))}</span>
          <span class="next-up__title">${esc(latest.headline)}</span></a>`);
      }
      const pool = POPULAR.map((id) => byId[id]).filter((a) => a && a.id !== here && parseInt(a.optout.friction, 10) >= 4);
      if (pool.length) {
        const a = pool[Math.floor(Math.random() * pool.length)];
        cards.push(`<a class="next-up__card" href="${ROOT}opt-out/${encodeURIComponent(a.id)}.html">
          <span class="next-up__kicker">Do you use ${esc(a.name)}?</span>
          <span class="next-up__title">Can you stop ${esc(a.name)} from training AI on your data?</span>
          ${frictionHTML(parseInt(a.optout.friction, 10))}</a>`);
      }
      cards.push(page === "check"
        ? `<a class="next-up__card" href="${ROOT}leaderboard.html"><span class="next-up__kicker">Ranked</span><span class="next-up__title">The hardest apps to opt out of</span></a>`
        : `<a class="next-up__card" href="${ROOT}check.html"><span class="next-up__kicker">Takes a minute</span><span class="next-up__title">Pick the apps you use and get your own grade</span></a>`);
      if (cards.length < 3 && page !== "leaderboard") {
        cards.push(`<a class="next-up__card" href="${ROOT}leaderboard.html"><span class="next-up__kicker">Ranked</span><span class="next-up__title">The hardest apps to opt out of</span></a>`);
      }
      $(".next-up__grid", box).innerHTML = cards.join("");
    } catch (e) { $(".next-up__grid", box).remove(); }
  }

  function renderChrome(page) {
    const header = $("#site-header");
    if (header) supportBanner(header);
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
        <div><p><a href="${ROOT}check.html">Check my apps</a><br><a href="${ROOT}opt-out/">Opt-out guides for every app</a><br><a href="${ROOT}press.html">For reporters: data and citations</a><br><a href="${ROOT}feed.xml">Alerts feed (RSS)</a><br><a href="${ROOT}about.html">How it works</a><br><a href="${ROOT}about.html#status">Checker status</a><br><a href="${ROOT}about.html#help">Report a missed change</a><br><a href="${KOFI}" rel="noopener">Support this project</a></p></div>
      </div>`;
      keepReading(page, footer);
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

      const st = statsOf(apps);
      const big = $("#stat-num");
      if (big) {
        big.textContent = `${st.none} of ${st.total} apps`;
        $("#stat-sub").textContent = `give you no real way to stop them using your data for AI. Another ${st.hard} make you dig for a setting, fill in a form or send an email. ${st.clean} say they don't train on your content.`;
        $("#cite-text").textContent = citation(st);
        $("#cite-copy").dataset.copy = citation(st);
        $("#stat-bars").innerHTML = [5, 4, 3, 2, 1, 0].map((n) => `<li><span class="grade" data-score="${n}" aria-hidden="true">${GRADE[n]}</span><span class="stat-bars__label">${esc(FRICTION[n][0])}</span><span class="stat-bars__track"><span class="stat-bars__fill" data-score="${n}" style="width:${(100 * st.counts[n] / Math.max(1, st.total)).toFixed(1)}%"></span></span><span class="stat-bars__n">${st.counts[n]}</span></li>`).join("");
      }
      const al = $("#alerts-home");
      if (al) al.innerHTML = alertsHTML(null);
      wireCopy(document);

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

      const pop = (a) => (POPULAR.includes(a.id) ? 0 : 1);
      const ranked = apps.filter(isRated)
        .sort((a, b) => b.optout.friction - a.optout.friction || pop(a) - pop(b) || a.name.localeCompare(b.name)).slice(0, 6);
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
      ${shareRowHTML(app)}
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
          <aside style="margin-top:1rem">${optoutCard(app)}<section class="aside-block" style="margin-top:1.5rem" aria-label="Alerts">${alertsHTML(app)}</section></aside>
        </div>`;
      wireCards(out, byId);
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
      if (app) wireCards(out, { [app.id]: app });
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

  // ------------------------------------------------------------------ check my apps
  const POPULAR = ["chatgpt", "instagram", "tiktok", "snapchat", "youtube", "google", "gmail", "facebook", "whatsapp", "reddit", "x", "discord",
    "spotify", "linkedin", "pinterest", "grammarly", "canvas", "quizlet", "duolingo", "notion", "zoom", "claude", "gemini", "meta-ai", "capcut", "amazon", "microsoft", "apple"];
  const STORE = "pw-myapps";
  function readPicks(byId) {
    let ids = (param("apps") || "").split(",").filter(Boolean);
    if (!ids.length) { try { ids = JSON.parse(localStorage.getItem(STORE) || "[]"); } catch (e) { ids = []; } }
    return new Set(ids.filter((id) => byId[id] && isRated(byId[id])));
  }
  function savePicks(set) {
    const ids = [...set];
    try { localStorage.setItem(STORE, JSON.stringify(ids)); } catch (e) { /* storage unavailable */ }
    const u = new URL(location.href);
    if (ids.length) u.searchParams.set("apps", ids.join(",")); else u.searchParams.delete("apps");
    history.replaceState(null, "", u);
  }
  function personalGrade(list) {
    const avg = list.reduce((t, a) => t + parseInt(a.optout.friction, 10), 0) / list.length;
    return Math.min(5, Math.max(0, Math.round(avg)));
  }

  pages.check = async function () {
    const res = $("#result");
    try {
      const apps = ((await load("apps.json")).apps || []).filter(isRated).sort((a, b) => a.name.localeCompare(b.name));
      const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
      const picks = readPicks(byId);
      $("#cq-label").firstChild.textContent = `Search all ${apps.length} apps `;
      const quick = $("#quick"), list = $("#pick-list"), q = $("#cq");

      function drawQuick() {
        quick.innerHTML = POPULAR.filter((id) => byId[id]).map((id) =>
          `<button type="button" class="chip" data-id="${esc(id)}" aria-pressed="${picks.has(id)}">${esc(byId[id].name)}</button>`).join("");
      }
      function drawList() {
        const term = q.value.trim().toLowerCase();
        const shown = term ? apps.filter((a) => (a.name + " " + a.company).toLowerCase().includes(term)).slice(0, 60)
          : apps.filter((a) => picks.has(a.id));
        list.innerHTML = shown.length ? shown.map((a) => `<label class="check pick"><input type="checkbox" data-id="${esc(a.id)}" ${picks.has(a.id) ? "checked" : ""}> ${esc(a.name)} <span class="small muted">${esc(a.company)}</span></label>`).join("")
          : `<p class="small muted">${term ? "No app matches that name." : "Tap the popular apps above, or search for any other app you use."}</p>`;
      }
      function drawResult() {
        const mine = [...picks].map((id) => byId[id]).sort((a, b) => b.optout.friction - a.optout.friction || a.name.localeCompare(b.name));
        if (!mine.length) {
          res.innerHTML = `<div class="empty"><h3>Your grade shows up here</h3><p>Pick the apps you use. You'll see how many of them can train AI on your data, which ones you can fix in a minute, and which ones give you no way out.</p></div>`;
          return;
        }
        const g = personalGrade(mine);
        const none = mine.filter((a) => a.optout.friction == 5), fix = mine.filter((a) => a.optout.friction >= 1 && a.optout.friction <= 4)
          .sort((a, b) => a.optout.friction - b.optout.friction), clean = mine.filter((a) => a.optout.friction == 0);
        const row = (a) => `<li>${frictionHTML(a.optout.friction, { short: true })}<span><a href="opt-out/${encodeURIComponent(a.id)}.html">${esc(a.name)}</a><span class="small muted"> ${esc(a.optout.method || FRICTION[a.optout.friction][0])}</span></span></li>`;
        const headline = none.length ? `${none.length} of your ${mine.length} apps give you no real way to opt out of AI training.`
          : fix.length ? `All ${mine.length} of your apps let you opt out, but ${fix.length} make you do it yourself.` : `None of your ${mine.length} apps say they train AI on your content.`;
        res.innerHTML = `<div class="result">
          <div class="result__top">${gradeHTML(g, true)}<div><p class="result__kicker">Your AI privacy grade</p><p class="result__line">${esc(headline)}</p></div></div>
          ${fix.length ? `<h3>Fix these first</h3><p class="small muted">Easiest first. Each link has the exact steps.</p><ul class="mylist">${fix.map(row).join("")}</ul>` : ""}
          ${none.length ? `<h3>No real way out</h3><p class="small muted">The policy doesn't offer an opt-out. Use these knowing your data can be used for AI.</p><ul class="mylist">${none.map(row).join("")}</ul>` : ""}
          ${clean.length ? `<h3>Already fine</h3><ul class="mylist">${clean.map(row).join("")}</ul>` : ""}
          <div class="share-row">
            <button type="button" class="btn btn--primary" id="share-me">Share my grade</button>
            <button type="button" class="btn btn--quiet" data-copy="${esc(location.href)}">Copy link to my results</button>
            <button type="button" class="btn btn--quiet" id="clear-me">Start over</button>
          </div>
          <section class="aside-block" style="margin-top:2rem" aria-label="Alerts">${alertsHTML(null)}</section>
        </div>`;
        $("#share-me").addEventListener("click", (e) => shareCard({
          title: "My apps' AI privacy grade", grade: GRADE[g], score: g, gradeLabel: `${mine.length} apps checked`,
          line: headline, list: mine.map((a) => ({ name: a.name, score: parseInt(a.optout.friction, 10) })), footer: "What's your grade?",
        }, "my-ai-privacy-grade.png", e.currentTarget));
        $("#clear-me").addEventListener("click", () => { picks.clear(); update(); });
        wireCopy(res);
      }
      function update() { savePicks(picks); drawQuick(); drawList(); drawResult(); }
      const toggle = (id, on) => { if (on) picks.add(id); else picks.delete(id); update(); };
      quick.addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b) toggle(b.dataset.id, !picks.has(b.dataset.id)); });
      list.addEventListener("change", (e) => { const i = e.target.closest("input[data-id]"); if (i) toggle(i.dataset.id, i.checked); });
      q.addEventListener("input", drawList);
      update();
    } catch (e) { fail(res, e); }
  };

  // ------------------------------------------------------------------ press
  pages.press = async function () {
    const out = $("#press-out");
    try {
      const apps = (await load("apps.json")).apps || [];
      const st = statsOf(apps);
      const big = apps.filter((a) => isRated(a) && a.optout.friction == 5 && POPULAR.concat(["roblox", "paypal", "uber", "walmart", "stripe", "t-mobile", "playstation"]).includes(a.id));
      out.innerHTML = `
        <section class="stat-band" aria-label="Key numbers">
          <p class="stat-band__big">${st.none} of ${st.total} apps</p>
          <p class="stat-band__sub">give users no real way to opt out of AI training. ${st.hard} more make users find a buried setting, file a form or send an email. ${st.clean} say they don't train on user content.</p>
        </section>
        <section class="section"><h2>Cite this</h2>
          <div class="cite"><p class="cite__text">${esc(citation(st))}</p><button type="button" class="btn btn--quiet" data-copy="${esc(citation(st))}">Copy citation</button></div>
          <p class="small muted">Free to quote and use with a link back. Every rating links to the company's own policy or help page, and the date it was checked.</p></section>
        <section class="section"><h2>Big apps with no real opt-out</h2>
          <ul class="mylist">${big.map((a) => `<li>${frictionHTML(5, { short: true })}<span><a href="opt-out/${encodeURIComponent(a.id)}.html">${esc(a.name)}</a> <span class="small muted">${esc(a.company)}</span></span></li>`).join("")}</ul>
          <p class="small"><a href="leaderboard.html">Full ranking of all ${st.total} apps</a></p></section>
        <section class="section"><h2>Get the data</h2>
          <div class="share-row"><button type="button" class="btn btn--quiet" id="csv">Download the ratings (CSV)</button><a class="btn btn--quiet" href="data/apps.json">Raw data (JSON)</a><a class="btn btn--quiet" href="data/changes.json">Detected changes (JSON)</a></div></section>
        <section class="section"><h2>How the grades work</h2>
          <ul class="rubric">${[5, 4, 3, 2, 1, 0].map((n) => `<li>${frictionHTML(n, { short: true })}<span><strong>${esc(FRICTION[n][0])}.</strong> ${esc(FRICTION[n][1])}</span></li>`).join("")}</ul>
          <p class="small">The daily checker and how it works are explained on <a href="about.html">How it works</a>.</p></section>
        <section class="section"><h2>Get alerts</h2>${alertsHTML(null)}</section>
        <section class="section"><h2>Contact</h2><p>Questions, corrections or a tip about a policy change: <a href="https://github.com/anirudhv131/PrivacyPolicyTracker/issues" rel="noopener noreferrer" target="_blank">open an issue on GitHub</a>. Corrections are made quickly and noted.</p></section>`;
      wireCopy(out);
      $("#csv").addEventListener("click", () => {
        const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
        const rows = [["app", "company", "category", "grade", "difficulty", "how_to_opt_out", "default", "source", "checked"]]
          .concat(apps.filter(isRated).map((a) => [a.name, a.company, a.category, gradeOf(a.optout.friction), FRICTION[a.optout.friction][0], a.optout.method, a.optout.default, a.optout.source, a.optout.last_verified]));
        const blob = new Blob([rows.map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "ai-opt-out-ratings.csv"; document.body.appendChild(a); a.click(); a.remove();
      });
    } catch (e) { fail(out, e); }
  };

  // Guide pages are plain HTML built by scripts/build_guides.py; this adds the share and alert buttons.
  pages.guide = async function () {
    const slot = $("[data-share-app]");
    if (!slot) return;
    try {
      const apps = (await load("apps.json")).apps || [];
      const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
      const app = byId[slot.dataset.shareApp];
      if (!app || !isRated(app)) return;
      slot.innerHTML = shareRowHTML(app);
      const al = $("[data-alerts-app]");
      if (al) al.innerHTML = alertsHTML(app);
      wireCards(document, byId);
    } catch (e) { console.warn(e); }
  };

  // ------------------------------------------------------------------ boot
  document.addEventListener("DOMContentLoaded", () => {
    const page = document.body.dataset.page;
    renderChrome({ app: "apps", change: "home", guide: "leaderboard", press: "" }[page] ?? page);
    if (pages[page]) pages[page]();
  });
})();
