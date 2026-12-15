// Which cards each tab shows, top to bottom. Each name is a module in this folder
// exporting:
//   render(el, ctx)  fills `el`; returns true if it showed something, false to stay hidden
//   className        optional; classes for the card's element (default "viz")
//   stub             true while the feature isn't built; a tab with only stubs stays hidden
// A tab marked hidden is left out of the menu, and links to it open the leaderboard.
// ctx is { data, history, goals, season, state, now, params, player, rerender }.
export const TABS = [
  { id: 'home', label: 'Home', hidden: true, features: ['last-night', 'challenges', 'goals', 'drop'] },
  { id: 'board', label: 'Leaderboard', features: ['goals', 'summary', 'leaderboard'] },
  { id: 'drop', label: 'Where we dropping', features: ['drop'] },
  { id: 'squad', label: 'Squad', hidden: true, features: ['crowns', 'lineups', 'head-to-head'] },
  { id: 'trends', label: 'Trends', features: ['records', 'activity', 'kpm', 'box', 'scatter'] },
  { id: 'seasons', label: 'Seasons', hidden: true, features: ['seasons'] },
];

// Shown at #player/<name>, not in a tab.
export const PROFILE = 'profile';
