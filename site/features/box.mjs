import { PLAYER_COLORS } from '../core/colors.mjs';
import { dailyGains, trendPoints } from '../core/daily.mjs';
import { esc } from '../core/format.mjs';
import { state } from '../core/state.mjs';

export const className = 'viz forest';

// Spread of daily kills per match: the box is the middle half of days, the line a typical day.
const quantile = (sorted, q) => {
  const i = (sorted.length - 1) * q, lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
};

const BOX_MIN_DAYS = 5, BOX_MIN_MATCHES = 3;

export function render(el) {
  const rows = state.data.players.map((p, i) => {
    const pts = trendPoints(p.name);
    const days = (pts.length >= 2 ? dailyGains(pts) : []).filter((d) => d.matches >= BOX_MIN_MATCHES).map((d) => d.kills / d.matches).sort((a, b) => a - b);
    const last = pts.at(-1);
    const base = { name: p.name, color: PLAYER_COLORS[i % PLAYER_COLORS.length], n: days.length };
    if (days.length < BOX_MIN_DAYS) return base;
    return { ...base, min: days[0], q1: quantile(days, 0.25), med: quantile(days, 0.5), q3: quantile(days, 0.75), max: days.at(-1), life: last.kills / last.matches };
  });
  const ready = rows.filter((r) => r.med !== undefined);
  if (!ready.length) {
    const best = Math.max(0, ...rows.map((r) => r.n));
    el.innerHTML = `<h2>Consistency · daily kills per match</h2>
      <div class="howto" style="margin-top:0;padding-top:0;border-top:0"><p>Unlocks once a player has ${BOX_MIN_DAYS} days with ${BOX_MIN_MATCHES}+ matches. The closest so far is at ${best} of ${BOX_MIN_DAYS}.</p>
      <p>Then it will show how steady or streaky each player's days are.</p></div>`;
    return true;
  }
  ready.sort((a, b) => b.med - a.med);
  const ordered = [...ready, ...rows.filter((r) => r.med === undefined)];
  const top = Math.ceil(Math.max(...ready.flatMap((r) => [r.max, r.life])));
  const W = 300, L = 78, R = 10, ROW = 26, T = 6, H = T + ordered.length * ROW + 16;
  const X = (v) => L + (v / top) * (W - L - R);
  const ticks = Array.from({ length: top + 1 }, (_, i) => i);
  el.innerHTML = `<h2>Consistency · daily kills per match</h2><div class="box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Spread of daily kills per match per player">
    ${ticks.map((v) => `<line class="ax" x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${H - 14}"/><text class="tick" x="${X(v)}" y="${H - 3}" text-anchor="middle">${v}</text>`).join('')}
    ${ordered.map((r, i) => {
      const cy = T + i * ROW + ROW / 2;
      const name = `<text x="0" y="${cy + 3}">${esc(r.name.length > 12 ? r.name.slice(0, 11) + '…' : r.name)}</text>`;
      if (r.med === undefined) return `${name}<text class="na" x="${L + 4}" y="${cy + 3}">${r.n} of ${BOX_MIN_DAYS} days needed</text>`;
      return `${name}<g data-tip="${esc(r.name)} · median ${r.med.toFixed(2)} · middle half ${r.q1.toFixed(2)}–${r.q3.toFixed(2)} · range ${r.min.toFixed(2)}–${r.max.toFixed(2)} · ${r.n} days"><rect x="${L}" y="${cy - 12}" width="${W - L - R}" height="24" fill="transparent"/>
        <line class="wh" x1="${X(r.min)}" x2="${X(r.max)}" y1="${cy}" y2="${cy}"/>
        <line class="wh" x1="${X(r.min)}" x2="${X(r.min)}" y1="${cy - 4}" y2="${cy + 4}"/><line class="wh" x1="${X(r.max)}" x2="${X(r.max)}" y1="${cy - 4}" y2="${cy + 4}"/>
        <rect x="${X(r.q1)}" y="${cy - 8}" width="${Math.max(X(r.q3) - X(r.q1), 2)}" height="16" rx="3" fill="${r.color}"/>
        <line class="med" x1="${X(r.med)}" x2="${X(r.med)}" y1="${cy - 8}" y2="${cy + 8}"/>
        <line class="life" x1="${X(r.life)}" x2="${X(r.life)}" y1="${cy - 11}" y2="${cy + 11}"/></g>`;
    }).join('')}
  </svg></div><div class="howto"><p>Each row shows how a player's individual days stack up, so you can tell steady from streaky.</p><ul>
    <li><b>Colored box</b> – their middle half of days. A short box means consistent, a wide one means it swings.</li>
    <li><b>Black line</b> – a typical day (the median).</li>
    <li><b>Whiskers</b> – their worst and best day.</li>
    <li><b>Dashed line</b> – their lifetime average. Box sitting right of it means they're playing better than usual lately.</li></ul>
    <p>Only days with ${BOX_MIN_MATCHES}+ matches count, and a player needs ${BOX_MIN_DAYS} such days to appear.</p></div>`;
  return true;
}
