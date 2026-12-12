# PolicyWatch

PolicyWatch is a website that checks the Privacy Policies and Terms of Service of 100+ consumer, workplace and EdTech apps every day. When a company changes its wording about **AI, machine learning or model training**, the site shows:

- the exact text that changed, with additions in green and removals in red
- how serious the change looks (High, Medium, Low or Info)
- how hard it is to opt out (1 = one click … 5 = no real opt-out)
- a direct link to the opt-out page, plus step-by-step instructions

It also has a **Timeline** of major AI policy changes going back to 2023, each with sources.

Everything runs on GitHub for free. You don't need to install anything on your computer.

---

## Part 1: Put it online (about 15 minutes)

You'll do everything in your web browser.

### Step 1. Make a GitHub account
Go to **github.com** and sign up (it's free). If you already have an account, sign in.

### Step 2. Create a new repository
A "repository" (repo) is just a folder on GitHub.

1. Click the **+** in the top-right corner, then **New repository**.
2. **Repository name:** `policywatch` (or any name you like).
3. Choose **Public**. GitHub Pages hosting is free for public repositories.
4. Leave everything else as it is and click **Create repository**.

### Step 3. Upload the files
1. On your computer, **unzip** `policywatch.zip`. You'll get a folder called `policywatch`.
2. On your new repo's page, click the link that says **uploading an existing file**.
3. Open the `policywatch` folder on your computer, select **everything inside it** (not the folder itself), and drag it all onto the GitHub page.

   > ⚠️ **The hidden `.github` folder.** This folder makes the daily check run, and computers hide folders whose names start with a dot.
   > - **Mac:** in Finder, press **Cmd + Shift + .** (period) to show hidden files, then select everything again, including `.github`.
   > - **Windows:** in File Explorer, click **View → Show → Hidden items**.
   >
   > If it still doesn't upload, that's fine. Step 3b shows how to add it by hand.

4. Wait for all the files to finish uploading, then click the green **Commit changes** button at the bottom.

### Step 3b. Check that the `.github` folder made it
On your repo's main page, look for a folder called **`.github`** in the file list.

**If it's missing**, add it by hand:
1. Click **Add file → Create new file**.
2. In the name box, type exactly: `.github/workflows/scrape.yml` (typing the `/` creates the folders).
3. On your computer, open `policywatch/.github/workflows/scrape.yml` in a text editor (Notepad or TextEdit), copy everything, and paste it into the big box on GitHub.
4. Click **Commit changes…** and then **Commit changes** again.

### Step 4. Turn on the website (GitHub Pages)
1. In your repo, click **Settings** (the tab with the gear icon).
2. In the left menu, click **Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Under **Branch**, choose **main** and **/ (root)**, then click **Save**.
5. Wait 1–2 minutes and refresh. A box at the top will show your site's address, something like `https://YOUR-NAME.github.io/policywatch/`.

Your site is live now, with three made-up example changes so you can see how it looks.

### Step 5. Let the daily check save its results
1. Still in **Settings**, click **Actions → General** in the left menu.
2. Scroll down to **Workflow permissions**.
3. Choose **Read and write permissions** and click **Save**.

### Step 6. Run the first check by hand
1. Click the **Actions** tab at the top of your repo.
2. If you see a button saying workflows are disabled, click it to enable them.
3. In the left list, click **Daily policy check**.
4. Click **Run workflow** (on the right), then the green **Run workflow** button.
5. Wait about 10–25 minutes. A yellow dot means it's running, a green check means it finished, and a red X means something went wrong (see Troubleshooting).

On this first run, the checker saves a "baseline" copy of every policy and removes the example changes. **From the next day on**, any edit to a policy shows up on the site automatically. After that it runs on its own every day at about 5am US Eastern time.

🎉 **You're done.** Visit your site's address from Step 4.

---

## Part 2: Everyday tasks (all done on the GitHub website)

To edit any file: open it in your repo, click the **pencil icon ✏️** (top-right of the file), make your change, then click **Commit changes**. The site updates within a minute or two.

> **Watch your commas and quotes.** The data files are JSON, which is strict: every item in a list is separated by a comma, but there's no comma after the last one, and all text goes in "double quotes". If you break a file, the next daily check stops with a message saying which file is broken, so you'll know where to look. You can paste a file into **jsonlint.com** to find the mistake.

### Review a detected change
New changes show as **"Automated, not yet reviewed"**. After you've read the change and the live page:

1. Open `data/changes.json`.
2. Find the change (search for the app's name with Ctrl+F or Cmd+F).
3. Change `"reviewed": false` to `"reviewed": true`.
4. Optionally, write a short note inside the quotes after `"reviewer_note":`, for example: `"reviewer_note": "Confirmed: new clause allows training on uploaded files."`
5. If the automatic severity is wrong, you can change `"severity"` to `"High"`, `"Medium"`, `"Low"` or `"Info"`.

### Add or fix opt-out instructions for an app
Opt-out info is always entered by a person, never guessed by the software. Open `data/apps.json`, find the app, and replace `"optout": null` with something like this:

```json
"optout": {
  "friction": 2,
  "method": "Account setting",
  "url": "https://example.com/settings/privacy",
  "steps": [
    "Open Settings, then Privacy.",
    "Turn off 'Use my data to improve AI'."
  ],
  "default": "Opted in",
  "regions": "All regions",
  "retroactive": "No (future data only)",
  "source": "https://example.com/help/ai-data",
  "notes": "",
  "last_verified": "2026-12-12",
  "verified": true
}
```

**Friction scale:** 1 = clear one-click toggle · 2 = toggle exists but buried · 3 = web form or support ticket · 4 = must email the company · 5 = no real opt-out (or only for some regions or account types).

Several apps already have opt-out info taken from news reports, marked `"verified": false`. Check them and switch them to `true` once you've confirmed the steps yourself.

### Track a new app
In `data/apps.json`, copy an existing app block (from `{` to its matching `}`), paste it after another app, add a comma between them, and edit it:

```json
{
  "id": "newapp",
  "name": "NewApp",
  "company": "NewApp Inc.",
  "category": "consumer",
  "homepage": "https://newapp.example",
  "documents": [
    { "type": "privacy", "label": "Privacy Policy", "url": "https://newapp.example/privacy", "active": true },
    { "type": "tos", "label": "Terms of Service", "url": "https://newapp.example/terms", "active": true }
  ],
  "optout": null,
  "verified": false
}
```

- `id`: short, lowercase, no spaces, and unique.
- `category`: `consumer`, `workplace` or `edtech`.
- `type`: `privacy`, `tos` or `ai`. Each type can be used only once per app.

### Stop checking a page
Change that document's `"active": true` to `"active": false`.

### Fix a broken link
The **How it works** page on your site has a **Checker status** section listing every page that failed on the last run and why. Most fixes mean finding the company's current policy URL and updating it in `data/apps.json`.

> The URLs were filled in as a starting point, and every app is marked `"verified": false`. Expect a handful to show as broken on the first run. That's normal; just update them.

### Add an event to the Timeline
Open `data/history.json` and add an entry to the `entries` list. **Every entry needs at least one real source link.**

```json
{
  "id": "companyname-2026-12",
  "date": "2026-12-12",
  "company": "Company Name",
  "app_ids": ["companyname"],
  "category": "consumer",
  "headline": "Short headline of what happened",
  "summary": "Two or three sentences in your own words.",
  "what_changed": "One line on what the policy now allows",
  "outcome": "In effect / Reversed / Paused",
  "impact": "High",
  "direction": "expands",
  "major": true,
  "sources": [
    { "title": "Publication: Article title", "url": "https://..." }
  ],
  "verified": true
}
```

- `date` can be a full date (`2026-12-12`) or just a month (`2026-12`).
- `impact`: `High`, `Medium`, `Low` or `Info`.
- `direction`: `expands`, `restricts` or `clarifies`.
- `app_ids` links the entry to app pages (use the ids from `apps.json`).

The 23 historical entries included were researched from news reports and company announcements, with sources attached. They're marked `"verified": false` so you can double-check each one before relying on it.

### Reset a page's saved copy
If a company redesigns its policy page and the checker keeps reporting a "suspicious shrink", delete that page's file in `data/snapshots/` (it's named `appid__type.txt`). The next run saves a fresh baseline.

### Check just a few apps
**Actions → Daily policy check → Run workflow**, then type app ids into the box (for example `slack,zoom`).

---

## Troubleshooting

| Problem | Fix |
|---|---|
| The site shows "The data didn't load" | Make sure the `data` folder was uploaded. If you opened `index.html` straight from your computer, that's expected: browsers block it, and it works on GitHub Pages. |
| Pages shows a 404 | Wait a few minutes after Step 4, and check that Settings → Pages says the branch is **main** and the folder is **/ (root)**. |
| Action fails with "Permission denied" or "403" when saving | Redo Step 5 (Read and write permissions). |
| Action fails with "is not valid JSON" | You have a typo in a data file. The message names the file. Paste it into jsonlint.com to find the error. |
| No "Daily policy check" in the Actions tab | The `.github` folder didn't upload. See Step 3b. |
| The daily check stopped running | GitHub pauses scheduled jobs in repos with no activity for 60 days. Go to Actions → Daily policy check → **Enable workflow**. |
| A page shows "Blocked by a bot check" | Some sites block automated visitors. PolicyWatch skips them on purpose and never tries to get around these checks. You can review those pages by hand. |

---

## How it works (for the curious)

- **The website** is plain HTML, CSS and JavaScript (`index.html`, `assets/`), with no build step and no frameworks. It reads the JSON files in `data/`.
- **The checker** is `scripts/scrape.py`. It runs only on GitHub's servers, via `.github/workflows/scrape.yml`. For each page it:
  - follows `robots.txt` and waits at least 5 seconds between requests to the same site;
  - extracts the policy text, ignoring menus, cookie banners and "last updated" dates;
  - compares it paragraph by paragraph and word by word with yesterday's copy;
  - flags AI and training wording, and treats a removed promise ("we will **never** train…") as High severity;
  - asks the Wayback Machine to archive the changed page.
- **Data files:**
  - `data/apps.json`: the apps, URLs and opt-out info (edited by you)
  - `data/history.json`: Timeline entries (edited by you)
  - `data/changes.json` and `data/changes/*.json`: detected changes (written by the checker; you edit review status)
  - `data/snapshots/`: the last saved copy of each page
  - `data/state.json`, `data/last-run.json`, `data/site.json`: checker bookkeeping

## Please be responsible
- This site tracks public pages. Keep the polite request settings as they are.
- Automated flags can be wrong. That's why every flag is labeled "not yet reviewed" until a person checks it.
- Nothing on the site is legal advice. If you plan to publicize findings about specific companies, consider having a lawyer review your process first.
