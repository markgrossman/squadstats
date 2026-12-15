import { finishedNight, groups, matchEvents, nightOf, nights } from '../../lib/matches.mjs';
import { PLAYER_COLORS, ci } from '../core/colors.mjs';
import { esc } from '../core/format.mjs';

export const className = 'viz last-night';

const DAY = 864e5;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};
const round2 = (n) => Math.round(n * 100) / 100;

// "Sat, Dec 12" for a night given as YYYY-MM-DD.
export const dateLabel = (night) =>
  new Date(night + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

// The night's heading. `finished` is false only while the squad may still be playing.
export function nightTitle(night, now, finished = true) {
  const today = nightOf(now);
  if (night === today) return finished ? 'Tonight' : 'Tonight so far';
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - DAY).toISOString().slice(0, 10);
  return night === yesterday ? 'Last night' : dateLabel(night);
}

// A Date at local midnight (as the page keeps the season start) to YYYY-MM-DD.
export const dayString = (d) => (d ? d.toLocaleDateString('en-CA') : null);

// Everything the card needs from the history: events, inferred lineups, and the
// nights of this season (all nights when the season start is unknown).
export function seasonModel(history, seasonStart = null) {
  const events = matchEvents(history);
  return {
    events,
    lineups: groups(events),
    nights: nights(events).filter((n) => !seasonStart || n.night >= seasonStart),
  };
}

// A player's lifetime kills per match as of the end of the night before `night`;
// null if there is no snapshot from before it. Past nights never change.
export function lifetimeKpmBefore(snaps, night) {
  const before = (snaps ?? []).filter((s) => nightOf(s.t) < night).at(-1);
  return before?.matches > 0 ? before.kills / before.matches : null;
}

// Wins as the page can honestly count them. nights() adds up each player's own wins,
// so a trio win is 3 there; shared wins come from inferred lineups and count once.
export function winBreakdown(night, events, lineups) {
  const mine = events.filter((e) => e.night === night);
  const playerWins = mine.reduce((n, e) => n + e.wins, 0);
  const grouped = lineups.filter((g) => g.night === night);
  const shared = grouped.reduce((n, g) => n + g.wins, 0);
  const solo = mine.reduce((n, e) => n + (e.modes?.solo.wins ?? 0), 0);
  const inLineups = grouped.reduce((n, g) => n + g.wins * g.players.length, 0);
  // Wins that are in neither a lineup nor solo: no lineup could be worked out.
  const other = Math.max(0, playerWins - inLineups - solo);
  return { shared, solo, other, playerWins };
}

// The explanation under the tiles. A one-player night has nothing to explain: the
// Wins tile already counts every win.
export function noteText(playerCount, wins) {
  if (playerCount < 2) return '';
  const extra = [wins.solo > 0 && plural(wins.solo, 'solo win'), wins.other > 0 && `${plural(wins.other, 'win')} with no lineup we could work out`].filter(Boolean);
  return 'Shared wins are matches won by players who played together (inferred), counted once. Matches add up each player’s own games.'
    + (extra.length ? ` Also ${extra.join(' and ')}.` : '');
}

// "3rd-best kill night this season", or null when it wouldn't be much to cheer about.
export function killRank(night, seasonNights) {
  const mine = seasonNights.find((n) => n.night === night);
  if (!mine || seasonNights.length < 2 || mine.kills <= 0) return null;
  const others = seasonNights.filter((n) => n !== mine);
  const rank = 1 + others.filter((n) => n.kills > mine.kills).length;
  if (rank > 5 || rank > Math.ceil(seasonNights.length / 2)) return null;
  if (rank === 1) return others.some((n) => n.kills === mine.kills) ? 'Ties the best kill night this season' : 'Best kill night this season';
  return `${ordinal(rank)}-best kill night this season`;
}

