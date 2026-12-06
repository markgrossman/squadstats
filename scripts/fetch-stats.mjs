// Fetches stats for every player in players.json and writes data/stats.json
// and data/history.json. Run by .github/workflows/update-stats.yml.
import { readFile, writeFile } from 'node:fs/promises';
import { ZERO_MODES, sinceReset } from './season-baseline.mjs';

const KEY = process.env.FORTNITE_API_KEY;
if (!KEY) {
  console.error('FORTNITE_API_KEY is not set');
  process.exit(1);
}

const API = 'https://fortnite-api.com/v2/stats/br/v2';
const STATS_PATH = 'data/stats.json';
const HISTORY_PATH = 'data/history.json';
const BASELINE_PATH = 'data/baseline.json';

const readJson = async (path, fallback) => {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWindow(player, timeWindow) {
  const url = new URL(API);
  url.searchParams.set('name', player.name);
  url.searchParams.set('accountType', player.accountType ?? 'epic');
  url.searchParams.set('timeWindow', timeWindow);
  const res = await fetch(url, { headers: { Authorization: KEY } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`${res.status} ${body.error ?? res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return body.data;
}

// Keep only the fields the site uses, so diffs stay small.
const pick = (m) =>
  m && {
    wins: m.wins,
    kills: m.kills,
    deaths: m.deaths,
    matches: m.matches,
    kd: m.kd,
    winRate: m.winRate,
    minutesPlayed: m.minutesPlayed,
    score: m.score,
  };

const modes = (d) => ({
  overall: pick(d?.stats?.all?.overall),
  solo: pick(d?.stats?.all?.solo),
  duo: pick(d?.stats?.all?.duo),
  squad: pick(d?.stats?.all?.squad),
});

const players = await readJson('players.json', []);
const previous = await readJson(STATS_PATH, { players: [] });
const history = await readJson(HISTORY_PATH, {});
const baseline = await readJson(BASELINE_PATH, {});
// The API's spelling of a name can differ from players.json (chop_stix02 comes back
// as Chopstix_02), so match saved entries on the configured name, or failing that
// ignore case and underscores.
const key = (name) => name.toLowerCase().replaceAll('_', '');
const prevByName = new Map(previous.players.map((p) => [key(p.configName ?? p.name), p]));

const out = [];
for (const player of players) {
  const old = prevByName.get(key(player.name));
  try {
    const lifetime = await fetchWindow(player, 'lifetime');
    await sleep(500);
    // The API 404s for a player with no matches in the current season; that's zeros, not an error.
    const season = await fetchWindow(player, 'season').catch((err) => {
      if (err.status === 404) return null;
      throw err;
    });
    await sleep(500);
    const entry = {
      name: lifetime.account.name,
      configName: player.name,
      accountType: player.accountType ?? 'epic',
      level: lifetime.battlePass?.level ?? null,
      lifetime: modes(lifetime),
      season: sinceReset(baseline, lifetime.account.name, season ? modes(season) : ZERO_MODES()),
    };
    out.push(entry);

    // History: append a snapshot when the player has played new matches (or
    // when the last snapshot predates per-mode tracking).
    const o = entry.lifetime.overall;
    const snaps = (history[entry.name] ??= []);
    const last = snaps.at(-1);
    if (o && (!last || last.matches !== o.matches || !last.modes)) {
      const slim = (m) => m && { matches: m.matches, wins: m.wins, kills: m.kills, deaths: m.deaths };
      snaps.push({
        t: new Date().toISOString(),
        matches: o.matches,
        wins: o.wins,
        kills: o.kills,
        deaths: o.deaths,
        minutesPlayed: o.minutesPlayed,
        modes: {
          solo: slim(entry.lifetime.solo),
          duo: slim(entry.lifetime.duo),
          squad: slim(entry.lifetime.squad),
        },
      });
    }
  } catch (err) {
    console.warn(`${player.name}: ${err.message}`);
    // Keep last known good data and flag the error.
    out.push({
      ...(old ?? { name: player.name, accountType: player.accountType ?? 'epic' }),
      configName: player.name,
      error: err.message,
    });
  }
}

// updatedAt = when the numbers last changed; checkedAt = when we last asked the API.
// Only touch stats.json when something changed, or when the recorded check time is
// getting old, so frequent cron runs don't create a commit every time.
const CHECK_REFRESH_MS = 30 * 60 * 1000;
const now = new Date();
const changed = JSON.stringify(previous.players) !== JSON.stringify(out);
const lastChecked = Date.parse(previous.checkedAt ?? previous.updatedAt ?? '') || 0;
if (changed || now - lastChecked > CHECK_REFRESH_MS) {
  await writeFile(
    STATS_PATH,
    JSON.stringify(
      {
        updatedAt: changed ? now.toISOString() : previous.updatedAt ?? now.toISOString(),
        checkedAt: now.toISOString(),
        players: out,
      },
      null,
      2,
    ) + '\n',
  );
}
await writeFile(HISTORY_PATH, JSON.stringify(history, null, 1) + '\n');
await writeFile(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n');
