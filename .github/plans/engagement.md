# Plan: make Squad Stats the page the squad opens every night

Twelve steps, one PR each. Steps 1 and 2 come first and can be built at the same time. After both are merged, steps 3–12 can be built in any order, by different agents, in parallel.

To hand off a step, tell an agent: *"Do step N of `.github/plans/engagement.md`. Read the shared rules first. Open a PR, don't merge it."*

## The idea

Today the page answers "who has the most wins?". That changes slowly, so there is little reason to come back. The plan adds three reasons:

1. **After a session:** "How did we do last night?" (steps 3, 11, 12)
2. **During the week:** "What are we chasing, and who's ahead?" (steps 4, 6, 7)
3. **Between matches:** "Who do we win with, and where do we drop?" (steps 5, 10)

## What the data shows

Measured on 14 Dec 2026 from `data/history.json` and the archived season.

| Finding | Consequence |
|---|---|
| This season, 50 of 68 matches (74%) sit alone between two snapshots. In the archive it is 19%, because updates were less regular. | Single-match stats are possible now, but must be labelled as partial. |
| When two players gained the same number of duo or squad matches in the same update, their wins agreed 240 times out of 241. In 84 of those, both had won. | We can infer who played together. This is the best unused data we have. |
| 265 of 1,294 archived matches (20%) were recorded between midnight and 6am Pacific. | Calendar days split sessions in two. Count "squad nights" that roll over at 6am. |
| The season needs about 28 wins and 355 kills a week from here. The five weeks from 2 Nov averaged 28 and 370. The week of 7 Dec had 9 and 196. | The goals are reachable at November's pace, but "27 behind" is discouraging. Weekly targets are a better chase. |
| "Squad wins" adds up each player's wins, so one win by a trio counts as 3. | Keep the season goal as it is. Anything new must say whether it counts player wins or shared wins. |

## Shared rules for every step

**PRs**
- Branch from the latest `main` as `engage/NN-short-name`. One step per PR. Never merge; Mark reviews and merges. Merging to `main` publishes the site.
- Don't start steps 3–12 until the steps they need are merged. Don't stack PRs.
- Edit only the files your step owns. If you need a change elsewhere, say so in the PR instead of making it.
- Never commit changes to `data/stats.json`, `data/history.json` or `data/baseline.json`. The bot rewrites them every few minutes. Discard any changes from local runs.
- The PR description says what changed, how it was checked, and anything left out.

**Code**
- Plain HTML, CSS and ES modules (`.mjs`). No framework, build step or npm dependencies. Node 22 for scripts.
- Don't start file or folder names with `_`; GitHub Pages skips them.
- Escape every player name with `esc()`. Use the existing colours, fonts and card style, and `ci(name)` for a player's colour.
- Must work at 375px wide, by touch and by keyboard, and respect `prefers-reduced-motion`.
- Handle these cases: no matches this season, one active player, a player with an `error`, a brand-new season, and a failed fetch.

**Content**
- Celebrate and compare, but never call out the worst player or someone's absence.
- Inferred lineups say "played together (inferred)" once per card. Single-match claims use only `exact` events.
- The site is public. Show nights, not the clock times people were online.

**Done means**
- `node --test` passes, the page has no console errors, and you looked at it at 375px and 1000px wide.

## Order

| Step | What | Needs | Size |
|---|---|---|---|
| 1 | Split the page into modules, add CI | – | L |
| 2 | Match engine | – | M |
| 3 | Last night card | 1, 2 | M |
| 4 | Weekly challenges | 1, 2 | M |
| 5 | Lineups | 1, 2 | M |
| 6 | Weekly crowns and head-to-head | 1, 2 | M |
| 7 | Player profiles and milestones | 1, 2 | M |
| 8 | Records by squad night | 1, 2 | S |
| 9 | Past seasons | 1 | M |
| 10 | Drop picker | 1 | S |
| 11 | Shareable night pages | 1, 2 | M |
| 12 | Recap posted to group chat | 1, 2 | M |

If you only want a few, do 1, 2, 3, 12 and 4 in that order.

---

## Step 1: Split the page into modules, add CI

**Why:** everything lives in one 50 KB `index.html`, so parallel PRs would conflict constantly.

**Owns:** `index.html`, `site/**`, `scripts/after-update.mjs`, `scripts/jobs/*`, `scripts/new-season.mjs`, `data/archive/index.json`, `.github/workflows/*`, `night/.gitkeep`, `README.md`