// One highlight per player. Awards are only given when they say something: a
// comparison needs at least two players, and per-match numbers need 3+ matches.
// "Biggest match" uses only single-match (exact) events.
export function highlights(night, nightRow, events, history) {
  const players = nightRow.players;
  const kpm = (p) => p.kills / p.matches;
  const best = (list, score) => {
    const top = Math.max(...list.map(score));
    const holders = list.filter((p) => score(p) === top);
    return { top, holders };
  };
  const awards = new Map();
  const give = (p, a) => { if (!awards.has(p.name)) awards.set(p.name, []); awards.get(p.name).push(a); };

  if (players.length > 1) {
    const { top, holders } = best(players, (p) => p.kills);
    if (top > 0 && holders.length === 1) give(holders[0], { kind: 'kills', text: `Most kills · ${top}` });
  }
  const gainers = players.filter((p) => p.matches >= 3).map((p) => {
    const life = lifetimeKpmBefore(history?.[p.name], night);
    return life === null ? null : { p, life, gain: kpm(p) - life };
  }).filter((x) => x && x.gain > 0);
  if (gainers.length) {
    const top = gainers.reduce((a, b) => (b.gain > a.gain ? b : a));
    give(top.p, { kind: 'improved', text: `${round2(kpm(top.p)).toFixed(2)} kills per match, up from ${round2(top.life).toFixed(2)} lifetime` });
  }
  const regulars = players.filter((p) => p.matches >= 3);
  if (regulars.length > 1) {
    const { top, holders } = best(regulars, kpm);
    if (top > 0 && holders.length === 1) give(holders[0], { kind: 'kpm', text: `Best kills per match · ${round2(top).toFixed(2)}` });
  }

  const out = {};
  for (const p of players) {
    const exact = events.filter((e) => e.night === night && e.player === p.name && e.exact);
    const biggest = Math.max(0, ...exact.map((e) => e.kills));
    const bigText = { kind: 'biggest', text: `Biggest match · ${plural(biggest, 'kill')}` };
    out[p.name] = awards.get(p.name)?.[0]
      ?? (biggest >= 5 ? bigText : null)
      ?? (p.wins > 0 ? { kind: 'wins', text: plural(p.wins, 'win') } : null)
      ?? (biggest >= 1 ? bigText : null)
      ?? { kind: 'played', text: `Played ${plural(p.matches, 'match', 'matches')}` };
  }
  return out;
}

export function recap(d) {
  const parts = [];
  if (d.players.length > 1 ? d.wins.shared > 0 : d.wins.playerWins > 0) {
    parts.push(d.players.length > 1 ? plural(d.wins.shared, 'shared win') : plural(d.wins.playerWins, 'win'));
  }
  parts.push(plural(d.kills, 'kill'), plural(d.matches, 'match', 'matches'));
  return parts.join(', ');
}

// Everything shown for one night.
export function describeNight(night, model, history) {
  const n = model.nights.find((x) => x.night === night);
  if (!n) return null;
  const hl = highlights(night, n, model.events, history);
  const players = [...n.players].sort((a, b) => b.kills - a.kills || (a.name < b.name ? -1 : 1))
    .map((p) => ({ ...p, highlight: hl[p.name] }));
  const d = {
    night, kills: n.kills, matches: n.matches, players,
    wins: winBreakdown(night, model.events, model.lineups),
    rank: killRank(night, model.nights),
  };
  d.recap = recap(d);
  return d;
}

// The earlier and later nights next to `night` in the list, or null at the ends.
export function neighbours(list, night) {
  const i = list.findIndex((n) => n.night === night);
  return { earlier: i > 0 ? list[i - 1].night : null, later: i >= 0 && i < list.length - 1 ? list[i + 1].night : null };
}

// ---- page ----

let selected = null; // null follows the newest night
const pageExists = new Map(); // night -> whether /night/<night>/ is published

// Asks ahead of the tap so the share handler can stay synchronous inside the gesture.
function probeNightPage(night) {
  if (pageExists.has(night)) return;
  pageExists.set(night, false);
  // A local test server would log the expected 404 as a page error (and some answer any folder with a listing).
  if (['localhost', '127.0.0.1', '[::1]', ''].includes(location.hostname)) return;
  fetch(new URL(`night/${night}/index.html`, location.href), { method: 'HEAD' })
    .then((r) => pageExists.set(night, r.ok))
    .catch(() => {});
}

