// Works out matches, squad nights and lineups from the lifetime totals in
// data/history.json. Pure functions: used by both the page and Node scripts.

// Everyone in the squad plays on Pacific time.
export const SQUAD_TZ = 'America/Los_Angeles';
const ROLLOVER_HOUR = 6;
const SAME_RUN_MS = 90 * 1000; // one fetch run stamps all players within seconds
const FINISHED_MS = 45 * 60 * 1000;
const DAY = 864e5;
const MODES = ['solo', 'duo', 'squad'];

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: SQUAD_TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric',
});
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// The squad night a moment belongs to, as YYYY-MM-DD. Nights run 6am to 6am on
// the wall clock, so they stay right when daylight saving changes.
export function nightOf(t) {
  const p = Object.fromEntries(clock.formatToParts(new Date(t)).map(({ type, value }) => [type, Number(value)]));
  return isoDay(Date.UTC(p.year, p.month - 1, p.day) - (p.hour < ROLLOVER_HOUR ? DAY : 0));
}

// The Monday (YYYY-MM-DD) of the week that moment's night falls in.
export function weekOf(t) {
  const ms = Date.parse(nightOf(t) + 'T00:00:00Z');
  return isoDay(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY);
}

const STATS = ['matches', 'wins', 'kills', 'deaths'];
const diff = (a, b) => Object.fromEntries(STATS.map((k) => [k, (b[k] ?? 0) - (a[k] ?? 0)]));

function modeGains(a, b, overall) {
  if (!MODES.every((m) => a.modes?.[m] && b.modes?.[m])) return null;
  const out = Object.fromEntries(MODES.map((m) => [m, diff(a.modes[m], b.modes[m])]));
  // Modes the API only counts in the overall total.
  out.other = Object.fromEntries(STATS.map((k) => [k, overall[k] - MODES.reduce((n, m) => n + out[m][k], 0)]));
  return out;
}

// One event per pair of neighbouring snapshots with new matches, oldest first.
// `t` is when the matches were recorded. `exact` events cover a single match;
// others cover several and can't be split further.
export function matchEvents(history) {
  const out = [];
  for (const [player, snaps] of Object.entries(history ?? {})) {
    for (let i = 1; i < snaps.length; i++) {
      const a = snaps[i - 1], b = snaps[i];
      const gain = diff(a, b);
      if (!(gain.matches > 0)) continue;
      out.push({
        player,
        t: Date.parse(b.t),
        night: nightOf(b.t),
        ...gain,
        minutes: (b.minutesPlayed ?? 0) - (a.minutesPlayed ?? 0),
        modes: modeGains(a, b, gain),
        exact: gain.matches === 1,
      });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

// Lineups, inferred: players whose duo or squad totals grew by the same number of
// matches and wins in the same fetch run. `matches` and `wins` are shared (a trio
// win counts once); `kills` is the lineup's total, split out in `byPlayer`.
export function groups(events) {
  const runs = [];
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    const run = runs.at(-1);
    if (run && e.t - run[0].t <= SAME_RUN_MS) run.push(e);
    else runs.push([e]);
  }
  const out = [];
  for (const run of runs) {
    for (const mode of ['duo', 'squad']) {
      const byCount = new Map();
      for (const e of run) {
        const n = e.modes?.[mode].matches;
        if (n > 0) byCount.set(n, [...(byCount.get(n) ?? []), e]);
      }
      for (const [matches, es] of byCount) {
        // More players than the mode allows means we can't tell who was with whom.
        if (es.length < 2 || es.length > (mode === 'duo' ? 2 : 4)) continue;
        const wins = es[0].modes[mode].wins;
        if (es.some((e) => e.modes[mode].wins !== wins)) continue;
        const members = [...es].sort((a, b) => (a.player < b.player ? -1 : 1));
        out.push({
          t: run[0].t,
          night: run[0].night,
          mode,
          players: members.map((e) => e.player),
          matches,
          wins,
          kills: members.reduce((n, e) => n + e.modes[mode].kills, 0),
          byPlayer: Object.fromEntries(members.map((e) => [e.player, { kills: e.modes[mode].kills, deaths: e.modes[mode].deaths }])),
          exact: matches === 1,
        });
      }
    }
  }
  return out;
}

// Totals per squad night, oldest first. These add up every player's numbers, so a
// trio win counts three times; use groups() for shared wins.
export function nights(events) {
  const byNight = new Map();
  for (const e of events) {
    if (!byNight.has(e.night)) byNight.set(e.night, { night: e.night, players: new Map(), matches: 0, wins: 0, kills: 0, minutes: 0 });
    const n = byNight.get(e.night);
    if (!n.players.has(e.player)) n.players.set(e.player, { name: e.player, matches: 0, wins: 0, kills: 0, deaths: 0 });
    const p = n.players.get(e.player);
    for (const k of STATS) p[k] += e[k];
    for (const k of ['matches', 'wins', 'kills', 'minutes']) n[k] += e[k];
  }
  return [...byNight.values()]
    .sort((a, b) => (a.night < b.night ? -1 : 1))
    .map((n) => ({ ...n, players: [...n.players.values()] }));
}

// The newest night (YYYY-MM-DD) if the squad seems done with it: nothing new
// recorded for 45 minutes. Null while they're still playing, or with no matches.
export function finishedNight(history, now = Date.now()) {
  const last = matchEvents(history).at(-1);
  return last && Number(new Date(now)) - last.t >= FINISHED_MS ? last.night : null;
}
