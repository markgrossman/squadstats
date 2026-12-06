// Season totals relative to the point where the current season was reset.

const ZERO = { wins: 0, kills: 0, deaths: 0, matches: 0, kd: 0, winRate: 0, minutesPlayed: 0, score: 0 };
export const ZERO_MODES = () => ({ overall: { ...ZERO }, solo: { ...ZERO }, duo: { ...ZERO }, squad: { ...ZERO } });

const round = (v) => Math.round(v * 1000) / 1000;

function subtract(cur, base) {
  if (!cur || !base) return cur;
  const d = (k) => Math.max(0, (cur[k] ?? 0) - (base[k] ?? 0));
  const wins = d('wins'), kills = d('kills'), deaths = d('deaths'), matches = d('matches');
  return {
    wins, kills, deaths, matches,
    kd: round(deaths ? kills / deaths : kills),
    winRate: matches ? round((wins / matches) * 100) : 0,
    minutesPlayed: d('minutesPlayed'),
    score: d('score'),
  };
}

// Once a player's match count drops below their baseline, the API has rolled over
// to the new season: forget the baseline and use its numbers as they are.
export function sinceReset(baseline, name, season) {
  const base = baseline[name];
  if (!base) return season;
  if ((season.overall?.matches ?? 0) < base.overall.matches) {
    delete baseline[name];
    return season;
  }
  return Object.fromEntries(Object.entries(season).map(([mode, m]) => [mode, subtract(m, base[mode])]));
}
