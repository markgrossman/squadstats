// The stats API doesn't report season dates; they live in season.json.
export const SEASON = { start: null, end: null };
export const seasonDate = (s) => { const d = s ? new Date(s + 'T00:00:00') : null; return d && !isNaN(d) ? d : null; };

// `view` is the tab on screen; `window`, `mode` and `sort` are the leaderboard controls.
export const state = { goals: [], view: 'board', window: 'season', mode: 'overall', sort: 'wins', data: null, history: {}, open: new Set() };
