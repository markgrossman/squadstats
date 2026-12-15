import { DAY } from '../core/constants.mjs';
import { loadArchives } from '../core/archive.mjs';
import { esc } from '../core/format.mjs';
import { seasonDate } from '../core/state.mjs';

export const className = 'viz seasons';

// History only gets a new snapshot when a player's numbers change, so a quiet stretch is
// normal and the latest snapshot at or before a date is that player's total on that date.
// What we can't tell from a quiet stretch is whether the recorder was running, so a date
// only counts as covered when some snapshot (anyone's) falls within a day and a half of it.
// 1.5 days is wide enough for the current season's first snapshot, recorded 17 hours after
// its date, and narrow enough that a longer break in recording skips the comparison.
export const NEAR = 1.5 * DAY;

const wholeDays = (ms) => Math.floor(ms / DAY);

// Wins, kills and K/D from one player's season totals; null when there are none.
const playerRow = (p) => {
  const o = p?.season?.overall;
  if (!o || !(o.matches > 0)) return null;
  return { name: p.name, wins: o.wins ?? 0, kills: o.kills ?? 0, deaths: o.deaths ?? 0, matches: o.matches,
    kd: o.deaths > 0 ? o.kills / o.deaths : o.kills };
};

// Final standings from an archived stats.json: players with matches, most wins first.
// `wins` is the sum of each player's wins, so a trio win counts three times.
export function standings(stats) {
  const rows = (stats?.players ?? []).map(playerRow).filter(Boolean)
    .sort((a, b) => b.wins - a.wins || b.kills - a.kills || a.name.localeCompare(b.name));
  return {
    rows,
    totals: { wins: rows.reduce((n, r) => n + r.wins, 0), kills: rows.reduce((n, r) => n + r.kills, 0) },
  };
}

// Each goal against the season's totals. `pct` is how far there, `hit` when reached.
export function goalResults(goals, totals) {
  return (Array.isArray(goals) ? goals : []).filter((g) => g && g.target > 0 && g.metric in totals).map((g) => {
    const total = totals[g.metric];
    return { label: g.label, metric: g.metric, target: g.target, total, hit: total >= g.target,
      pct: Math.min(100, Math.floor((total / g.target) * 100)) };
  });
}

// The season's leaders; ties share the badge. K/D needs 5 matches so a lucky game doesn't win it.
export function leaders(rows) {
  const best = (key, label, eligible = () => true) => {
    const pool = rows.filter(eligible);
    const top = Math.max(...pool.map((r) => r[key]));
    return pool.length >= 2 && top > 0 ? { label, key, value: top, names: pool.filter((r) => r[key] === top).map((r) => r.name) } : null;
  };
  return [best('wins', 'Most wins'), best('kills', 'Most kills'), best('kd', 'Best K/D', (r) => r.matches >= 5)].filter(Boolean);
}

// True when any player has a snapshot within `tol` of time `t`: the recorder was running then.
export function covered(history, t, tol = NEAR) {
  return Object.values(history ?? {}).some((snaps) => (snaps ?? []).some((s) => Math.abs(Date.parse(s.t) - t) <= tol));
}

// A player's lifetime totals at time `t`: their latest snapshot at or before it, or their
// first snapshot when they weren't recorded yet (they joined later), or null with none.
export function valueAt(snaps, t) {
  const list = (snaps ?? []).filter((s) => Number.isFinite(Date.parse(s.t))).sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  return [...list].reverse().find((s) => Date.parse(s.t) <= t) ?? list[0] ?? null;
}

// Squad wins and kills gained from `from` to `to` (times in ms), from lifetime snapshots.
// Null when either date isn't covered (see `covered`) or no player has anything recorded
// by `to`. A player first recorded after `from` counts from their first snapshot.
export function gainBetween(history, from, to, tol = NEAR) {
  if (!(to > from) || !covered(history, from, tol) || !covered(history, to, tol)) return null;
  let wins = 0, kills = 0, players = 0;
  for (const snaps of Object.values(history ?? {})) {
    const b = valueAt(snaps, to);
    if (!b || Date.parse(b.t) > to) continue; // not recorded yet by then
    const a = valueAt(snaps, from);
    wins += b.wins - a.wins;
    kills += b.kills - a.kills;
    players++;
  }
  return players ? { wins, kills, players } : null;
}

// How a season looked after the same number of days as this one, or null when we can't say.
//   past: { season: {start, end}, history }  with start/end as Dates
//   current: { start, end, history }
// Left out when: the current season hasn't run a full day, it is over, it has run longer
// than the past one, or the recorder shows no sign of running near either date on either side (see `covered`).
export function sameDayComparison(past, current, now) {
  const { start, end } = current ?? {};
  const pStart = past?.season?.start, pEnd = past?.season?.end;
  if (!start || !pStart || !pEnd) return null;
  const elapsed = now - start;
  if (elapsed < DAY || (end && now > end.getTime() + DAY)) return null;
  const pastTarget = pStart.getTime() + elapsed;
  if (pastTarget > pEnd.getTime() + DAY) return null;
  const then = gainBetween(past.history, pStart.getTime(), pastTarget);
  const nowGain = gainBetween(current.history, start.getTime(), now);
  if (!then || !nowGain) return null;
  return { days: wholeDays(elapsed), pastDays: wholeDays(pEnd - pStart) + 1, then, now: nowGain };
}

