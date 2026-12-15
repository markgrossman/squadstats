import { groups, matchEvents, nights, weekOf, nightOf } from '../../lib/matches.mjs';
import { loadArchives } from '../core/archive.mjs';
import { PLAYER_COLORS, ci } from '../core/colors.mjs';
import { confetti } from '../core/confetti.mjs';
import { esc } from '../core/format.mjs';

export const className = 'viz challenges';

const DAY = 864e5;
const LOOKBACK = 4; // weeks with matches that set a target
const MARGIN = 1.1;
const MIN_MATCHES = 5; // for the personal challenge
const PAST_WEEKS = 8;
// Used only until there is a week of earlier play to learn from.
export const START_TARGETS = { kills: 100, wins: 10, trio: 2, nights: 2 };

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ---- Pure calculations. Nothing here reads the clock or the page. ----

// Which three challenges a week gets. The week is its Monday as YYYY-MM-DD, so everyone
// sees the same set, and it rotates from week to week without anyone maintaining it.
export function challengeSet(week) {
  const n = Math.floor(Date.parse(week + 'T00:00:00Z') / (7 * DAY));
  return [
    { id: 'volume', variant: n % 2 ? 'wins' : 'kills' },
    { id: 'teamwork', variant: Math.floor(n / 2) % 2 ? 'nights' : 'trio' },
    { id: 'personal', variant: 'beat-average' },
  ];
}

// Everything the challenges need from history. Each season's history is turned into
// events on its own and the events are joined, never the raw snapshots: the current
// season's first snapshot is a copy of the old one with a new timestamp.
export function buildModel(histories) {
  const events = histories.flatMap((h) => matchEvents(h)).map((e) => ({ ...e, week: weekOf(e.t) }));
  events.sort((a, b) => a.t - b.t);
  const lineups = histories.flatMap((h) => groups(matchEvents(h))).map((g) => ({ ...g, week: weekOf(g.t) }));
  return { histories, events, lineups, players: [...new Set(histories.flatMap((h) => Object.keys(h ?? {})))] };
}

export const weeksWithMatches = (model) => [...new Set(model.events.map((e) => e.week))].sort();

// The week's totals, and each player's part in them.
export function weekTotals(model, week) {
  const events = model.events.filter((e) => e.week === week);
  const per = (f) => Object.fromEntries(model.players.map((p) => [p, f(p)]));
  const kills = per((p) => events.filter((e) => e.player === p).reduce((n, e) => n + e.kills, 0));
  const wins = per((p) => events.filter((e) => e.player === p).reduce((n, e) => n + e.wins, 0));
  const trio = per(() => 0);
  let trioWins = 0;
  for (const g of model.lineups) {
    if (g.week !== week || g.players.length < 3) continue;
    trioWins += g.wins;
    for (const p of g.players) trio[p] += g.wins;
  }
  const bigNights = nights(events).filter((n) => n.players.length >= 3);
  const nightsBy = per((p) => bigNights.filter((n) => n.players.some((x) => x.name === p)).length);
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  return {
    events,
    kills: { total: sum(kills), by: kills },
    wins: { total: sum(wins), by: wins },
    trio: { total: trioWins, by: trio },
    nights: { total: bigNights.length, by: nightsBy },
  };
}

// Median of up to four earlier weeks with matches, plus 10%, rounded up.
export function targetFrom(values, fallback) {
  if (!values.length) return fallback;
  return Math.max(1, Math.ceil(median(values.slice(-LOOKBACK)) * MARGIN - 1e-9));
}

// A player's lifetime kills per match from the newest snapshot taken before the week
// began (in any season's history), or null if there isn't one.
export function lifetimeAt(histories, player, week) {
  let best = null;
  for (const h of histories) {
    for (const s of h?.[player] ?? []) {
      if (weekOf(s.t) < week && s.matches > 0 && (!best || Date.parse(s.t) > Date.parse(best.t))) best = s;
    }
  }
  return best ? { kpm: best.kills / best.matches, matches: best.matches } : null;
}

export const personalTarget = (playerCount) => Math.min(3, Math.max(1, Math.ceil(playerCount / 2)));

const LABELS = {
  kills: ['Squad kills', 'Kills added up across everyone this week.'],
  wins: ['Player wins', "Everyone's wins added up, so a win by a trio counts 3."],
  trio: ['Shared wins', 'Wins with 3 or more of you in the match, each counted once.'],
  nights: ['Squad nights', 'Nights with 3 or more of you playing.'],
};

// The week's three challenges, with targets from earlier weeks only, so the same week
// gives the same answer however often it is asked.
export function weekChallenges(model, week) {
  const earlier = weeksWithMatches(model).filter((w) => w < week);
  const totals = weekTotals(model, week);
  const out = [];
  for (const c of challengeSet(week)) {
    if (c.id !== 'personal') {
      const past = earlier.map((w) => weekTotals(model, w)[c.variant].total);
      const t = totals[c.variant];
      out.push({ ...c, label: LABELS[c.variant][0], how: LABELS[c.variant][1], value: t.total, target: targetFrom(past, START_TARGETS[c.variant]), by: t.by, fixed: !past.length });
      continue;
    }
    const beat = [];
    for (const p of model.players) {
      const mine = totals.events.filter((e) => e.player === p);
      const matches = mine.reduce((n, e) => n + e.matches, 0);
      const base = lifetimeAt(model.histories, p, week);
      if (matches < MIN_MATCHES || !base) continue;
      const kpm = mine.reduce((n, e) => n + e.kills, 0) / matches;
      if (kpm > base.kpm) beat.push({ name: p, kpm, base: base.kpm, matches });
    }
    out.push({ ...c, label: 'Beat your average', how: `Players with ${MIN_MATCHES}+ matches this week and more kills per match than their lifetime average going in.`,
      value: beat.length, target: personalTarget(model.players.length), beat, fixed: false });
  }
  return out.map((c) => ({ ...c, done: c.value >= c.target }));
}

