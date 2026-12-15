import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { standings, goalResults, leaders, covered, valueAt, gainBetween, sameDayComparison, NEAR } from '../site/features/seasons.mjs';
import { seasonDate } from '../site/core/state.mjs';

const DIR = new URL('../data/archive/2026-11-01_2026-12-05/', import.meta.url);
const load = async (f) => JSON.parse(await readFile(new URL(f, DIR), 'utf8'));
const [stats, goals, history, season] = await Promise.all(['stats', 'goals', 'history', 'season'].map((f) => load(f + '.json')));

test('last season: 147 player wins against 100, 1,944 kills against 2,000', () => {
  const { totals } = standings(stats);
  assert.deepEqual(totals, { wins: 147, kills: 1944 });
  const [w, k] = goalResults(goals, totals);
  assert.equal(w.hit, true);
  assert.equal(k.hit, false);
  assert.equal(k.pct, 97);
});

test('standings sort by wins and leave out players with no matches', () => {
  const { rows } = standings({ players: [
    { name: 'a', season: { overall: { wins: 1, kills: 5, deaths: 0, matches: 3 } } },
    { name: 'b', season: { overall: { wins: 4, kills: 2, deaths: 2, matches: 9 } } },
    { name: 'idle', season: { overall: { wins: 0, kills: 0, deaths: 0, matches: 0 } } },
    { name: 'broken', error: 'x' },
  ] });
  assert.deepEqual(rows.map((r) => r.name), ['b', 'a']);
  assert.deepEqual(standings(null).totals, { wins: 0, kills: 0 });
});

test('leaders share ties and need a second player and 5 matches for K/D', () => {
  const rows = standings(stats).rows;
  assert.equal(leaders(rows).find((l) => l.key === 'wins').names[0], 'Kaiser2007');
  assert.deepEqual(leaders(rows.slice(0, 1)), []);
  const tied = [{ name: 'a', wins: 2, kills: 1, kd: 9, matches: 2 }, { name: 'b', wins: 2, kills: 0, kd: 1, matches: 8 }, { name: 'c', wins: 0, kills: 0, kd: 0.5, matches: 6 }];
  assert.deepEqual(leaders(tied).find((l) => l.key === 'wins').names, ['a', 'b']);
  assert.equal(leaders(tied).find((l) => l.key === 'kd').names.join(), 'b');
});

test('goals handle missing or odd goal lists', () => {
  assert.deepEqual(goalResults(undefined, { wins: 1, kills: 1 }), []);
  assert.equal(goalResults([{ label: 'x', metric: 'wins', target: 10 }], { wins: 25, kills: 0 })[0].pct, 100);
});

const T = (iso) => Date.parse(iso);
const hist = (...pts) => pts.map(([t, wins, kills]) => ({ t, wins, kills }));

test('valueAt is the latest snapshot at or before the date, else the first', () => {
  const s = hist(['2026-11-05T00:00:00Z', 2, 2], ['2026-11-01T10:00:00Z', 1, 1]);
  assert.equal(valueAt(s, T('2026-11-03T00:00:00Z')).wins, 1);
  assert.equal(valueAt(s, T('2026-10-01T00:00:00Z')).wins, 1); // not recorded yet: first one
  assert.equal(valueAt(s, T('2026-12-01T00:00:00Z')).wins, 2);
  assert.equal(valueAt([], 0), null);
});

test('covered needs a snapshot from anyone within a day and a half', () => {
  const h = { a: hist(['2026-11-01T10:00:00Z', 1, 1]), b: hist(['2026-11-09T10:00:00Z', 1, 1]) };
  assert.equal(covered(h, T('2026-11-02T20:00:00Z')), true);
  assert.equal(covered(h, T('2026-11-05T00:00:00Z')), false);
  assert.equal(covered({}, 0), false);
});

