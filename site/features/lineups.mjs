import { PLAYER_COLORS, ci } from '../core/colors.mjs';
import { esc } from '../core/format.mjs';
import { loadArchives } from '../core/archive.mjs';
import { groups, matchEvents } from '../../lib/matches.mjs';

export const className = 'viz lineups';

export const MIN_GAMES = 10;
export const ACTIVE_DAYS = 14;
const DAY = 864e5;
export const TRACKING_SINCE = '3 Oct 2026';

// Lineups, inferred, for each history on its own (never join raw snapshots from
// different seasons), added together. A duo and a squad of the same players are one lineup.
export function lineupsFrom(histories) {
  const byKey = new Map();
  for (const history of histories) {
    for (const g of groups(matchEvents(history))) {
      const players = [...g.players].sort();
      const key = players.join('\n');
      if (!byKey.has(key)) byKey.set(key, { key, players, matches: 0, wins: 0, kills: 0 });
      const l = byKey.get(key);
      l.matches += g.matches;
      l.wins += g.wins;
      l.kills += g.kills;
    }
  }
  return [...byKey.values()].map((l) => ({
    ...l,
    winPct: l.matches ? (l.wins / l.matches) * 100 : 0,
    // The lineup's total kills divided by the matches they shared.
    killsPerMatch: l.matches ? l.kills / l.matches : 0,
  }));
}

// Lineups with enough games to rank, best win % first (more games break ties),
// and the rest, closest to the line first.
export function splitLineups(lineups, min = MIN_GAMES) {
  const byName = (a, b) => (a.key < b.key ? -1 : 1);
  const ranked = lineups.filter((l) => l.matches >= min)
    .sort((a, b) => b.winPct - a.winPct || b.matches - a.matches || byName(a, b));
  const building = lineups.filter((l) => l.matches < min)
    .map((l) => ({ ...l, toGo: min - l.matches }))
    .sort((a, b) => a.toGo - b.toGo || byName(a, b));
  return { ranked, building };
}

// For each player: the teammate they win most with, counting every lineup that
// has both of them in it, with at least `min` matches together.
export function bestWith(lineups, min = MIN_GAMES, roster = null) {
  const keep = (n) => !roster || roster.includes(n);
  const pairs = new Map();
  for (const l of lineups) {
    const names = l.players.filter(keep);
    for (const a of names) {
      for (const b of names) {
        if (a === b) continue;
        const k = a + '\n' + b;
        const p = pairs.get(k) ?? { player: a, mate: b, matches: 0, wins: 0 };
        p.matches += l.matches;
        p.wins += l.wins;
        pairs.set(k, p);
      }
    }
  }
  const best = new Map();
  for (const p of pairs.values()) {
    if (p.matches < min) continue;
    const pct = (p.wins / p.matches) * 100;
    const cur = best.get(p.player);
    if (!cur || pct > cur.winPct || (pct === cur.winPct && p.matches > cur.matches)) best.set(p.player, { ...p, winPct: pct });
  }
  return [...best.values()].sort((a, b) => (a.player < b.player ? -1 : 1));
}

// Players with a match recorded in the last `days` days.
export function activePlayers(history, now, days = ACTIVE_DAYS) {
  return [...new Set(matchEvents(history).filter((e) => e.t > now - days * DAY && e.t <= now).map((e) => e.player))];
}

// The lineup with the fewest games together, among players on the roster who have
// played lately. Nobody else is ever named.
export function suggestLineup(lineups, roster, active) {
  const ok = new Set(roster.filter((n) => active.includes(n)));
  const options = lineups.filter((l) => l.players.every((n) => ok.has(n)));
  return options.sort((a, b) => a.matches - b.matches || (a.key < b.key ? -1 : 1))[0] ?? null;
}

// ---- page ----

let view = 'season'; // 'season' | 'all'
let archived = null; // null until loaded, then the finished seasons' histories
let loading = false;
let cache = { key: null, lineups: [] };

const label = (names) => names.map((n) => `<span class="lu-n"><i class="dot" style="background:${PLAYER_COLORS[ci(n)]}"></i>${esc(n)}</span>`).join('');
const pct = (v) => Math.round(v) + '%';
const kind = (n) => (n === 2 ? 'Duo' : n === 3 ? 'Trio' : 'Squad');

function currentLineups(ctx) {
  const histories = view === 'all' ? [...(archived ?? []), ctx.history] : [ctx.history];
  const key = view + ':' + (archived?.length ?? 0) + ':' + ctx.data.updatedAt;
  if (cache.key !== key) cache = { key, lineups: lineupsFrom(histories) };
  return cache.lineups;
}