**Build**
- Move the CSS to `site/base.css` and shared code to `site/core/`: `state.mjs`, `format.mjs` (`esc`, `ago`, `signed`), `stats.mjs` (`weekStats`, `statsFor`), `daily.mjs` (`dailyGains`, `dayRuns`), `colors.mjs`, `tooltip.mjs`, `confetti.mjs`.
- Move each existing card to `site/features/`: `goals`, `summary`, `leaderboard`, `records`, `activity`, `kpm`, `box`, `scatter`.
- Every feature module exports `render(el, ctx)` and returns `true` if it showed something, `false` to stay hidden. `ctx` is `{ data, history, goals, season, state, now }`. A feature that throws is hidden and logged; the rest of the page still renders.
- `site/features/registry.mjs` lists features by tab, in display order. Create these stubs now (each returns `false`, with a matching empty `.css` file already linked), so later steps never touch shared files:

| Tab | Features, top to bottom |
|---|---|
| Home | `last-night`, `challenges`, `goals`, `drop` |
| Leaderboard | `goals` (only while Home is hidden), `summary`, `leaderboard` |
| Squad | `crowns`, `lineups`, `head-to-head` |
| Trends | `records`, `activity`, `kpm`, `box`, `scatter` |
| Seasons | `seasons` |

- A tab whose new features are all stubs stays hidden. Existing `goals` alone doesn't make Home appear. Once Home appears, it is the default tab.
- Add `data/archive/index.json`, listing archived season folders, because a static site can't list a directory. Make `new-season.mjs` add to it. `site/core/archive.mjs` exports `loadArchives()`, which loads them once, on first use, and skips any that fail. Steps 4, 5 and 9 use it.
- Support links: `#home`, `#board`, `#squad`, `#trends`, `#seasons`, and `#player/<name>`, which opens a stub `site/features/profile.mjs` (fall back to the leaderboard while it is a stub). Anything after `?` in the hash is passed to features as `ctx.params`. Back and forward must work.
- Add `scripts/after-update.mjs`, run after the fetch step in `update-stats.yml`. It runs `scripts/jobs/night-page.mjs`, then `scripts/jobs/chat-recap.mjs` (both stubs). A failing job logs a warning and never blocks the stats commit. Change the commit step to `git add data night`, and pass the optional secret `DISCORD_WEBHOOK_URL` to this step only.
- Add `.github/workflows/test.yml` for pull requests: read-only permissions, no secrets, runs `node --test`, loads the page in the runner's Chrome, fails if no player cards appear, and uploads 375px and 1000px screenshots as an artifact for review.

**Accept when:** the live page looks and behaves the same as before on every window, mode, sort and tab, no new tab is visible, `new-season.mjs` run in a scratch copy updates the archive index, and the update workflow still passes when run by hand after merge.

## Step 2: Match engine

**Why:** nearly every later step needs the same answers: what happened in each match, who was there, and which night was it?

**Owns:** `lib/matches.mjs`, `test/matches.test.mjs`

**Build:** pure functions with no file or network access, usable in both the browser and Node.

```js
export const SQUAD_TZ = 'America/Los_Angeles';
nightOf(t)              // 'YYYY-MM-DD' in SQUAD_TZ; the night rolls over at 6am
weekOf(t)               // the Monday of that night's week
matchEvents(history)    // [{ player, t, night, matches, wins, kills, deaths, minutes, modes, exact }]
groups(events)          // [{ t, night, mode, players, matches, wins, kills, byPlayer, exact }]
nights(events)          // [{ night, players: [{ name, matches, wins, kills, deaths }], matches, wins, kills, minutes }]
finishedNight(history, now)  // newest night with no new matches for 45+ minutes, or null
```

- An event is the difference between two neighbouring snapshots of one player. Skip pairs with no new matches. `exact` means exactly one match.
- `modes` has solo, duo, squad and `other` (overall minus the three). It is `null` if either snapshot lacks mode data.
- To find groups: cluster events whose `t` is within 90 seconds of the cluster's first event. Within a cluster and mode (duo or squad), collect players with the same match count. Duo needs exactly 2 players and squad needs 2–4; otherwise drop it as ambiguous. Then drop it if the win counts differ.
- Totals are player totals. For shared wins, use `groups().wins`.
- Never invent a split: an event covering 4 matches stays one event with `matches: 4`.

**Accept when** tests on `data/archive/2026-11-01_2026-12-05/history.json` give:
- 1,294 matches in total.
- Night 2026-12-01: 3 players, 12 wins, 125 kills, 33 matches.
- Week of 2026-11-02: 45 wins, 649 kills, 240 matches.
- Duo and squad combined, exact lineup only: Chopstix_02 + Kaiser2007 + Quietkoala5 64 matches and 17 wins; Chopstix_02 + Quietkoala5 44 and 7; CoolStoryDawg + Kaiser2007 54 and 9.