test('gainBetween sums players, counts late joiners from their first snapshot, and skips breaks in recording', () => {
  const h = {
    a: hist(['2026-11-01T00:00:00Z', 10, 100], ['2026-11-10T00:00:00Z', 15, 130]),
    b: hist(['2026-11-01T00:00:00Z', 1, 10], ['2026-11-10T00:00:00Z', 4, 25]),
  };
  assert.deepEqual(gainBetween(h, T('2026-11-01T00:00:00Z'), T('2026-11-10T00:00:00Z')), { wins: 8, kills: 45, players: 2 });
  // b is quiet in between: still counted, with their last total
  h.b = hist(['2026-11-01T00:00:00Z', 1, 10], ['2026-11-04T00:00:00Z', 4, 25]);
  assert.equal(gainBetween(h, T('2026-11-01T00:00:00Z'), T('2026-11-10T00:00:00Z')).wins, 8);
  // a joined later: counted from their first snapshot; c has nothing recorded by the end
  h.b = hist(['2026-11-08T00:00:00Z', 1, 10], ['2026-11-10T00:00:00Z', 4, 25]);
  h.c = hist(['2026-11-20T00:00:00Z', 50, 50]);
  assert.deepEqual(gainBetween(h, T('2026-11-01T00:00:00Z'), T('2026-11-10T00:00:00Z')), { wins: 8, kills: 45, players: 2 });
  // nobody recorded anything for days around the end date: leave it out
  assert.equal(gainBetween(h, T('2026-11-01T00:00:00Z'), T('2026-11-15T00:00:00Z')), null);
  assert.equal(gainBetween(h, T('2026-11-10T00:00:00Z'), T('2026-11-01T00:00:00Z')), null);
});

const past = (history) => ({ season: { start: seasonDate('2026-11-01'), end: seasonDate('2026-12-05') }, history });

test('last season at the same day, from the real archive', () => {
  const start = seasonDate('2026-12-05');
  // Pretend the new season is 14 days old and has its own matching snapshots.
  const now = start.getTime() + 14 * 864e5 + 3 * 36e5;
  const cur = { start, end: seasonDate('2027-03-04'), history: { x: hist([new Date(start.getTime() + 36e5).toISOString(), 0, 0], [new Date(now - 36e5).toISOString(), 5, 60]) } };
  const c = sameDayComparison(past(history), cur, now);
  assert.equal(c.days, 14);
  assert.equal(c.pastDays, 35);
  assert.equal(c.now.wins, 5);
  assert.ok(c.then.wins > 0 && c.then.kills > c.then.wins);
  // At the very end of the season the archive's history adds up to its final standings.
  const full = gainBetween(history, seasonDate('2026-11-01').getTime(), seasonDate('2026-12-06').getTime());
  assert.deepEqual([full.wins, full.kills], [147, 1944]);
});

test('the comparison is left out when it cannot be fair', () => {
  const start = seasonDate('2026-12-05');
  const cur = (now, pts) => ({ start, end: seasonDate('2027-03-04'), history: { x: hist(...pts) } });
  const day = 864e5;
  const ok = [[new Date(start.getTime() + 36e5).toISOString(), 0, 0], [new Date(start.getTime() + 9 * day).toISOString(), 5, 60]];
  // under a day in
  assert.equal(sameDayComparison(past(history), cur(0, ok), start.getTime() + 3 * 36e5), null);
  // longer than last season ran
  assert.equal(sameDayComparison(past(history), cur(0, ok), start.getTime() + 60 * day), null);
  // the current side stopped recording
  assert.equal(sameDayComparison(past(history), cur(0, ok), start.getTime() + 14 * day), null);
  // no start date
  assert.equal(sameDayComparison(past(history), { start: null, history: {} }, Date.now()), null);
  // archive with a break in recording around day 9
  const gap = { x: hist(['2026-11-01T08:00:00Z', 1, 1], ['2026-11-20T08:00:00Z', 9, 9]) };
  assert.equal(sameDayComparison(past(gap), cur(0, ok), start.getTime() + 9 * day), null);
  assert.ok(NEAR > 0);
});
