import { DAY, TREND_DAYS } from './constants.mjs';
import { state } from './state.mjs';

// Which day a moment counts towards, as YYYY-MM-DD. Everything daily goes through this.
export const dayKey = (t) => new Date(t).toLocaleDateString('en-CA');

export const dayLabel = (k) => new Date(k + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export const dayNum = (k) => Date.parse(k + 'T00:00:00Z') / DAY;

// Lifetime overall trend over the last TREND_DAYS, from history snapshots.
export function trendPoints(name) {
  const snaps = state.history[name] ?? [];
  const cutoff = Date.now() - TREND_DAYS * DAY;
  const inRange = snaps.filter((s) => Date.parse(s.t) >= cutoff);
  const before = snaps.filter((s) => Date.parse(s.t) < cutoff).at(-1);
  return before ? [before, ...inRange] : inRange;
}

// Per-day gains over the window: one entry per day with data, vs the previous day's last snapshot.
export function dailyGains(pts) {
  const days = new Map();
  pts.forEach((s) => days.set(dayKey(s.t), s));
  const last = [...days.values()];
  return last.slice(1).map((s, i) => ({
    t: Date.parse(s.t),
    day: dayKey(s.t),
    matches: s.matches - last[i].matches,
    wins: s.wins - last[i].wins,
    kills: s.kills - last[i].kills,
    deaths: s.deaths - last[i].deaths,
  }));
}

// Longest and latest run of consecutive calendar days in a sorted list of YYYY-MM-DD keys.
export function dayRuns(keys) {
  let best = null, cur = null;
  for (const k of keys) {
    cur = cur && dayNum(k) - dayNum(cur.end) === 1 ? { ...cur, end: k, len: cur.len + 1 } : { start: k, end: k, len: 1 };
    if (!best || cur.len > best.len) best = cur;
  }
  return { best, cur };
}
