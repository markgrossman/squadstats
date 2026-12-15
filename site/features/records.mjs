import { PLAYER_COLORS, ci } from '../core/colors.mjs';
import { dailyGains, dayKey, dayLabel, dayRuns, nightBefore } from '../core/daily.mjs';
import { esc } from '../core/format.mjs';
import { state } from '../core/state.mjs';
import { groups, matchEvents } from '../../lib/matches.mjs';

export const className = 'viz';

// Records and streaks across all recorded history. A "night" is a squad night (6am to
// 6am Pacific), so a session that runs past midnight counts once.
export function computeRecords(history, names, now = Date.now()) {
  const yest = nightBefore(dayKey(now));
  const recs = {}, rolls = [];
  const consider = (key, v, who, when, live = false) => {
    if (v > 0 && (!recs[key] || v > recs[key].v)) recs[key] = { v, ...who, when, live };
  };
  for (const name of names) {
    const days = dailyGains(history[name] ?? []).filter((d) => d.matches > 0);
    const who = { names: [name] };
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
  // Single matches: only events that cover exactly one match.
  const events = matchEvents(history).filter((e) => names.includes(e.player));
  for (const e of events) if (e.exact) consider('match', e.kills, { names: [e.player] }, dayLabel(e.night));
  // Best shared night: the night with the most wins by inferred lineups, each shared
  // win counted once. Ties go to more matches played together, then the earlier night.
  const shared = new Map();
  for (const g of groups(events)) {
    const n = shared.get(g.night) ?? { wins: 0, matches: 0, names: new Set() };
    n.wins += g.wins;
    n.matches += g.matches;
    if (g.wins > 0) g.players.forEach((p) => n.names.add(p));
    shared.set(g.night, n);
  }
  let top = null;
  for (const [night, n] of [...shared].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (n.wins > 0 && (!top || n.wins > top.wins || (n.wins === top.wins && n.matches > top.matches))) top = { ...n, night };
  }
  if (top) recs.shared = { v: top.wins, names: [...top.names].sort(), when: dayLabel(top.night), live: false };
  return { recs, rolls: rolls.sort((a, b) => b.len - a.len) };
}

export function render(el) {
  const { recs, rolls } = computeRecords(state.history, state.data.players.map((p) => p.name));
  const dot = (name) => `<i class="dot" style="background:${PLAYER_COLORS[ci(name)]}"></i>`;
  const defs = [
    ['match', 'Most kills in one match'],
    ['kills', 'Most kills in a night'], ['wins', 'Most wins in a night'], ['matches', 'Most matches in a night'],
    ['kpm', 'Best night · kills per match (5+ games)', (v) => v.toFixed(2)],
    ['shared', 'Best shared night · wins together'],
    ['play', 'Longest play streak · nights in a row'], ['win', 'Longest win streak · nights in a row with a win'],
  ].filter(([k]) => recs[k]);
  if (!defs.length) return false;
  el.innerHTML = `<h2>Records &amp; streaks</h2>${defs.map(([k, label, fmt = (v) => v]) => {
    const r = recs[k];
    return `<div class="rec"><div class="rec-v">${fmt(r.v)}</div><div class="rec-l"><b>${label}</b>
      <span>${r.names.map((n) => `<span class="rn">${dot(n)}${esc(n)}</span>`).join(" ")} · ${r.when}${r.live ? ' <em class="badge live">Active</em>' : ''}</span></div></div>`;
  }).join('')}
    ${rolls.length ? `<h3>Playing streaks right now</h3><div class="rolls">${rolls.map((r) =>
      `<span class="badge">${dot(r.names[0])}${esc(r.names[0])} · ${r.len} nights</span>`).join('')}</div>` : ''}
    <p class="fine">A night runs 6am to 6am Pacific, so a late session counts once. Counted from stat updates: a single match shows up only when an update landed right after it, and best shared night uses lineups inferred from the updates (played together, inferred).</p>`;
  return true;
}