const datesOf = (a) => {
  const s = seasonDate(a.season?.start), e = seasonDate(a.season?.end);
  const fmt = (d, year) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
  return s && e ? `${fmt(s)} – ${fmt(e, true)}` : String(a.id ?? 'Past season').replace('_', ' to ');
};

const n = (v) => Math.round(v).toLocaleString();
const metricName = (g) => (g.metric === 'wins' ? 'Player wins' : g.metric === 'kills' ? 'Kills' : g.label);

function goalHtml(g) {
  const note = g.hit
    ? `<span class="trophy">🏆</span> Goal hit${g.total > g.target ? ` · ${n(g.total - g.target)} over` : ''}`
    : `${g.pct}% there`;
  return `<div class="sg ${g.hit ? 'hit' : ''}">
    <div class="sg-top"><b>${esc(metricName(g))}</b><span>${n(g.total)} / ${n(g.target)}</span></div>
    <div class="sg-bar" role="img" aria-label="${g.pct}% of goal"><i style="width:${Math.max(2, g.pct)}%"></i></div>
    <small>${note}</small></div>`;
}

function seasonHtml(a, isOpen) {
  const { rows, totals } = standings(a.stats);
  const goals = goalResults(a.goals, totals);
  const lead = leaders(rows);
  const wins = totals.wins;
  const table = rows.length ? `<div class="st">
      <div class="st-row hd"><span>#</span><span>Player</span><span>Wins</span><span>Kills</span><span>K/D</span></div>
      ${rows.map((r, i) => `<div class="st-row"><span>${i + 1}</span><span class="nm">${esc(r.name)}</span><span>${n(r.wins)}</span><span>${n(r.kills)}</span><span>${r.kd.toFixed(2)}</span></div>`).join('')}
    </div>` : '<p class="fine">No matches were recorded this season.</p>';
  return `<details class="ps" data-id="${esc(a.id)}"${isOpen ? ' open' : ''}>
    <summary><span class="ps-t">${esc(datesOf(a))}</span><span class="ps-s">${n(wins)} wins · ${n(totals.kills)} kills</span></summary>
    <div class="ps-body">
      ${goals.length ? goals.map(goalHtml).join('') + (goals.some((g) => g.metric === 'wins') ? '<p class="fine">Player wins add up each player\'s wins, so a win by a trio counts 3 times.</p>' : '') : ''}
      ${lead.length ? `<div class="awards">${lead.map((l) => `<span class="badge award" data-tip="${esc(l.label)}">★ ${esc(l.label)}: ${l.names.map(esc).join(', ')}</span>`).join('')}</div>` : ''}
      ${table}
    </div></details>`;
}

function sameDayHtml(c) {
  const row = (label, v) => `<div class="td-row"><span>${label}</span><b>${n(v.wins)}</b><b>${n(v.kills)}</b></div>`;
  const ahead = (k) => (c.now[k] > c.then[k] ? `<small class="up">+${n(c.now[k] - c.then[k])} ahead</small>` : '');
  return `<div class="tl">
    <h3>This time last season · day ${c.days}</h3>
    <div class="td"><div class="td-row hd"><span></span><span>Wins</span><span>Kills</span></div>
      ${row('Last season', c.then)}${row('This season', c.now)}
      ${ahead('wins') || ahead('kills') ? `<div class="td-row"><span></span><span>${ahead('wins')}</span><span>${ahead('kills')}</span></div>` : ''}
    </div>
    <p class="fine">Squad wins and kills in the first ${c.days} days of each season, counted from recorded snapshots. Last season ran ${c.pastDays} days.</p>
  </div>`;
}

// null = not asked yet, 'loading', or the list of archives (possibly empty).
let archives = null;
let started = false;
const opened = new Set();
let firstShown = false;
let wired = null;

export function render(el, ctx) {
  if (!started) {
    started = true;
    archives = 'loading';
    loadArchives().then((list) => { archives = list; }, () => { archives = []; })
      .then(() => ctx.rerender());
  }
  if (archives === 'loading') {
    el.innerHTML = '<h2>Past seasons</h2><p class="fine" role="status">Loading past seasons…</p>';
    return true;
  }
  if (!archives.length) {
    el.innerHTML = '<h2>Past seasons</h2><p class="fine">No past seasons to show right now. Finished seasons appear here once they are archived.</p>';
    return true;
  }
  const newestFirst = [...archives].reverse();
  const last = newestFirst[0];
  if (!firstShown) { firstShown = true; opened.add(last.id); } // the newest season starts open
  const cmp = sameDayComparison(
    { season: { start: seasonDate(last.season?.start), end: seasonDate(last.season?.end) }, history: last.history },
    { start: ctx.season?.start, end: ctx.season?.end, history: ctx.history }, ctx.now);
  el.innerHTML = `<h2>Past seasons</h2>${cmp ? sameDayHtml(cmp) : ''}
    ${newestFirst.map((a) => seasonHtml(a, opened.has(a.id))).join('')}`;
  if (wired !== el) {
    wired = el;
    el.addEventListener('toggle', (e) => {
      const id = e.target.dataset?.id;
      if (id) opened[e.target.open ? 'add' : 'delete'](id);
    }, true);
  }
  return true;
}
