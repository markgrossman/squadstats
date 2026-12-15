import { PLAYER_COLORS } from '../core/colors.mjs';
import { TREND_DAYS } from '../core/constants.mjs';
import { trendPoints } from '../core/daily.mjs';
import { esc } from '../core/format.mjs';
import { state } from '../core/state.mjs';

export const className = 'viz dark';

// Kills per match over the window, vs each player's lifetime average (the tick).
export function render(el) {
  const rows = state.data.players.map((p, i) => {
    const pts = trendPoints(p.name);
    if (pts.length < 2) return null;
    const first = pts[0], last = pts.at(-1), matches = last.matches - first.matches;
    if (matches <= 0) return null;
    return { name: p.name, color: PLAYER_COLORS[i % PLAYER_COLORS.length], matches,
      kpm: (last.kills - first.kills) / matches, life: last.kills / last.matches };
  }).filter(Boolean).sort((a, b) => b.kpm - a.kpm);
  if (!rows.length) return false;
  const top = Math.max(...rows.flatMap((r) => [r.kpm, r.life]));
  const pct = (v) => ((v / top) * 100).toFixed(1);
  el.innerHTML = `<h2>Kills per match · last ${TREND_DAYS} days</h2><div class="kpm">${rows.map((r) =>
    `<div class="kpm-row"><span class="who" data-tip="${esc(r.name)}">${esc(r.name)}</span>
      <div class="kpm-track" data-tip="${esc(r.name)} · ${r.kpm.toFixed(2)} lately · ${r.life.toFixed(2)} lifetime"><i style="width:${pct(r.kpm)}%;background:${r.color}"></i><u style="left:${pct(r.life)}%"></u></div>
      <b>${r.kpm.toFixed(2)}</b><small>${r.matches} games</small></div>`).join('')}</div>
    <div class="kpm-key"><u></u> Lifetime average</div>`;
  return true;
}
