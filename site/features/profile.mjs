// A player's page at #player/<name>: numbers, personal bests, streaks, next milestones
// and badges. The calculations are exported as pure functions so they can be tested.
import { groups, matchEvents, weekOf } from '../../lib/matches.mjs';
import { loadArchives } from '../core/archive.mjs';
import { ci } from '../core/colors.mjs';
import { dailyGains, dayRuns } from '../core/daily.mjs';
import { esc } from '../core/format.mjs';

export const className = 'pf';

const STATS = ['matches', 'wins', 'kills'];
const LABEL = { wins: 'wins', kills: 'kills', matches: 'matches' };

// ---------- milestones ----------

// The next round number above a lifetime total: steps of 50 below 1,000, 100 up to
// 10,000, then 500. A total exactly on a milestone moves on to the following one.
export function nextMilestone(total) {
  const step = total < 1000 ? 50 : total < 10000 ? 100 : 500;
  const next = (Math.floor(total / step) + 1) * step;
  return { next, togo: next - total, from: next - step, step };
}

// ---------- history ----------

// Everything we can learn from the finished seasons plus the current one. Each season's
// history is read on its own: the current season's first snapshot is a restamped copy of
// the old season's last, so joining raw snapshots would invent matches.
// `histories` is oldest first. For every player, `points` is their lifetime totals in
// time order: where tracking began, any jump between seasons we didn't see (`gap`),
// and each recorded event, so a milestone's date can be found without guessing.
export function buildTimeline(histories) {
  const events = [], lineups = [], points = {}, running = {};
  for (const history of histories) {
    const evs = matchEvents(history);
    lineups.push(...groups(evs));
    for (const [player, snaps] of Object.entries(history ?? {})) {
      const s = snaps[0];
      if (!s) continue;
      const first = !running[player];
      running[player] ??= Object.fromEntries(STATS.map((k) => [k, s[k] ?? 0]));
      const jumped = STATS.some((k) => (s[k] ?? 0) > running[player][k]);
      if (first || jumped) {
        for (const k of STATS) running[player][k] = Math.max(running[player][k], s[k] ?? 0);
        (points[player] ??= []).push({ kind: first ? 'base' : 'gap', ...running[player] });
      }
    }
    for (const e of evs) {
      const run = running[e.player];
      for (const k of STATS) run[k] += e[k];
      const total = { ...run };
      events.push({ ...e, total });
      points[e.player].push({ kind: 'event', night: e.night, ...total });
    }
  }
  return { events, lineups, points };
}

const byPlayer = (events, name) => events.filter((e) => e.player === name);

function sumBy(events, keyOf) {
  const m = new Map();
  for (const e of events) {
    const k = keyOf(e);
    const x = m.get(k) ?? { key: k, kills: 0, wins: 0, matches: 0 };
    x.kills += e.kills; x.wins += e.wins; x.matches += e.matches;
    m.set(k, x);
  }
  return [...m.values()];
}

// First of the best: the earliest entry wins a tie, so a record never moves to a later date.
const best = (items, score) => items.reduce((b, x) => (!b || score(x) > score(b) ? x : b), null);

// Best night, best week and biggest single match from one player's events.
// Only `exact` events can be called a single match.
export function personalBests(events) {
  const kw = (x) => x.kills * 1000 + x.wins;
  const night = best(sumBy(events, (e) => e.night), kw);
  const week = best(sumBy(events, (e) => weekOf(e.t)), kw);
  const match = best(events.filter((e) => e.exact), (e) => e.kills * 10 + e.wins);
  return {
    night: night && { night: night.key, kills: night.kills, wins: night.wins, matches: night.matches },
    week: week && { week: week.key, kills: week.kills, wins: week.wins, matches: week.matches },
    match: match && { night: match.night, kills: match.kills, won: match.wins > 0 },
  };
}

// ---------- streaks ----------

// Squad nights (as daily.mjs counts them) on which a player had matches, oldest first.
export function activeDays(histories, name, gains = dailyGains) {
  const keys = new Set();
  for (const h of histories) for (const d of gains(h?.[name] ?? [])) if (d.matches > 0) keys.add(d.day);
  return [...keys].sort();
}

// The key daily.mjs gives to a moment.
export function dayKeyOf(t, gains = dailyGains) {
  const snap = (at) => ({ t: new Date(at).toISOString(), matches: 0, wins: 0, kills: 0, deaths: 0 });
  return gains([snap(t - 10 * 864e5), snap(t)])[0]?.day ?? null;
}

