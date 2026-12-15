export const WINDOWS = { week: 'This week', season: 'Season', lifetime: 'Lifetime' };
export const MODES = { overall: 'Overall', solo: 'Solo', duo: 'Duo', squad: 'Squad' };
export const COLS = [
  ['wins', 'Wins', (v) => v],
  ['kills', 'Kills', (v) => v],
  ['kd', 'K/D', (v) => v.toFixed(2)],
  ['winRate', 'Win %', (v) => v.toFixed(1) + '%'],
  ['matches', 'Matches', (v) => v],
  ['level', 'Level', (v) => v ?? '–'],
];
export const PLATFORM = { epic: 'Epic', psn: 'PlayStation', xbl: 'Xbox' };
export const DAY = 864e5;
export const TREND_DAYS = 30;
