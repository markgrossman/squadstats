import { PLAYER_COLORS, ci } from '../core/colors.mjs';
import { esc, signed } from '../core/format.mjs';
import { nightOf, weekOf } from '../../lib/matches.mjs';

export const className = 'viz';

const DAY = 864e5;
export const MIN_MATCHES = 5;
const EPS = 1e-9;

export const CROWNS = [
  { key: 'kpm', label: 'Kills per match', fmt: (v) => v.toFixed(2) },
  { key: 'winRate', label: 'Win %', fmt: (v) => v.toFixed(1) + '%' },
  { key: 'improve', label: 'Biggest improvement', fmt: (v) => signed(v, 2), hint: 'kills per match vs. own lifetime average' },
];

const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

// The moment a week begins: Monday 6am Pacific, as ms. `monday` is YYYY-MM-DD.
export function weekStartMs(monday) {
  for (const h of [13, 14]) { // 6am is 13:00 UTC in summer time, 14:00 otherwise
    const t = Date.parse(`${monday}T${h}:00:00Z`);
    if (nightOf(t) === monday && nightOf(t - 1) !== monday) return t;
  }
  return Date.parse(`${monday}T14:00:00Z`);
}

// What one player gained in [startMs, endMs), from lifetime snapshots. The starting
// point is the last snapshot at or before startMs (else the first we have), so a
// finished week never changes. `baseKpm` is their lifetime kills per match at that point.
export function windowGains(snaps, startMs, endMs = Infinity) {
  if (!snaps?.length) return null;
  const base = [...snaps].reverse().find((s) => Date.parse(s.t) <= startMs) ?? snaps[0];
  const end = [...snaps].reverse().find((s) => Date.parse(s.t) < endMs);
  if (!end || Date.parse(end.t) < Date.parse(base.t)) return null;
  const d = (k) => (end[k] ?? 0) - (base[k] ?? 0);
  return {
    matches: d('matches'), wins: d('wins'), kills: d('kills'), deaths: d('deaths'),
    baseKpm: base.matches > 0 ? base.kills / base.matches : null,
  };
}

// The three crowns for the week starting `monday`. A week is finished once `now` is past its end.
export function weekCrowns(history, monday, now) {
  const start = weekStartMs(monday), end = weekStartMs(addDays(monday, 7));
  const finished = now >= end;
  const rows = [];
  for (const [name, snaps] of Object.entries(history ?? {})) {
    const g = windowGains(snaps, start, end);
    if (!g || g.matches < MIN_MATCHES) continue;
    const kpm = g.kills / g.matches;
    rows.push({ name, matches: g.matches, kpm, winRate: (g.wins / g.matches) * 100, improve: g.baseKpm == null ? null : kpm - g.baseKpm });
  }
  const crowns = {};
  for (const { key } of CROWNS) {
    const pool = rows.filter((r) => r[key] != null).sort((a, b) => b[key] - a[key] || (a.name < b.name ? -1 : 1));
    const base = { finished, eligible: pool.length, winners: [], value: null, runnerUp: null, gap: null };
    if (pool.length < 2) { crowns[key] = { ...base, status: finished ? 'short' : 'open' }; continue; }
    const top = pool[0][key];
    // A crown is for doing something: nobody gets it for being the least-bad.
    if (!(top > 0)) { crowns[key] = { ...base, status: 'none' }; continue; }
    const winners = pool.filter((r) => top - r[key] < EPS).map((r) => r.name);
    const next = pool.find((r) => top - r[key] >= EPS);
    // For improvement, only show the gap to someone who also improved.
    const runner = next && (key !== 'improve' || next[key] > 0) ? next : null;
    crowns[key] = {
      ...base, status: finished ? 'won' : 'leading', winners, value: top,
      runnerUp: runner?.name ?? null, gap: runner ? top - runner[key] : null,
    };
  }
  return { week: monday, start, end, finished, crowns };
}

