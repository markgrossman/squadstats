import { PLAYER_COLORS, ci } from '../core/colors.mjs';
import { DAY } from '../core/constants.mjs';
import { dailyGains, dayKey, dayLabel, dayRuns } from '../core/daily.mjs';
import { esc } from '../core/format.mjs';
import { state } from '../core/state.mjs';

export const className = 'viz';

// Records and streaks across all recorded history, from daily gains.
function computeRecords() {
  const yest = dayKey(Date.now() - DAY);
  const recs = {}, rolls = [];
  const consider = (key, v, who, when, live = false) => {
    if (v > 0 && (!recs[key] || v > recs[key].v)) recs[key] = { v, ...who, when, live };
  };
  for (const p of state.data.players) {
    const days = dailyGains(state.history[p.name] ?? []).filter((d) => d.matches > 0);
    const who = { name: p.name, color: PLAYER_COLORS[ci(p.name)] };
    for (const d of days) {
      const when = dayLabel(d.day);
      consider('kills', d.kills, who, when);
      consider('wins', d.wins, who, when);
      consider('matches', d.matches, who, when);
      if (d.matches >= 5) consider('kpm', d.kills / d.matches, who, when);
    }
    for (const [key, keys] of [['play', days.map((d) => d.day)], ['win', days.filter((d) => d.wins > 0).map((d) => d.day)]]) {
      const { best, cur } = dayRuns(keys);
      if (!best) continue;
      const when = best.len > 1 ? `${dayLabel(best.start)} – ${dayLabel(best.end)}` : dayLabel(best.start);
      consider(key, best.len, who, when, best.end === cur.end && cur.end >= yest);
      if (key === 'play' && cur.end >= yest && cur.len >= 2) rolls.push({ ...who, len: cur.len });
    }
  }
  return { recs, rolls: rolls.sort((a, b) => b.len - a.len) };
}

export function render(el) {
  const { recs, rolls } = computeRecords();
  const defs = [
    ['kills', 'Most kills in a day'], ['wins', 'Most wins in a day'], ['matches', 'Most matches in a day'],
    ['kpm', 'Best day · kills per match (5+ games)', (v) => v.toFixed(2)],
    ['play', 'Longest play streak · days in a row'], ['win', 'Longest win streak · days in a row with a win'],
  ].filter(([k]) => recs[k]);
  if (!defs.length) return false;
  el.innerHTML = `<h2>Records &amp; streaks</h2>${defs.map(([k, label, fmt = (v) => v]) => {
    const r = recs[k];
    return `<div class="rec"><div class="rec-v">${fmt(r.v)}</div><div class="rec-l"><b>${label}</b>
      <span><i class="dot" style="background:${r.color}"></i>${esc(r.name)} · ${r.when}${r.live ? ' <em class="badge live">Active</em>' : ''}</span></div></div>`;
  }).join('')}
    ${rolls.length ? `<h3>Playing streaks right now</h3><div class="rolls">${rolls.map((r) =>
      `<span class="badge"><i class="dot" style="background:${r.color}"></i>${esc(r.name)} · ${r.len} days</span>`).join('')}</div>` : ''}
    <p class="fine">Counted from stat snapshots, so a "day" is when stats were recorded. The stats API only reports totals, so game-by-game win streaks can't be tracked.</p>`;
  return true;
}