Also test daylight-saving changes, empty history, a single snapshot and an ambiguous four-player duo cluster. These results must not depend on the machine's timezone.

---

## Step 3: Last night card

**Why:** this is the main reason to open the page the next day.

**Owns:** `site/features/last-night.{mjs,css}`, `test/last-night.test.mjs`

**Build**
- The newest night with matches, titled "Tonight so far", "Last night" or the date, depending on its age and whether it has finished.
- Shared wins, kills and matches, and how the night ranks: "3rd-best kill night this season".
- Each player's matches, kills and wins, with one highlight each. Pick from: most kills, best kills per match (3+ matches), biggest single match (`exact` only), most improved on their own lifetime kills per match.
- Arrows to step back through earlier nights this season, and a Share button (Web Share, falling back to copying the link). The link is `/night/YYYY-MM-DD/` if that page exists, otherwise `/#home`.

**Accept when:** 2026-12-13 shows 3 players, 19 matches and 61 kills, every player who played has a highlight, and a one-player night reads naturally.

## Step 4: Weekly challenges

**Why:** a season goal is 80 days away. A weekly one can be won tonight.

**Owns:** `site/features/challenges.{mjs,css}`, `test/challenges.test.mjs`

**Build**
- Three challenges a week, Monday 6am to Monday 6am, with nothing to maintain by hand:
  1. **Volume:** squad kills, or player wins.
  2. **Teamwork:** shared wins as a trio or bigger, or nights with 3+ players.
  3. **Personal:** a number of players beating their own lifetime kills per match this week (5+ matches).
- Choose from a fixed pool using the week's date, so everyone sees the same three.
- Volume and teamwork targets are the median of the last 4 weeks with matches, plus 10%, rounded up. Use only data from before the week began, so targets never move mid-week. Include the latest archived season when this one has fewer than 4 weeks.
- Show progress, each player's contribution, days left, and a row of past weeks with how many were completed. Reuse the gold style and confetti from `goals`, once per challenge per browser.

**Accept when:** the same week always gives the same challenges and targets, and tests cover a new season, a week with no play and a completed challenge.

## Step 5: Lineups

**Why:** "Which of us win together?" starts arguments, and no other tracker shows it for your squad.

**Owns:** `site/features/lineups.{mjs,css}`, `test/lineups.test.mjs`

**Build**
- Every duo, trio and full squad that has played together, with matches, shared wins, win % and kills per match. Switch between this season and all time (all time includes archives).
- Rank only lineups with 10+ matches. List the rest under "Needs more games", with the number to go.
- For each player, "Best with": the teammate they have the highest win % with, over 10+ matches in any lineup.
- A "Try this one" suggestion: the lineup with the fewest games together among players active in the last 14 days.

**Accept when:** archive numbers match step 2's tests, the card says lineups are inferred, and small samples never rank first.

## Step 6: Weekly crowns and head-to-head

**Why:** season leaders rarely change. A weekly title gives everyone a fresh start.

**Owns:** `site/features/crowns.{mjs,css}`, `site/features/head-to-head.{mjs,css}`, `test/crowns.test.mjs`

**Build**
- **Crowns:** each week, one each for kills per match, win %, and biggest improvement on your own lifetime kills per match (5+ matches for all three). Show the current leaders with the gap to second, last week's winners, and crowns won this season. Ties share the crown.
- **Head-to-head:** pick two players and compare wins, kills per match, K/D and win % for the week, season and lifetime. Add the number of nights both played and who had more kills on each. Link as `#squad?h2h=A,B`.

**Accept when:** crowns for a past week never change, each has at least 2 eligible players or says it's still open, and the comparison fits at 375px.

## Step 7: Player profiles and milestones

**Why:** everyone looks themselves up first.

**Owns:** `site/features/profile.{mjs,css}`, `test/profile.test.mjs`

**Build**
- `#player/<name>`: season and lifetime numbers, personal bests (night, week and biggest `exact` match), and current streaks.
- **Next milestones:** the nearest round lifetime numbers for wins, kills and matches. Example: 1,580 wins is "20 to go" to 1,600. Steps of 50 below 1,000, 100 up to 10,000, then 500.
- **Badges:** about 12, earned from real data and dated when first earned, such as "10-kill match", "5 wins in a night" and "Won with every teammate". Show locked ones with progress.
- Share button with the profile link. Names match without regard to case. Unknown names show a friendly message.

**Out of scope:** links from leaderboard cards. List that as a one-line follow-up in the PR.

**Accept when:** all five players load, including one with no matches this season, and badge dates stay the same on reload.

## Step 8: Records by squad night

**Why:** sessions that cross midnight are split today, so records and streaks come out wrong.