// Crowns for every finished week from the season's first week up to the one before `now`'s.
// `seasonStart` is YYYY-MM-DD. Returns the weeks (oldest first) and crowns per player.
export function seasonCrowns(history, seasonStart, now) {
  const current = weekOf(now);
  const weeks = [];
  for (let m = weekOf(Date.parse(seasonStart + 'T12:00:00Z')); m < current; m = addDays(m, 7)) {
    weeks.push(weekCrowns(history, m, now));
  }
  const tally = {};
  for (const w of weeks) {
    for (const c of Object.values(w.crowns)) for (const n of c.status === 'won' ? c.winners : []) tally[n] = (tally[n] ?? 0) + 1;
  }
  return { weeks, tally };
}

const dayLabel = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const who = (n) => `<i class="dot" style="background:${PLAYER_COLORS[ci(n)]}"></i>${esc(n)}`;

// What to say when 2+ players qualified but nobody earned the crown. Kind, and open
// while the week is still running.
export function noCrownText(key, finished) {
  const title = finished ? 'No crown this week' : 'Up for grabs';
  const note = {
    kpm: finished ? 'No kills recorded this week' : 'No kills recorded yet',
    winRate: finished ? 'No wins recorded this week' : 'No wins recorded yet',
    improve: finished ? 'Nobody beat their lifetime average' : 'Nobody is above their lifetime average yet',
  }[key];
  return { title, note };
}

function crownRow(def, c) {
  let body;
  if (c.winners.length) {
    const names = c.winners.map((n) => `<span class="cw">${who(n)}</span>`).join('');
    const note = c.winners.length > 1 ? 'Shared crown'
      : c.runnerUp ? `${def.fmt(c.gap).replace(/^\+/, '')} ahead of ${esc(c.runnerUp)}` : '';
    body = `<div class="cr-who">${names}</div>${note ? `<small>${note}</small>` : ''}`;
  } else if (c.status === 'open') {
    body = `<div class="cr-state">Still open</div><small>Needs 2 players with ${MIN_MATCHES}+ matches (${c.eligible} so far)</small>`;
  } else if (c.status === 'short') {
    body = `<div class="cr-state">Not enough players</div><small>Needed 2 with ${MIN_MATCHES}+ matches</small>`;
  } else {
    const t = noCrownText(def.key, c.finished);
    body = `<div class="cr-state">${t.title}</div><small>${t.note}</small>`;
  }
  const val = c.value == null ? '' : `<div class="cr-v">${def.fmt(c.value)}</div>`;
  return `<div class="cr${c.winners.length ? '' : ' none'}"><div class="cr-l"><b>${def.label}</b>${def.hint ? `<small>${def.hint}</small>` : ''}</div>
    <div class="cr-m">${body}</div>${val}</div>`;
}

function seasonStartISO(ctx) {
  const s = ctx.season?.start;
  if (s instanceof Date && !isNaN(s)) return `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`;
  const firsts = Object.values(ctx.history ?? {}).map((a) => Date.parse(a[0]?.t)).filter((t) => t > 0);
  return new Date(Math.min(...firsts, ctx.now)).toISOString().slice(0, 10);
}

export function render(el, ctx) {
  if (!Object.keys(ctx.history ?? {}).length) return false;
  const now = ctx.now ?? Date.now();
  const cur = weekCrowns(ctx.history, weekOf(now), now);
  const { weeks, tally } = seasonCrowns(ctx.history, seasonStartISO(ctx), now);
  const last = weeks.at(-1);
  const season = Object.entries(tally).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  el.innerHTML = `<h2>Weekly crowns</h2>
    <p class="cr-sub">Week of ${dayLabel(cur.week)}, Monday 6am to Monday 6am Pacific. ${MIN_MATCHES}+ matches to qualify; ties share.</p>
    ${CROWNS.map((d) => crownRow(d, cur.crowns[d.key])).join('')}
    ${last ? `<h3>Last week's winners · week of ${dayLabel(last.week)}</h3>${CROWNS.map((d) => crownRow(d, last.crowns[d.key])).join('')}` : ''}
    <h3>Crowns won this season</h3>
    ${season.length ? `<div class="cr-tally">${season.map(([n, c]) => `<span class="badge">${who(n)} <b>♛ ${c}</b></span>`).join('')}</div>`
      : `<p class="cr-empty">No crowns handed out yet. Finished weeks since the season began are counted here, and each Monday at 6am Pacific a new one closes.</p>`}`;
  return true;
}