function rowHtml(l) {
  return `<li class="lu-row"><div class="lu-who"><span class="lu-kind">${kind(l.players.length)}</span>${label(l.players)}</div>
    <div class="lu-stats">
      <span><b>${l.matches}</b><small>Matches</small></span>
      <span><b>${l.wins}</b><small>Shared wins</small></span>
      <span><b>${pct(l.winPct)}</b><small>Win rate</small></span>
      <span><b>${l.killsPerMatch.toFixed(1)}</b><small>Kills / match</small></span>
    </div></li>`;
}

function buildingHtml(l) {
  const w = Math.min(100, (l.matches / MIN_GAMES) * 100);
  return `<li class="lu-row lu-build"><div class="lu-who"><span class="lu-kind">${kind(l.players.length)}</span>${label(l.players)}</div>
    <div class="lu-prog"><div class="lu-bar"><i style="width:${w}%"></i></div>
    <small>${l.matches} of ${MIN_GAMES} games · ${l.toGo} to go</small></div></li>`;
}

export function render(el, ctx) {
  if (view === 'all' && !archived && !loading) {
    loading = true;
    loadArchives().then((seasons) => { archived = seasons.map((s) => s.history); }, () => { archived = []; })
      .then(() => { loading = false; ctx.rerender(); });
  }
  const waiting = view === 'all' && !archived;
  const lineups = waiting ? [] : currentLineups(ctx);
  const { ranked, building } = splitLineups(lineups);
  const roster = ctx.data.players.map((p) => p.name);
  const mates = waiting ? [] : bestWith(lineups, MIN_GAMES, roster);
  const pick = waiting ? null : suggestLineup(lineups, roster, activePlayers(ctx.history, ctx.now));

  const tabs = `<div class="lu-tabs" role="group" aria-label="Time range">
    <button type="button" data-v="season" aria-pressed="${view === 'season'}" class="chip ${view === 'season' ? 'on' : ''}">This season</button>
    <button type="button" data-v="all" aria-pressed="${view === 'all'}" class="chip ${view === 'all' ? 'on' : ''}">All time</button></div>`;
  const scope = view === 'all'
    ? `<p class="fine">All time means since tracking began on ${TRACKING_SINCE}, this season included.</p>` : '';

  let body;
  if (waiting) {
    body = '<p class="lu-msg" role="status">Loading earlier seasons…</p>';
  } else if (!lineups.length) {
    body = `<div class="lu-hello"><b>Your first lineup is one match away.</b>
      <span>Play together and your duos, trios and full squad appear here with shared wins and win rate.</span></div>`;
  } else {
    body = `${ranked.length ? `<ol class="lu-list">${ranked.map(rowHtml).join('')}</ol>`
      : `<div class="lu-hello"><b>Lineups are warming up.</b>
        <span>A lineup ranks after ${MIN_GAMES} games together. Here is how close each one is.</span></div>`}
      ${building.length ? `<h3>Needs more games</h3><ul class="lu-list">${building.map(buildingHtml).join('')}</ul>` : ''}`;
  }
  const mateHtml = waiting ? '' : `<h3>Best with</h3>${mates.length
    ? `<ul class="lu-mates">${mates.map((m) => `<li><span class="lu-n"><i class="dot" style="background:${PLAYER_COLORS[ci(m.player)]}"></i>${esc(m.player)}</span>
        <span class="lu-arrow" aria-hidden="true">→</span><span class="lu-n"><i class="dot" style="background:${PLAYER_COLORS[ci(m.mate)]}"></i>${esc(m.mate)}</span>
        <small>${pct(m.winPct)} wins · ${m.matches} games</small></li>`).join('')}</ul>`
    : `<p class="lu-msg">Best-with pairings appear once two of you have ${MIN_GAMES} games together.</p>`}`;
  const tryHtml = pick ? `<div class="lu-try"><small>Try this one</small><div class="lu-who">${label(pick.players)}</div>
    <span>${pick.matches} ${pick.matches === 1 ? 'game' : 'games'} together so far. Plenty of room to build a record.</span></div>` : '';

  el.innerHTML = `<h2>Lineups</h2>${tabs}${scope}${tryHtml}${body}${mateHtml}
    <p class="fine">Who played together is inferred from stat updates. Shared wins count once per match. Kills per match is the lineup's total kills divided by the matches they shared, so bigger lineups score higher.</p>`;
  el.querySelector('.lu-tabs').onclick = (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v && v !== view) { view = v; ctx.rerender(); }
  };
  return true;
}