// Best run, and the run that is still going: it counts if it reaches today or yesterday.
export function streakInfo(keys, today) {
  const { best, cur } = dayRuns(keys);
  const live = !!cur && !!today && (cur.end === today || dayRuns([cur.end, today]).cur.len === 2);
  return { best: best?.len ?? 0, current: live ? cur.len : 0, bestRun: best };
}

// The first day a run of `n` is reached, or null.
export function streakReached(keys, n) {
  for (let i = n - 1; i < keys.length; i++) if (dayRuns(keys.slice(0, i + 1)).cur.len >= n) return keys[i];
  return null;
}

// ---------- badges ----------

const BEFORE = { kind: 'before' };
const UNKNOWN = { kind: 'unknown' };

export const MILESTONE_BADGES = [
  { id: 'wins-100', stat: 'wins', need: 100, label: '100 lifetime wins' },
  { id: 'wins-500', stat: 'wins', need: 500, label: '500 lifetime wins' },
  { id: 'kills-1000', stat: 'kills', need: 1000, label: '1,000 lifetime kills' },
  { id: 'kills-5000', stat: 'kills', need: 5000, label: '5,000 lifetime kills' },
  { id: 'matches-1000', stat: 'matches', need: 1000, label: '1,000 lifetime matches' },
];
const NIGHT_BADGES = [
  { id: 'wins-night-5', stat: 'wins', need: 5, label: '5 wins in a night' },
  { id: 'kills-night-30', stat: 'kills', need: 30, label: '30 kills in a night' },
  { id: 'matches-night-20', stat: 'matches', need: 20, label: '20 matches in a night' },
];
const STREAK_BADGES = [
  { id: 'streak-3', need: 3, label: '3 nights in a row' },
  { id: 'streak-7', need: 7, label: '7 nights in a row' },
];

// When a lifetime total reached `need`: the night it happened, "before tracking began",
// or unknown if it happened in a stretch we have no snapshots for. Null if not reached.
export function milestoneDate(points, stat, need, currentTotal) {
  const p = (points ?? []).find((x) => x[stat] >= need);
  if (p) return p.kind === 'event' ? { kind: 'night', night: p.night } : p.kind === 'base' ? BEFORE : UNKNOWN;
  return currentTotal >= need ? UNKNOWN : null;
}

// Every badge for one player, earned or not, in a fixed order. `timeline` comes from
// buildTimeline(); `current` is their lifetime totals now; `teammates` are the other players;
// `days` are their active nights (see activeDays).
export function computeBadges({ name, timeline, current, teammates, days }) {
  const mine = byPlayer(timeline.events, name);
  const out = [];
  const add = (b) => out.push({ inferred: false, when: null, ...b, earned: !!b.when, have: Math.min(b.have, b.need) });

  for (const b of MILESTONE_BADGES) {
    const total = current?.[b.stat] ?? 0;
    const have = Math.max(total, timeline.points[name]?.at(-1)?.[b.stat] ?? 0);
    add({ ...b, desc: `Reach ${b.need.toLocaleString()} ${LABEL[b.stat]} over your career`, when: milestoneDate(timeline.points[name], b.stat, b.need, total), have });
  }

  const exact = mine.filter((e) => e.exact);
  const tenKill = exact.find((e) => e.kills >= 10);
  add({
    id: 'kills-match-10', label: '10-kill match', need: 10,
    desc: 'Get 10 kills in one match (only matches caught between two updates count)',
    when: tenKill ? { kind: 'night', night: tenKill.night } : null,
    have: Math.max(0, ...exact.map((e) => e.kills)),
  });

  const nightTotals = new Map();
  const firstHit = {};
  for (const e of mine) {
    const t = nightTotals.get(e.night) ?? { matches: 0, wins: 0, kills: 0 };
    for (const k of STATS) t[k] += e[k];
    nightTotals.set(e.night, t);
    for (const b of NIGHT_BADGES) if (!firstHit[b.id] && t[b.stat] >= b.need) firstHit[b.id] = { kind: 'night', night: e.night };
  }
  for (const b of NIGHT_BADGES) {
    add({
      ...b, desc: `${b.need} ${LABEL[b.stat]} on one squad night`, when: firstHit[b.id] ?? null,
      have: Math.max(0, ...[...nightTotals.values()].map((t) => t[b.stat])),
    });
  }

  const longest = dayRuns(days ?? []).best?.len ?? 0;
  for (const b of STREAK_BADGES) {
    const day = streakReached(days ?? [], b.need);
    add({ ...b, desc: `Play on ${b.need} squad nights in a row`, when: day ? { kind: 'night', night: day } : null, have: longest });
  }

  // Inferred from matching lineups, not seen directly.
  const mates = new Map();
  for (const g of timeline.lineups) {
    if (g.wins > 0 && g.players.includes(name)) {
      for (const p of g.players) if (p !== name && !mates.has(p)) mates.set(p, g.night);
    }
  }
  const need = teammates.length;
  const metAll = need > 0 && teammates.every((t) => mates.has(t));
  add({
    id: 'every-teammate', label: 'Won with every teammate', need: Math.max(need, 1), inferred: true,
    desc: 'Win a match alongside each other player in the squad',
    when: metAll ? { kind: 'night', night: teammates.map((t) => mates.get(t)).sort().at(-1) } : null,
    have: teammates.filter((t) => mates.has(t)).length,
  });
  return out;
}