const shareUrl = (night) => (pageExists.get(night) ? new URL(`night/${night}/`, location.href) : new URL('#home', location.href)).href;

async function share(text, url) {
  if (navigator.share) {
    try { await navigator.share({ text, url }); return ''; } catch (err) { if (err?.name === 'AbortError') return ''; }
  }
  try { await navigator.clipboard.writeText(`${text} ${url}`); return 'Copied to clipboard'; } catch { return 'Could not share from this browser'; }
}

function draw(el, ctx, model, focus) {
  const list = model.nights;
  const newest = list.at(-1).night;
  const night = list.some((n) => n.night === selected) ? selected : newest;
  const d = describeNight(night, model, ctx.history);
  const { earlier, later } = neighbours(list, night);
  const finished = night !== newest || finishedNight(ctx.history, ctx.now) === night || nightOf(ctx.now) !== night;
  const title = nightTitle(night, ctx.now, finished);
  const solo = d.players.length === 1;
  const w = d.wins;
  const sub = [title === dateLabel(night) ? '' : dateLabel(night), solo ? '' : plural(d.players.length, 'player')].filter(Boolean).join(' · ');
  const note = noteText(d.players.length, w);
  const stale = ctx.data?.players?.some((p) => p.error);
  const arrow = (id, target, glyph, label) => `<button type="button" class="ln-arrow" data-ln="${id}" ${target ? `data-night="${target}" aria-label="${label}, ${dateLabel(target)}"` : `disabled aria-label="${label} (none)"`}>${glyph}</button>`;

  el.innerHTML = `<div class="ln-head">
      ${arrow('earlier', earlier, '←', 'Earlier night')}
      <div class="ln-title"><h2>${esc(title)}</h2>${sub ? `<span>${esc(sub)}</span>` : ''}</div>
      ${arrow('later', later, '→', 'Later night')}
    </div>
    <div class="totals ln-totals">
      <div><b>${solo ? w.playerWins : w.shared}</b><small>${solo ? 'Wins' : 'Shared wins'}</small></div>
      <div><b>${d.kills}</b><small>Kills</small></div>
      <div><b>${d.matches}</b><small>Matches</small></div>
    </div>
    ${note ? `<p class="ln-note">${esc(note)}</p>` : ''}
    ${d.rank ? `<p class="ln-rank">${esc(d.rank)}</p>` : ''}
    <ul class="ln-players">${d.players.map((p) => `<li>
      <i class="dot" style="background:${PLAYER_COLORS[ci(p.name)]}"></i>
      <div><b>${esc(p.name)}</b><span>${plural(p.matches, 'match', 'matches')} · ${plural(p.kills, 'kill')} · ${plural(p.wins, 'win')}</span></div>
      <em class="badge ln-hl">${esc(p.highlight.text)}</em></li>`).join('')}</ul>
    ${stale && night === newest ? '<p class="fine">Some players could not be refreshed, so their numbers may be a little behind.</p>' : ''}
    <div class="ln-foot"><button type="button" class="chip ln-share">Share</button><span class="ln-status" role="status" aria-live="polite"></span></div>`;

  probeNightPage(night);
  for (const b of el.querySelectorAll('.ln-arrow[data-night]')) {
    b.addEventListener('click', () => {
      selected = b.dataset.night === newest ? null : b.dataset.night;
      draw(el, ctx, model, b.dataset.ln);
    });
  }
  const status = el.querySelector('.ln-status');
  el.querySelector('.ln-share').addEventListener('click', async () => {
    const text = `${title === 'Tonight so far' || title === 'Tonight' ? 'Tonight' : title}: ${d.recap}`;
    status.textContent = await share(text, shareUrl(night));
  });
  // The arrow that was used is gone after redrawing; keep focus on it, or on the other one if it is now disabled.
  if (focus) (el.querySelector(`[data-ln="${focus}"]:not([disabled])`) ?? el.querySelector('.ln-arrow:not([disabled])'))?.focus();
}

export function render(el, ctx) {
  const model = seasonModel(ctx.history, dayString(ctx.season?.start));
  if (!model.nights.length) return false;
  draw(el, ctx, model, null);
  return true;
}
