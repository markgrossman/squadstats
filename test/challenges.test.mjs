import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  START_TARGETS, buildModel, challengeSet, lifetimeAt, nightsLeft, pastWeeks, personalTarget, targetFrom, weekChallenges, weekTotals, weeksWithMatches,
} from '../site/features/challenges.mjs';

const archive = JSON.parse(await readFile(new URL('../data/archive/2026-11-01_2026-12-05/history.json', import.meta.url), 'utf8'));

// Made-up history: each entry is [time, lifetime matches, wins, kills] for one player, squad mode.
const snap = (t, matches, wins, kills) => ({
  t, matches, wins, kills, deaths: matches - wins, minutesPlayed: matches * 20,
  modes: { solo: { matches: 0, wins: 0, kills: 0, deaths: 0 }, duo: { matches: 0, wins: 0, kills: 0, deaths: 0 }, squad: { matches, wins, kills, deaths: matches - wins } },
});
const history = (rows) => Object.fromEntries(Object.entries(rows).map(([p, r]) => [p, r.map((x) => snap(...x))]));

// Three players with a lifetime average of 1 kill per match, then one big Tuesday-night run
// (week of Mon 2026-12-07), and nothing in the week of 12-14.
const base = '2026-12-06T20:00:00Z';
const tue = '2026-12-09T05:00:00Z'; // Tuesday 9pm Pacific, still the 12-08 night
const made = history({
  A: [[base, 100, 20, 100], [tue, 110, 25, 130]],
  B: [[base, 100, 20, 100], [tue, 110, 25, 105]],
  C: [[base, 100, 20, 100], [tue, 110, 25, 110]],
});

test('the same week always gets the same three challenges', () => {
  assert.deepEqual(challengeSet('2026-12-07'), challengeSet('2026-12-07'));
  assert.deepEqual(challengeSet('2026-12-07').map((c) => c.id), ['volume', 'teamwork', 'personal']);
  // They rotate week to week.
  const seen = new Set([0, 1, 2, 3].map((i) => JSON.stringify(challengeSet(`2026-12-${String(7 + 7 * i).padStart(2, '0')}`).slice(0, 2).map((c) => c.variant))));
  assert.ok(seen.size > 1);
});

test('target is the median of the last 4 weeks plus 10%, rounded up', () => {
  assert.equal(targetFrom([10, 20, 30, 40], 99), 28); // median 25 -> 27.5
  assert.equal(targetFrom([1, 100, 10, 20, 30, 40], 99), 28); // only the last 4
  assert.equal(targetFrom([10], 99), 11);
  assert.equal(targetFrom([0, 0], 99), 1); // never zero
  assert.equal(targetFrom([], 99), 99);
});

test('a brand-new season with no earlier data uses fixed starting targets', () => {
  const model = buildModel([made]);
  const cs = weekChallenges(model, '2026-12-07');
  const volume = cs.find((c) => c.id === 'volume');
  assert.equal(volume.target, START_TARGETS[volume.variant]);
  assert.ok(volume.fixed);
  assert.deepEqual(pastWeeks(model, '2026-12-07'), []);
  // Empty history and a failed archive load don't throw either.
  const empty = weekChallenges(buildModel([{}]), '2026-12-07');
  assert.equal(empty.length, 3);
  assert.ok(empty.every((c) => c.value === 0 && !c.done));
});

test('a week with no matches is left out of the targets and the past-weeks row', () => {
  const later = history({
    A: [[base, 100, 20, 100], [tue, 110, 25, 130], ['2026-12-23T05:00:00Z', 120, 30, 160]],
  });
  const model = buildModel([later]);
  assert.deepEqual(weeksWithMatches(model), ['2026-12-07', '2026-12-21']);
  assert.deepEqual(pastWeeks(model, '2026-12-21').map((p) => p.week), ['2026-12-07']);
  // Week of 12-28 has had no play yet; the empty weeks in between don't pull its target down.
  const cs = weekChallenges(model, '2026-12-28');
  assert.ok(cs.every((c) => c.value === 0 && !c.done));
  const volume = cs.find((c) => c.id === 'volume');
  assert.ok(!volume.fixed);
  // Two weeks with play (and two empty ones) feed the median, as the 2 real weeks only.
  const values = ['2026-12-07', '2026-12-21'].map((w) => weekTotals(model, w)[volume.variant].total);
  assert.equal(volume.target, targetFrom(values, 0));
});

