import { PLAYER_COLORS, ci } from '../core/colors.mjs';
import { esc } from '../core/format.mjs';
import { matchEvents, nights, weekOf } from '../../lib/matches.mjs';
import { weekStartMs, windowGains } from './crowns.mjs';

export const className = 'viz';

// Figures for one window from raw counts. K/D falls back to kills when there are no deaths.
export function figures(g) {
  if (!g || !(g.matches > 0)) return null;
  return {
    wins: g.wins, kills: g.kills, matches: g.matches,
    kpm: g.kills / g.matches, kd: g.deaths > 0 ? g.kills / g.deaths : g.kills, winRate: (g.wins / g.matches) * 100,
  };
}

// Anyone with lifetime numbers. A player whose last fetch failed keeps their last known
// stats (plus an `error`), so they stay in the list.
export const comparablePlayers = (players) => (players ?? []).filter((p) => p.lifetime?.overall);

// Two players picked by a link's "A,B", matched without regard to case. Unknown or
// repeated names are dropped. Returns the names as spelled in `names`, or [] where missing.
export function parsePair(param, names) {
  const out = [];
  for (const raw of String(param ?? '').split(',')) {
    const hit = names.find((n) => n.toLowerCase() === raw.trim().toLowerCase());
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out.slice(0, 2);
}

// `players` is [{name, matches}] for everyone who can be compared. Fills any gaps in
// `picked` with the most active players, so there is always a pair if two exist.
export function choosePair(picked, players) {
  const pair = [...picked];
  const ranked = [...players].sort((a, b) => b.matches - a.matches || (a.name < b.name ? -1 : 1));
  for (const p of ranked) if (pair.length < 2 && !pair.includes(p.name)) pair.push(p.name);
  return pair.length === 2 ? pair : null;
}

// Squad nights where both players had matches, and how their kills compare on each.
export function sharedNights(events, a, b) {
  const out = { count: 0, aKills: 0, bKills: 0, aLed: 0, bLed: 0, tied: 0 };
  for (const n of nights(events)) {
    const pa = n.players.find((p) => p.name === a), pb = n.players.find((p) => p.name === b);
    if (!pa || !pb) continue;
    out.count++;
    out.aKills += pa.kills; out.bKills += pb.kills;
    if (pa.kills > pb.kills) out.aLed++; else if (pb.kills > pa.kills) out.bLed++; else out.tied++;
  }
  return out;
}

const ROWS = [
  ['wins', 'Wins', (v) => v], ['kpm', 'Kills / match', (v) => v.toFixed(2)],
  ['kd', 'K/D', (v) => v.toFixed(2)], ['winRate', 'Win %', (v) => v.toFixed(1) + '%'],
];


function block(title, fa, fb) {
  if (!fa && !fb) return `<h3>${title}</h3><p class="h2h-n">No matches yet.</p>`;
  const rows = ROWS.map(([k, label, fmt]) => {
    const a = fa?.[k], b = fb?.[k];
    const lead = a != null && b != null && Math.abs(a - b) > 1e-9 ? (a > b ? 0 : 1) : -1;
    const cell = (v, i) => `<span class="${lead === i ? 'lead' : ''}">${v == null ? '–' : fmt(v)}</span>`;
    return `<div class="h2h-r">${cell(a, 0)}<em>${label}</em>${cell(b, 1)}</div>`;
  }).join('');
  return `<h3>${title}</h3>${rows}`;
}

let refocus = null;

export function render(el, ctx) {
  const players = comparablePlayers(ctx.data?.players);
  if (players.length < 2) return false;
  const names = players.map((p) => p.name);
  const pair = choosePair(parsePair(ctx.params?.get('h2h'), names),
    players.map((p) => ({ name: p.name, matches: p.season?.overall?.matches ?? 0 })));
  if (!pair) return false;
  const [a, b] = pair.map((n) => players.find((p) => p.name === n));
  const now = ctx.now ?? Date.now();
  const monday = weekOf(now), start = weekStartMs(monday);
  const week = (n) => figures(windowGains(ctx.history?.[n], start));
  const shared = sharedNights(matchEvents(ctx.history), a.name, b.name);

  const pick = (id, label, sel, other) => `<label class="h2h-pick"><span>${label}</span><select id="${id}">${
    players.map((p) => `<option value="${esc(p.name)}"${p.name === sel ? ' selected' : ''}${p.name === other ? ' disabled' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`;
  const dot = (p) => `<i class="dot" style="background:${PLAYER_COLORS[ci(p.name)]}"></i>${esc(p.name)}`;

  const sharedText = !shared.count ? '<p class="h2h-n">No shared nights recorded yet.</p>' : `
    <div class="h2h-r"><span class="${shared.aKills > shared.bKills ? 'lead' : ''}">${shared.aKills}</span><em>Kills on shared nights</em><span class="${shared.bKills > shared.aKills ? 'lead' : ''}">${shared.bKills}</span></div>
    <div class="h2h-r"><span class="${shared.aLed > shared.bLed ? 'lead' : ''}">${shared.aLed}</span><em>Nights with more kills${shared.tied ? ` (${shared.tied} level)` : ''}</em><span class="${shared.bLed > shared.aLed ? 'lead' : ''}">${shared.bLed}</span></div>`;

  el.innerHTML = `<h2>Head to head</h2>
    <div class="h2h-picks">${pick('h2h-a', 'Player 1', a.name, b.name)}${pick('h2h-b', 'Player 2', b.name, a.name)}</div>
    <div class="h2h-names"><span>${dot(a)}</span><span>${dot(b)}</span></div>
    ${block(`This week · since Mon 6am Pacific`, week(a.name), week(b.name))}
    ${block('Season', figures(a.season?.overall), figures(b.season?.overall))}
    ${block('Lifetime', figures(a.lifetime.overall), figures(b.lifetime.overall))}
    <h3>Nights both played${shared.count ? ` · ${shared.count}` : ''}</h3>${sharedText}
    <p class="fine">Nights run 6am to 6am Pacific and count everyone with matches recorded that night, so they may not have played together. "This week" here starts Monday 6am Pacific, like the crowns, not a rolling 7 days.</p>`;

  const change = (e) => {
    const x = el.querySelector('#h2h-a').value, y = el.querySelector('#h2h-b').value;
    if (x === y) return;
    refocus = e.target.id;
    history.replaceState(null, '', `#squad?h2h=${encodeURIComponent(x)},${encodeURIComponent(y)}`);
    ctx.rerender();
  };
  el.onchange = change;
  if (refocus) { el.querySelector('#' + refocus)?.focus(); refocus = null; }
  return true;
}
