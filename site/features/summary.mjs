import { DAY, MODES, WINDOWS } from '../core/constants.mjs';
import { state } from '../core/state.mjs';
import { rankedRows } from '../core/stats.mjs';

export const className = 'summary';

export function render(el) {
  const have = rankedRows().filter(({ s }) => s);
  if (!have.length) {
    if (state.window !== 'week') return false;
    el.innerHTML = `<h2>${MODES[state.mode]} · This week</h2><div class="note">Weekly numbers for this mode start building from the next update and fill in as you play.</div>`;
    return true;
  }
  const sum = (k) => have.reduce((n, { s }) => n + s[k], 0);
  let when = WINDOWS[state.window];
  if (state.window === 'week') {
    const since = Math.min(...have.map(({ s }) => s.since));
    when = since <= Date.now() - 7 * DAY ? 'Last 7 days' : 'Since ' + new Date(since).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  el.innerHTML = `<h2>Squad total · ${when} · ${MODES[state.mode]}</h2>
    <div class="totals">${[['wins', 'Wins'], ['kills', 'Kills'], ['matches', 'Matches']].map(([k, label]) =>
      `<div><b>${sum(k).toLocaleString()}</b><small>${label}</small></div>`).join('')}</div>`;
  return true;
}
