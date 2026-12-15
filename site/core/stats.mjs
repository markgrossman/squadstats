import { DAY } from './constants.mjs';
import { state } from './state.mjs';

// History snapshots hold lifetime totals; older ones only have overall.
export const snapMode = (snap, mode) => (mode === 'overall' ? snap : snap.modes?.[mode]);

export function weekStats(name, mode) {
  const snaps = (state.history[name] ?? []).filter((s) => snapMode(s, mode));
  if (!snaps.length) return null;
  const cutoff = Date.now() - 7 * DAY;
  // Baseline = latest snapshot at or before the cutoff, else the earliest we have.
  const base = [...snaps].reverse().find((s) => Date.parse(s.t) <= cutoff) ?? snaps[0];
  const cur = snapMode(snaps.at(-1), mode);
  const b = snapMode(base, mode);
  const d = (k) => cur[k] - b[k];
  const matches = d('matches');
  return {
    wins: d('wins'), kills: d('kills'), matches,
    kd: d('deaths') > 0 ? d('kills') / d('deaths') : d('kills'),
    winRate: matches ? (d('wins') / matches) * 100 : 0,
    since: Date.parse(base.t),
  };
}

export function statsFor(p, win = state.window, mode = state.mode) {
  const m = win === 'week' ? weekStats(p.name, mode) : p[win]?.[mode];
  return m ? { ...m, level: p.level } : null;
}

export const isActive = (s) => !!s && s.matches > 0;

// Every player with their stats for the current window and mode, in the current sort
// order, with players who have no matches last.
export const rankedRows = () => state.data.players
  .map((p) => ({ p, s: statsFor(p) }))
  .sort((a, b) => (isActive(b.s) - isActive(a.s)) || ((b.s?.[state.sort] ?? -1) - (a.s?.[state.sort] ?? -1)));
