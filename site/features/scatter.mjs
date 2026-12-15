import { PLAYER_COLORS } from '../core/colors.mjs';
import { esc } from '../core/format.mjs';
import { state } from '../core/state.mjs';
import { statsFor } from '../core/stats.mjs';

export const className = 'viz';

// Season win % vs K/D, one dot per player, sized by matches played.
export function render(el) {
  const dots = state.data.players.map((p, i) => {
    const s = statsFor(p, 'season', 'overall');
    return s && s.matches ? { name: p.name, x: s.winRate, y: s.kd, m: s.matches, color: PLAYER_COLORS[i % PLAYER_COLORS.length] } : null;
  }).filter(Boolean);
  if (dots.length < 2) return false;
  const W = 300, H = 200, L = 34, B = 28, T = 8, R = 16;
  const lo = (k, pad) => Math.floor((Math.min(...dots.map((d) => d[k])) - pad)), hi = (k, pad) => Math.ceil(Math.max(...dots.map((d) => d[k])) + pad);
  const x0 = lo('x', 1), x1 = hi('x', 1), y0 = Math.max(0, Math.floor((Math.min(...dots.map((d) => d.y)) - 0.2) * 2) / 2), y1 = Math.ceil((Math.max(...dots.map((d) => d.y)) + 0.2) * 2) / 2;
  const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - R), Y = (v) => H - B - ((v - y0) / (y1 - y0)) * (H - B - T);
  const maxM = Math.max(...dots.map((d) => d.m));
  const xt = [x0, (x0 + x1) / 2, x1], yt = [y0, (y0 + y1) / 2, y1];
  el.innerHTML = `<h2>Win % vs K/D · season</h2><div class="scatter"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Win rate versus K/D per player">
    ${xt.map((v) => `<line class="ax" x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${H - B}"/><text class="tick" x="${X(v)}" y="${H - B + 11}" text-anchor="middle">${v.toFixed(0)}%</text>`).join('')}
    ${yt.map((v) => `<line class="ax" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="tick" x="${L - 4}" y="${Y(v) + 3}" text-anchor="end">${v.toFixed(1)}</text>`).join('')}
    <text x="${(L + W - R) / 2}" y="${H - 2}" text-anchor="middle">Win % →</text>
    <text transform="translate(7 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">K/D →</text>
    ${dots.map((d, i) => {
      const cx = X(d.x), cy = Y(d.y), r = 4 + Math.sqrt(d.m / maxM) * 7;
      const crowded = dots.slice(0, i).some((o) => Math.hypot(X(o.x) - cx, Y(o.y) - cy) < 22);
      const left = cx > W - L - R - 30;
      const tx = crowded ? cx : left ? cx - r - 3 : cx + r + 3;
      const ty = crowded ? cy + r + 10 : cy + 3;
      const anchor = crowded ? 'middle' : left ? 'end' : 'start';
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${d.color}" fill-opacity=".85" data-tip="${esc(d.name)} · ${d.x.toFixed(1)}% · ${d.y.toFixed(2)} K/D · ${d.m} matches"/>
      <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}">${esc(d.name)}</text>`;
    }).join('')}
  </svg></div><div class="cap">Up = better K/D · Right = wins more · Bigger dot = more matches</div>`;
  return true;
}