test('a completed challenge is marked done and the personal one counts players above their average', () => {
  const model = buildModel([made]);
  const personal = weekChallenges(model, '2026-12-07').find((c) => c.id === 'personal');
  // Each played 10 matches. A made 30 kills (3.0 vs 1.0), B 5 (0.5), C 10 (1.0, not above).
  assert.deepEqual(personal.beat.map((b) => b.name), ['A']);
  assert.equal(personal.value, 1);
  assert.equal(personal.target, 2);
  assert.equal(personal.done, false);
  const bigger = history({
    A: [[base, 100, 20, 100], [tue, 110, 25, 130]],
    B: [[base, 100, 20, 100], [tue, 110, 25, 130]],
    C: [[base, 100, 20, 100], [tue, 110, 25, 100]],
  });
  assert.equal(weekChallenges(buildModel([bigger]), '2026-12-07').find((c) => c.id === 'personal').done, true);
});

test('players with fewer than 5 matches, or no earlier snapshot, are not counted', () => {
  const few = history({ A: [[base, 100, 20, 100], [tue, 103, 21, 90]], B: [[tue, 10, 1, 50], ['2026-12-09T06:00:00Z', 20, 5, 90]] });
  const personal = weekChallenges(buildModel([few]), '2026-12-07').find((c) => c.id === 'personal');
  assert.equal(personal.value, 0);
});

test('shared wins count a trio win once, player wins count it three times', () => {
  const t = weekTotals(buildModel([made]), '2026-12-07');
  assert.equal(t.wins.total, 15);
  assert.equal(t.trio.total, 5);
  assert.deepEqual(t.trio.by, { A: 5, B: 5, C: 5 });
  assert.equal(t.nights.total, 1); // one night with 3 players
  assert.equal(t.kills.total, 30 + 5 + 10);
});

test('past results and targets do not change when later weeks arrive', () => {
  const model = buildModel([archive]);
  const weeks = weeksWithMatches(model);
  const w = weeks[5];
  const before = JSON.stringify(weekChallenges(model, w));
  // Same week from a history that ends two weeks earlier gives the same result.
  const cutoff = Date.parse(weeks[7] + 'T00:00:00Z');
  const trimmed = Object.fromEntries(Object.entries(archive).map(([p, s]) => [p, s.filter((x) => Date.parse(x.t) < cutoff)]));
  assert.equal(JSON.stringify(weekChallenges(buildModel([trimmed]), w)), before);
});

test('archive weeks have sensible targets and the first week uses fixed ones', () => {
  const model = buildModel([archive]);
  const weeks = weeksWithMatches(model);
  const first = weekChallenges(model, weeks[0]);
  assert.ok(first.filter((c) => c.id !== 'personal').every((c) => c.fixed));
  for (const w of weeks.slice(1)) {
    for (const c of weekChallenges(model, w)) {
      assert.ok(c.target >= 1 && Number.isInteger(c.target), `${w} ${c.variant}`);
      assert.ok(!c.fixed || c.id === 'personal');
    }
  }
  // Known week from the engine's tests: 45 player wins in the week of 2026-11-02.
  const wk = weeks.includes('2026-11-02') ? weekChallenges(model, '2026-11-02') : [];
  const volume = wk.find((c) => c.id === 'volume');
  if (volume.variant === 'wins') assert.equal(volume.value, 45);
});

test('seasons are joined by events, never by snapshots', () => {
  // Current season's first snapshot repeats the old season's last one with a new time.
  const old = history({ A: [['2026-11-02T20:00:00Z', 100, 20, 100], ['2026-11-04T05:00:00Z', 110, 25, 130]] });
  const fresh = history({ A: [['2026-11-08T20:00:00Z', 110, 25, 130], ['2026-11-10T05:00:00Z', 120, 30, 150]] });
  const model = buildModel([old, fresh]);
  assert.equal(model.events.length, 2);
  assert.equal(model.events.reduce((n, e) => n + e.matches, 0), 20);
});

test('lifetime average comes from the last snapshot before the week began', () => {
  const h = history({ A: [['2026-12-01T20:00:00Z', 100, 20, 100], ['2026-12-06T20:00:00Z', 200, 40, 300], ['2026-12-08T20:00:00Z', 300, 80, 900]] });
  assert.equal(lifetimeAt([h], 'A', '2026-12-07').kpm, 1.5); // 300/200, not today's 3.0
  assert.equal(lifetimeAt([h], 'A', '2026-11-30'), null);
  assert.equal(lifetimeAt([h], 'Nobody', '2026-12-07'), null);
});

test('nights left and the personal target', () => {
  assert.equal(nightsLeft('2026-12-07', '2026-12-08T20:00:00Z'), 6); // Tuesday
  assert.equal(nightsLeft('2026-12-07', '2026-12-14T03:00:00Z'), 1); // Sunday night, 7pm
  assert.equal(personalTarget(5), 3);
  assert.equal(personalTarget(3), 2);
  assert.equal(personalTarget(1), 1);
});
