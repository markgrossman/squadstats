# Squad Stats

Static Fortnite stats page. A GitHub Action fetches stats from fortnite-api.com and commits `data/stats.json` and `data/history.json`; the page just reads those files.

## Setup
1. Push this repo to GitHub.
2. Settings → Secrets and variables → Actions → add `FORTNITE_API_KEY` (the key from dash.fortnite-api.com, used as-is).
3. Settings → Pages → deploy from the `main` branch, root folder.
4. Actions tab → "Update stats" → Run workflow to populate data immediately.
5. Edit `players.json` to add friends (`accountType`: `epic`, `psn` or `xbl`). Each player must have career stats set to public in Fortnite's privacy settings.

## Each new season
1. Run `node scripts/new-season.mjs START END` (`YYYY-MM-DD`). It archives the finished season under `data/archive/`, restarts season totals, weekly numbers, trends and records from zero, and writes `season.json`.
2. Set new targets in `goals.json`.
3. Commit and push.

The stats API doesn't report season dates and may keep returning last season's totals for a while. `data/baseline.json` holds the totals at reset time and the fetch script subtracts them until the API rolls over.

## Keeping it fresh
The workflow has a `*/10` cron, but GitHub throttles scheduled workflows on busy runners, so in practice they can land hours apart. For reliable updates, have an external scheduler (cron-job.org, a Cloudflare Worker cron, etc.) trigger the workflow every 10–15 minutes:

```
POST https://api.github.com/repos/markgrossman/squadstats/actions/workflows/update-stats.yml/dispatches
Authorization: Bearer <fine-grained token with Actions: read & write on this repo>
Accept: application/vnd.github+json
Body: {"ref":"main"}
```

`stats.json` carries two timestamps: `updatedAt` (numbers last changed) and `checkedAt` (last successful check, refreshed at most every 30 minutes to avoid commit spam). The page shows both.

## How the page is put together
There is no build step: `index.html` loads `site/app.mjs`, which loads everything else.

- `site/core/` holds shared code: stats, dates, colors, links, tooltips.
- `site/features/` holds one module per card. `registry.mjs` lists which cards each tab shows and describes what a card module exports. A card marked `stub` isn't built yet and stays hidden, and so does a tab with nothing but stubs.
- `data/archive/index.json` lists finished seasons. `new-season.mjs` keeps it up to date.
- `scripts/after-update.mjs` runs after each stats update, for extras that must not hold up the stats commit.

## Local test
```
FORTNITE_API_KEY=your-key node scripts/fetch-stats.mjs
python3 -m http.server
```

## Tests
Both run on every pull request, which also saves screenshots you can download from the run's summary page.
```
node --test
node scripts/check-page.mjs /tmp/screenshots   # opens every tab in Chrome
```