**Owns:** `site/core/daily.mjs`, `site/features/records.{mjs,css}`, `test/records.test.mjs`

**Build**
- Group `dailyGains` by `nightOf` instead of the viewer's calendar day. This also updates the heatmap, trends and consistency cards.
- Add records for most kills in a single match (`exact` only) and best shared night.
- Reword "day" to "night" where it applies. Replace the footnote that says single games can't be tracked: many can, when an update lands between matches.

**Accept when:** records are the same in any browser timezone, a session from 10pm to 2am counts as one night, and the PR lists every record that changed, before and after.

## Step 9: Past seasons

**Why:** finished seasons are archived, then never seen again.

**Owns:** `site/features/seasons.{mjs,css}`, `test/seasons.test.mjs`

**Build**
- For each past season: final standings, goals hit or missed, and the season's leaders. Last season finished with 147 player wins against a goal of 100 (hit), and 1,944 kills against 2,000 (missed).
- "This time last season": wins and kills at the same number of days in. Leave it out if the archive has no snapshot near both dates.
- Load archives with `loadArchives()`, only when the tab opens.

**Accept when:** last season's numbers match its archived `stats.json`, and the tab survives a missing archive file.

## Step 10: Drop picker

**Why:** it's useful between matches, when everyone already has a phone in hand.

**Owns:** `site/features/drop.{mjs,css}`, `test/drop.test.mjs`

**Build**
- A "Where we dropping?" button that picks a random named location from `https://fortnite-api.com/v1/map` (public, no key, about 6 KB) and marks it on the map image.
- Don't repeat the last 3 picks. Allow vetoing places, saved in the browser. Skip the animation for reduced motion.
- Fetch only when the button is first pressed, and cache for the visit. If it fails, say so and offer a retry.

**Accept when:** marker positions are checked against at least 4 named places on the map image, and the rest of Home works with the API blocked.

## Step 11: Shareable night pages

**Why:** a link with a fresh picture gets opened. Today every link shows the same image, whatever chat app you use.

**Owns:** `scripts/jobs/night-page.mjs`, `scripts/templates/night-card.html`, `test/night-page.test.mjs`

**Build**
- When `finishedNight` returns a night with 3+ matches, write `night/YYYY-MM-DD/index.html` and a 1200×630 `card.png`, rendered with the runner's Chrome.
- The page has its own title, description and preview image, shows the card and links to the site. It must be plain HTML, because chat apps don't run scripts when making previews.
- Skip nights that are already up to date, and rebuild if more matches arrive. Keep each image under 150 KB. Don't create pages for nights before this ships.

**Accept when:** running twice changes nothing the second time, a missing Chrome doesn't block the stats commit, and the PR shows a sample card for 2026-12-13.

## Step 12: Recap posted to group chat

**Why:** people forget to visit pages, but they read the group chat. I expect this to bring people back more than anything else here.

**Owns:** `scripts/jobs/chat-recap.mjs`, `data/posted.json`, `test/chat-recap.test.mjs`

**Build**
- When `finishedNight` returns a night with 3+ matches, post one message to a Discord webhook: shared wins, kills, the top performer, any milestone passed, and a link (the night page if it exists, otherwise the home page).
- On the first run of a new week, post last week's totals and leaders.
- Save the night and message ID in `data/posted.json`. If the squad plays on after the recap, edit that message instead of posting again.
- Do nothing if `DISCORD_WEBHOOK_URL` is missing. Never log the URL. Disable mentions. On first run, don't post old nights.
- Add a `--dry-run` flag that prints the message. Test against a fake server, never the real webhook.

**Mark's part:** create a webhook in the Discord channel and add it as `DISCORD_WEBHOOK_URL` in the repo's `Prod` environment.

**Accept when:** tests cover first run, repeat run, edited recap, webhook failure and missing secret, and the PR includes sample messages.

---

## Left out on purpose

- **Voting, predictions and reactions.** They need somewhere to save data and a way to stop strangers writing to it. Revisit if the squad uses what's here.
- **More charts.** Trends already has five cards, and none of them bring people back.
- **Item shop.** Fortnite already shows it, and it isn't about your squad.
- **Updating more often than every 10 minutes.** It would make more matches `exact`, but each update is a commit and a site rebuild, and GitHub Pages has a soft limit of 10 builds an hour.

## How to tell if it worked

The site has no visitor tracking and this plan doesn't add any. Four weeks after steps 3, 4 and 12 are live, compare:
- Nights a week with 3+ players (38 of 59 recorded nights in the archive).
- Matches a week (137 on average over the five weeks from 2 Nov).
- Whether people share or reply to recaps in the chat. This is the best sign, since play also rises and falls with holidays and new seasons.
