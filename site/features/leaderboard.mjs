import { bars, sparkline } from '../core/charts.mjs';
import { ci } from '../core/colors.mjs';
import { MODES, PLATFORM, TREND_DAYS, WINDOWS } from '../core/constants.mjs';
import { sortCols } from '../core/controls.mjs';
import { dailyGains, trendPoints } from '../core/daily.mjs';
import { esc, fmtFor } from '../core/format.mjs';
import { state } from '../core/state.mjs';
import { isActive, rankedRows, statsFor } from '../core/stats.mjs';

export const className = 'list';

const AWARDS = [['wins', 'Most wins'], ['kills', 'Most kills'], ['kd', 'Best K/D'], ['winRate', 'Top win %'], ['matches', 'Most played']];
const MAX_AWARDS = 3;

function computeAwards(rows) {
  const out = new Map(rows.map(({ p }) => [p.name, []]));
  for (const [k, label] of AWARDS) {
    // K/D and win % are noisy over a handful of matches.
    const minMatches = k === 'kd' || k === 'winRate' ? 5 : 1;
    const elig = rows.filter(({ s }) => s && s.matches >= minMatches);
    if (elig.length < 2) continue;
    const best = Math.max(...elig.map(({ s }) => s[k]));
    if (!(best > 0)) continue;
    for (const { p, s } of elig) if (s[k] === best) out.get(p.name).push(label);
  }
  return out;
}

const profileHref = (name) => '#player/' + encodeURIComponent(name);
const profileLink = (name) => `<a href="${profileHref(name)}">${esc(name)}</a>`;

function modesTable(p) {
  const head = `<div class="mrow hd"><span></span>${['Wins', 'Kills', 'K/D', 'Win %', 'Games'].map((l) => `<span>${l}</span>`).join('')}</div>`;
  const body = Object.entries(MODES).map(([m, label]) => {
    const s = statsFor(p, state.window, m);
    const cell = (k) => `<span>${s ? fmtFor(k)(s[k]).toString().replace('.0%', '%') : '–'}</span>`;
    return `<div class="mrow ${m === state.mode ? 'cur' : ''}"><span>${label}</span>${['wins', 'kills', 'kd', 'winRate', 'matches'].map(cell).join('')}</div>`;
  }).join('');
  return head + body;
}

function trends(p) {
  const pts = trendPoints(p.name);
  const days = pts.length >= 2 ? dailyGains(pts) : [];
  if (!days.length) return '<div class="note">Trends show up once there are a few more days on record.</div>';
  const sum = (k) => days.reduce((n, d) => n + d[k], 0);
  const kd = (k, d) => (d ? k / d : k);
  const dayKd = days.filter((d) => d.deaths > 0);
  const tile = (label, big, chart, sub) =>
    `<div class="trend"><small>${label}</small><b>${big}</b>${chart}<em>${sub}</em></div>`;
  const latest = pts.at(-1);
  return `<div class="trends">
    ${tile('Wins', sum('wins').toLocaleString(), bars(days.map((d) => d.wins)), 'per day')}
    ${tile('Kills', sum('kills').toLocaleString(), bars(days.map((d) => d.kills)), 'per day')}
    ${tile('K/D', kd(sum('kills'), sum('deaths')).toFixed(2),
      dayKd.length > 1 ? sparkline(dayKd.map((d) => d.kills / d.deaths), dayKd.map((d) => d.t), 1) : '<svg></svg>',
      'daily · ' + kd(latest.kills, latest.deaths).toFixed(2) + ' lifetime')}
  </div>`;
}

