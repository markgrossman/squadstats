import { PLAYER_COLORS, ci } from '../core/colors.mjs';
import { confetti } from '../core/confetti.mjs';
import { DAY } from '../core/constants.mjs';
import { esc } from '../core/format.mjs';
import { SEASON, state } from '../core/state.mjs';
import { rankedRows } from '../core/stats.mjs';

export const className = 'summary';

// Squad goals: season totals summed across everyone, from goals.json.
export function render(el) {
  if (!state.goals.length) return false;
  const rows = rankedRows();
  const end = SEASON.end, start = SEASON.start, today = new Date(new Date().toDateString());
  const daysLeft = end ? Math.round((end - today) / DAY) : -1;
  // Fraction of the season elapsed, counting today as in progress.
  const elapsed = end && start ? Math.min(1, Math.max(0, (today - start) / DAY + 1) / Math.max(1, Math.round((end - start) / DAY) + 1)) : 0;
  const tracking = !!end && !!start && daysLeft >= 0 && end > start;
  el.innerHTML = '<h2>Squad goals</h2>' + state.goals.map((g) => {
    // Colour by current rank so segments match the player cards below.
    const parts = rows.map(({ p }, i) => ({ name: p.name, v: p.season?.[g.mode ?? 'overall']?.[g.metric] ?? 0, color: PLAYER_COLORS[ci(p.name)] }));
    const total = parts.reduce((a, x) => a + x.v, 0);
    const pct = Math.min(100, (total / g.target) * 100);
    const expected = tracking ? Math.round(g.target * elapsed) : null;
    const diff = expected === null ? 0 : total - expected;
    const pace = expected === null || total >= g.target ? ''
      : ` · ${Math.abs(diff) < 1 ? 'on pace' : diff > 0 ? diff.toLocaleString() + ' ahead' : Math.abs(diff).toLocaleString() + ' behind'} (target ${expected.toLocaleString()})`;
    const note = total >= g.target ? `<span class="trophy">🏆</span> Goal crushed${total > g.target ? ` · ${(total - g.target).toLocaleString()} over` : ''} 🎉`
      : `${(g.target - total).toLocaleString()} to go${daysLeft > 0 ? ` · ${daysLeft} days left` : ''}${pace}`;
    return `<div class="goal${total >= g.target ? ' done' : ''}" data-goal="${esc(g.metric + ':' + g.target)}">
      <div class="goal-top"><b>${esc(g.label)}</b><span>${total.toLocaleString()} / ${g.target.toLocaleString()}</span></div>
      <div class="goal-track"><div class="goal-bar" role="img" aria-label="${pct.toFixed(0)}% of goal">${parts.filter((x) => x.v > 0).map((x) =>
        `<i style="width:${(x.v / g.target) * 100}%;background:${x.color}" data-tip="${esc(x.name)}: ${x.v}"></i>`).join('')}</div>
      ${expected === null || total >= g.target ? '' : `<u class="goal-pace" style="left:${elapsed * 100}%" data-tip="Where you should be today: ${expected.toLocaleString()}"></u>`}</div>
      <small>${note}</small></div>`;
  }).join('');
  // Celebrate each newly reached goal once per browser, not on every re-render.
  const fresh = [...el.querySelectorAll('.goal.done')].filter((d) => {
    const key = 'goalCelebrated:' + d.dataset.goal;
    try { if (localStorage.getItem(key)) return false; localStorage.setItem(key, '1'); } catch {}
    return true;
  });
  if (fresh.length) confetti();
  return true;
}