// ---------- display ----------

// Nights are labelled in a fixed zone so a badge reads the same wherever it's opened.
export const fmtNight = (k) => new Date(k + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const plural = (v, one, many = one + 's') => `${Number(v).toLocaleString('en-US')} ${v === 1 ? one : many}`;
const n = (v) => Number(v).toLocaleString('en-US');

export function whenText(when) {
  if (!when) return '';
  if (when.kind === 'night') return `Earned the night of ${fmtNight(when.night)}`;
  if (when.kind === 'before') return 'Earned before tracking began';
  return 'Earned (date not tracked)';
}

const findPlayer = (players, name) => players.find((p) => p.name.toLowerCase() === String(name ?? '').toLowerCase());
const link = (p) => `<a class="pf-chip c${ci(p.name)}" href="#player/${encodeURIComponent(p.name)}">${esc(p.name)}</a>`;

function missing(el, ctx) {
  const asked = ctx.player ?? '';
  el.innerHTML = `<div class="viz pf-sec">
    <a class="pf-back" href="#board">← Back to the leaderboard</a>
    <h2>Player not found</h2>
    <p>We couldn't find a player called <b>${esc(asked)}</b>. Here is everyone on the squad:</p>
    <div class="pf-chips">${ctx.data.players.map(link).join('')}</div></div>`;
  return true;
}

function tile(label, value) {
  return `<div class="pf-tile"><b>${value}</b><small>${label}</small></div>`;
}

function numbers(label, s) {
  if (!s || !(s.matches > 0)) return null;
  return `<h3>${label}</h3><div class="pf-tiles">${tile('Wins', n(s.wins))}${tile('Kills', n(s.kills))}${tile('Matches', n(s.matches))}${tile('K/D', Number(s.kd).toFixed(2))}${tile('Win %', Number(s.winRate).toFixed(1) + '%')}</div>`;
}

function milestonesHtml(life) {
  if (!life) return '';
  const rows = STATS.map((k) => {
    const m = nextMilestone(life[k]);
    const pct = Math.round(((life[k] - m.from) / m.step) * 100);
    return `<div class="pf-ms"><div class="pf-ms-top"><b>${n(m.togo)} to go</b><span>${n(life[k])} / ${n(m.next)} ${LABEL[k]}</span></div>
      <div class="pf-track" role="img" aria-label="${pct}% of the way to ${n(m.next)} ${LABEL[k]}"><i style="width:${pct}%"></i></div></div>`;
  });
  return `<div class="viz pf-sec"><h2>Next milestones</h2>${rows.join('')}</div>`;
}

function bestsHtml(b) {
  const row = (label, body, sub) => `<div class="pf-best"><small>${label}</small><b>${body}</b><em>${sub}</em></div>`;
  const rows = [
    b.night && row('Best night', plural(b.night.kills, 'kill'), `${fmtNight(b.night.night)} · ${plural(b.night.wins, 'win')} · ${plural(b.night.matches, 'match', 'matches')}`),
    b.week && row('Best week', plural(b.week.kills, 'kill'), `Week of ${fmtNight(b.week.week)} · ${plural(b.week.wins, 'win')}`),
    b.match && row('Biggest match', plural(b.match.kills, 'kill'), `${fmtNight(b.match.night)}${b.match.won ? ' · a win' : ''}`),
  ].filter(Boolean);
  if (!rows.length) return '<p class="pf-quiet">Personal bests appear after the first matches are tracked.</p>';
  const note = b.match ? '' : '<p class="pf-quiet">Biggest match shows up once a single game is caught between two updates.</p>';
  return `<div class="pf-bests">${rows.join('')}</div>${note}`;
}

function streaksHtml(info) {
  const cur = info.current > 0
    ? `<b>${info.current}</b><small>night${info.current === 1 ? '' : 's'} in a row now</small>`
    : '<b>Ready</b><small>your next game night starts a streak</small>';
  const bestRun = info.best > 0
    ? `<b>${info.best}</b><small>night${info.best === 1 ? '' : 's'} in a row, your best</small>`
    : '<b>–</b><small>best run so far</small>';
  return `<div class="pf-streaks"><div>${cur}</div><div>${bestRun}</div></div>`;
}

function badgeHtml(b) {
  const pct = Math.round((b.have / b.need) * 100);
  const state = b.earned
    ? `<span class="pf-when">${esc(whenText(b.when))}</span>`
    : `<div class="pf-track" role="img" aria-label="${n(b.have)} of ${n(b.need)}"><i style="width:${pct}%"></i></div><span class="pf-when">${n(b.have)} / ${n(b.need)}</span>`;
  return `<li class="pf-badge${b.earned ? ' on' : ''}"><b>${esc(b.label)}${b.inferred ? ' <abbr title="Worked out from matching lineups">(inferred)</abbr>' : ''}</b>
    <span class="pf-desc">${esc(b.desc)}</span>${state}<span class="pf-sr">${b.earned ? 'Earned' : 'Locked'}</span></li>`;
}

function shareFor(name) {
  const url = location.href.split('#')[0] + '#player/' + encodeURIComponent(name);
  return { title: `${name} on Squad Stats`, text: `${name} on Squad Stats`, url };
}

async function share(btn, name) {
  const data = shareFor(name);
  const done = (msg) => { btn.textContent = msg; setTimeout(() => { btn.textContent = 'Share profile'; }, 2000); };
  try {
    if (navigator.share) { await navigator.share(data); return; }
    await navigator.clipboard.writeText(data.url);
    done('Link copied');
  } catch (err) {
    if (err?.name !== 'AbortError') done('Copy the address bar link');
  }
}

// Finished seasons load once. Until they arrive, the parts that need them say so, rather
// than showing locked badges that then unlock.
let archives = null, requested = false;

export function render(el, ctx) {
  const p = findPlayer(ctx.data.players, ctx.player);
  if (!p) return missing(el, ctx);
  if (!requested) {
    requested = true;
    loadArchives().catch(() => []).then((a) => { archives = a; ctx.rerender(); });
  }
  const life = p.lifetime?.overall, season = p.season?.overall;
  const color = ci(p.name);
  const others = ctx.data.players.filter((x) => x.name !== p.name);

  let history = '<p class="pf-quiet" role="status">Loading your history…</p>';
  let bestsBlock = history, badgesBlock = history, streakBlock = history;
  if (archives) {
    const histories = [...archives.map((a) => a.history), ctx.history];
    const tl = buildTimeline(histories);
    const days = activeDays(histories, p.name);
    const badges = computeBadges({ name: p.name, timeline: tl, current: life, teammates: others.map((x) => x.name), days });
    bestsBlock = bestsHtml(personalBests(byPlayer(tl.events, p.name)));
    streakBlock = streaksHtml(streakInfo(days, dayKeyOf(ctx.now)));
    const got = badges.filter((b) => b.earned).length;
    badgesBlock = `<p class="pf-quiet">${got} of ${badges.length} earned. Dates are the night a badge was first earned.</p>
      <ul class="pf-badges">${[...badges.filter((b) => b.earned), ...badges.filter((b) => !b.earned)].map(badgeHtml).join('')}</ul>
      <p class="pf-quiet">Single-match badges only count games caught between two updates. “Won with every teammate” is inferred from matching lineups. Totals from before tracking began have no date.</p>`;
  }

  const seasonHtml = numbers('This season', season) ?? `<h3>This season</h3><p class="pf-quiet">A fresh season. Your lifetime numbers are below, and your next game puts you on the board.</p>`;
  const lifeHtml = numbers('Lifetime', life) ?? '<h3>Lifetime</h3><p class="pf-quiet">Stats are on their way. Check back after the next update.</p>';

  el.innerHTML = `<div class="viz pf-sec">
      <a class="pf-back" href="#board">← Back to the leaderboard</a>
      <div class="player c${color} pf-hero"><div><h2 class="pf-name">${esc(p.name)}</h2>
        ${p.level != null ? `<span class="badge">Level ${esc(p.level)}</span>` : ''}</div>
        <button class="pf-share" type="button">Share profile</button></div>
      ${seasonHtml}${lifeHtml}
      <div class="pf-chips" aria-label="Other players">${others.map(link).join('')}</div>
    </div>
    ${milestonesHtml(life)}
    <div class="viz pf-sec"><h2>Streaks</h2>${streakBlock}</div>
    <div class="viz pf-sec"><h2>Personal bests</h2>${bestsBlock}</div>
    <div class="viz pf-sec"><h2>Badges</h2>${badgesBlock}</div>`;
  el.querySelector('.pf-share').onclick = (e) => share(e.currentTarget, p.name);
  return true;
}