// Players with nothing to rank in the current view get a slim row instead of a card of zeros.
function idleRow(p) {
  const when = { week: 'this week', season: 'this season', lifetime: 'yet' }[state.window];
  const mode = state.mode === 'overall' ? '' : MODES[state.mode].toLowerCase() + ' ';
  const msg = p.error && !p.season ? 'No data yet' : `No ${mode}matches ${when}`;
  return `<article class="player idle c${ci(p.name)}" data-name="${esc(p.name)}">
    <div class="name">${profileLink(p.name)}</div>
    ${p.error ? `<span class="badge err" data-tip="${esc('Could not refresh, showing last known stats · ' + p.error)}">stale</span>` : ''}
    <div class="idle-msg">${msg}</div></article>`;
}

export function render(el) {
  const rows = rankedRows();
  if (!rows.length) { el.innerHTML = '<div class="empty">No players yet. Add some to players.json.</div>'; return true; }

  const cols = sortCols();

  const [, sortLabel, sortFmt] = cols.find(([k]) => k === state.sort);
  const max = Math.max(...rows.filter(({ s }) => isActive(s)).map(({ s }) => s[state.sort] ?? 0), 0);
  const tiles = cols.filter(([k]) => k !== state.sort);
  const awards = computeAwards(rows);

  let rank = 0;
  el.innerHTML = rows.map(({ p, s }) => {
    if (!isActive(s)) return idleRow(p);
    rank++;
    const mine = awards.get(p.name);
    const shown = mine.slice(0, MAX_AWARDS);
    const extra = mine.slice(MAX_AWARDS);
    const open = state.open.has(p.name);
    return `
    <article class="player c${ci(p.name)} ${open ? 'open' : ''}" data-name="${esc(p.name)}">
      <div class="head">
        <div class="rank">${rank}</div>
        <div class="who">
          <div class="name">${profileLink(p.name)}</div>
          <div class="meta">
            <span class="badge">${PLATFORM[p.accountType] ?? esc(p.accountType)}</span>
            ${p.error ? `<span class="badge err" data-tip="${esc('Could not refresh, showing last known stats · ' + p.error)}">stale</span>` : ''}
          </div>
        </div>
        <div class="hero"><b>${s ? sortFmt(s[state.sort]) : '–'}</b><small>${sortLabel}</small></div>
      </div>
      ${mine.length ? `<div class="awards">${shown.map((a) => `<span class="badge award">★ ${a}</span>`).join('')}${extra.length ? `<span class="badge award" data-tip="${esc(extra.join(', '))}">+${extra.length}</span>` : ''}</div>` : ''}
      <div class="bar"><i style="width:${max && s ? Math.max(2, (s[state.sort] / max) * 100) : 0}%"></i></div>
      <div class="tiles ${tiles.length === 4 ? 'n4' : ''}">${tiles.map(([k, label, fmt]) =>
        `<div class="tile"><b>${s ? fmt(s[k]) : '–'}</b><small>${label}</small></div>`).join('')}</div>
      <button class="more" aria-expanded="${open}">Details <i>▾</i></button>
      <div class="detail">
        <h3>By mode · ${WINDOWS[state.window]}</h3>
        ${modesTable(p)}
        <h3>Last ${TREND_DAYS} days</h3>
        ${trends(p)}
      </div>
    </article>`;
  }).join('');
  el.onclick = onTap;
  return true;
}

// A tap on a card opens the player's profile. The Details button and what it opens,
// and badges with tooltips, keep their own behavior.
function onTap(e) {
  const card = e.target.closest('.player');
  if (!card) return;
  const btn = e.target.closest('.more');
  if (btn) return toggleDetails(card, btn);
  // The name is a real link, for keyboards and opening in a new tab.
  if (e.target.closest('a')) { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) scrollTo(0, 0); return; }
  if (e.target.closest('.detail, [data-tip]')) return;
  location.hash = profileHref(card.dataset.name);
  scrollTo(0, 0);
}

// Toggle details in place so the page doesn't re-render (and jump).
function toggleDetails(card, btn) {
  const open = card.classList.toggle('open');
  btn.setAttribute('aria-expanded', open);
  state.open[open ? 'add' : 'delete'](card.dataset.name);
}
