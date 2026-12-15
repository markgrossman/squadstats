import { DAY, TREND_DAYS } from '../core/constants.mjs';
import { dailyGains, dayKey, trendPoints } from '../core/daily.mjs';
import { esc } from '../core/format.mjs';
import { state } from '../core/state.mjs';

export const className = 'viz';

const heatLevel = (v, max) => (v > 0 ? Math.ceil((v / max) * 4) : 0);

const heatAlpha = [0.08, 0.3, 0.5, 0.75, 1];

// One row per player, one square per day, shaded by matches played that day.
export function render(el) {
  const keys = Array.from({ length: TREND_DAYS }, (_, i) =>
    dayKey(Date.now() - (TREND_DAYS - 1 - i) * DAY));
  const rows = state.data.players.map((p) => {
    const pts = trendPoints(p.name);
    const byDay = new Map((pts.length >= 2 ? dailyGains(pts) : []).map((d) => [d.day, d.matches]));
    return { name: p.name, vals: keys.map((k) => byDay.get(k) ?? 0) };
  });
  const max = Math.max(...rows.flatMap((r) => r.vals), 0);
  if (!max) return false;
  el.innerHTML = `<h2>Activity · last ${TREND_DAYS} days</h2><div class="heat">${rows.map((r) =>
    `<span class="who" data-tip="${esc(r.name)}">${esc(r.name)}</span>${r.vals.map((v, i) =>
      `<i style="opacity:${heatAlpha[heatLevel(v, max)]}" data-tip="${esc(r.name)} · ${keys[i]} · ${v} matches"></i>`).join('')}`).join('')}</div>
    <div class="heat-key">Less ${heatAlpha.map((a) => `<i style="opacity:${a}"></i>`).join('')} More</div>`;
  return true;
}
