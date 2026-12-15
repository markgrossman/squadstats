// Which cards each tab shows, top to bottom. Each name is a module in this folder
// exporting:
//   render(el, ctx)  fills `el`; returns true if it showed something, false to stay hidden
//   className        optional; classes for the card's element (default "viz")
//   stub             true while the feature isn't built; a tab with only stubs stays hidden
// ctx is { data, history, goals, season, state, now, params, player, rerender }.
export const TABS = [
  { id: 'home', label: 'Home', features: ['last-night', 'challenges', 'goals', 'drop'] },
  { id: 'board', label: 'Leaderboard', features: ['goals', 'summary', 'leaderboard'] },
  { id: 'squad', label: 'Squad', features: ['crowns', 'lineups', 'head-to-head'] },
  { id: 'trends', label: 'Trends', features: ['records', 'activity', 'kpm', 'box', 'scatter'] },
  { id: 'seasons', label: 'Seasons', features: ['seasons'] },
];

// Shown at #player/<name>, not in a tab.
export const PROFILE = 'profile';