// The nights left in the week, counting the current one (7 on Monday night, 1 on Sunday).
export function nightsLeft(week, now) {
  const idx = Math.round((Date.parse(nightOf(now) + 'T00:00:00Z') - Date.parse(week + 'T00:00:00Z')) / DAY);
  return Math.max(0, 7 - idx);
}

// Finished weeks that had matches, newest last, with how many challenges were won.
export function pastWeeks(model, week, count = PAST_WEEKS) {
  return weeksWithMatches(model).filter((w) => w < week).slice(-count).map((w) => {
    const cs = weekChallenges(model, w);
    return { week: w, done: cs.filter((c) => c.done).length, total: cs.length };
  });
}

// ---- Page ----

let archives = null, requested = false;
const celebrated = new Set(); // for browsers where storage is unavailable

function firstTime(key) {
  if (celebrated.has(key)) return false;
  celebrated.add(key);
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, '1');
  } catch {}
  return true;
}

const dateLabel = (w) => new Date(w + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const n0 = (n) => n.toLocaleString();

function who(c) {
  if (c.id === 'personal') {
    if (!c.beat.length) return '';
    return c.beat.sort((a, b) => b.kpm / b.base - a.kpm / a.base).map((b) =>
      `<li data-tip="${esc(b.name)}: ${b.kpm.toFixed(2)} kills per match, usual ${b.base.toFixed(2)}"><i style="background:${PLAYER_COLORS[ci(b.name)]}"></i>${esc(b.name)} <b>${b.kpm.toFixed(1)}</b> <span>vs ${b.base.toFixed(1)}</span></li>`).join('');
  }
  return Object.entries(c.by).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([name, v]) =>
    `<li><i style="background:${PLAYER_COLORS[ci(name)]}"></i>${esc(name)} <b>${n0(v)}</b></li>`).join('');
}

function bar(c) {
  const full = Math.max(c.target, c.value);
  if (c.id === 'volume') {
    return Object.entries(c.by).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([name, v]) =>
      `<i style="width:${(v / full) * 100}%;background:${PLAYER_COLORS[ci(name)]}" data-tip="${esc(name)}: ${n0(v)}"></i>`).join('');
  }
  return c.value ? `<i style="width:${(c.value / full) * 100}%;background:#7470f4"></i>` : '';
}

function card(c, week) {
  const left = c.target - c.value;
  const note = c.done ? `<span class="trophy">🏆</span> Challenge done${c.value > c.target ? ` · ${n0(c.value - c.target)} over` : ''} 🎉`
    : `${n0(left)} to go`;
  const people = who(c);
  return `<div class="goal chal${c.done ? ' done' : ''}" data-key="${esc(`challengeCelebrated:${week}:${c.id}`)}">
    <div class="goal-top"><b>${esc(c.label)}</b><span>${n0(c.value)} / ${n0(c.target)}</span></div>
    <div class="goal-track"><div class="goal-bar" role="img" aria-label="${n0(c.value)} of ${n0(c.target)}">${bar(c)}</div></div>
    <small>${note}</small>
    <p class="chal-how">${esc(c.how)}${c.fixed ? ' Starting target until there is a week of play to learn from.' : ''}</p>
    ${people ? `<ul class="chal-who">${people}</ul>` : ''}</div>`;
}

export function render(el, ctx) {
  const state = ctx.state ?? {};
  if (!state.data) return false;
  if (!archives) {
    // Archives load once; then draw again with the full history so targets never jump.
    if (!requested) {
      requested = true;
      loadArchives().catch(() => []).then((a) => { archives = a ?? []; ctx.rerender(); });
    }
    el.innerHTML = '<h2>Weekly challenges</h2><p class="chal-loading">Loading this week’s challenges…</p>';
    return true;
  }
  const model = buildModel([...archives.map((a) => a.history), ctx.history ?? {}]);
  const week = weekOf(ctx.now);
  const cs = weekChallenges(model, week);
  const past = pastWeeks(model, week);
  const daysLeft = nightsLeft(week, ctx.now);
  const wonPast = past.reduce((n, p) => n + p.done, 0), outOf = past.reduce((n, p) => n + p.total, 0);
  el.innerHTML = `<h2>Weekly challenges</h2>
    <p class="chal-meta">Week of ${dateLabel(week)} · resets Monday 6am Pacific · ${daysLeft === 1 ? 'last night' : daysLeft + ' nights left'}</p>
    ${cs.map((c) => card(c, week)).join('')}
    ${past.length ? `<h3>Past weeks · ${wonPast} of ${outOf} won</h3>
      <ul class="chal-past">${past.map((p) => `<li class="${p.done === p.total ? 'all' : ''}" aria-label="Week of ${dateLabel(p.week)}: ${p.done} of ${p.total} challenges won"><b>${p.done}/${p.total}</b><span>${dateLabel(p.week)}</span></li>`).join('')}</ul>` : ''}
    <p class="fine">Targets are the median of the last 4 weeks with matches plus 10%, using only earlier weeks, so they never move. Squad kills and player wins add up each player (a trio win counts 3); shared wins and squad nights count once. Who played together is inferred from matching stat changes.</p>`;
  const fresh = [...el.querySelectorAll('.goal.done')].filter((d) => firstTime(d.dataset.key));
  if (fresh.length) confetti();
  return true;
}
