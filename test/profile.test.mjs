import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  activeDays, buildTimeline, computeBadges, dayKeyOf, fmtNight, milestoneDate, nextMilestone, personalBests, streakInfo, streakReached, whenText,
} from '../site/features/profile.mjs';

const archive = JSON.parse(readFileSync(new URL('../data/archive/2026-11-01_2026-12-05/history.json', import.meta.url), 'utf8'));
const NAMES = Object.keys(archive);

// A made-up player: lifetime totals at noon UTC on each listed day.
const snap = (day, matches, wins, kills, hour = 20) => ({ t: `${day}T${hour}:00:00Z`, matches, wins, kills, deaths: matches - wins });

test('milestone steps: 50 below 1,000, 100 to 10,000, then 500', () => {
  assert.deepEqual([0, 49, 50, 949, 950].map((v) => nextMilestone(v).next), [50, 50, 100, 950, 1000]);
  assert.deepEqual([999, 1000, 1580, 9999].map((v) => nextMilestone(v).next), [1000, 1100, 1600, 10000]);
  assert.deepEqual([10000, 10001, 12345].map((v) => nextMilestone(v).next), [10500, 10500, 12500]);
  assert.equal(nextMilestone(1580).togo, 20);
  assert.equal(nextMilestone(1600).togo, 100);
});

test('milestone dates: tracked crossings are dated, older totals are not', () => {
  const pts = [{ kind: 'base', wins: 95 }, { kind: 'event', night: '2026-11-02', wins: 99 }, { kind: 'event', night: '2026-11-03', wins: 101 }];
  assert.deepEqual(milestoneDate(pts, 'wins', 100, 101), { kind: 'night', night: '2026-11-03' });
  assert.deepEqual(milestoneDate(pts, 'wins', 50, 101), { kind: 'before' });
  assert.equal(milestoneDate(pts, 'wins', 200, 101), null);
  assert.deepEqual(milestoneDate([], 'wins', 100, 150), { kind: 'unknown' });
  assert.deepEqual(milestoneDate([{ kind: 'gap', wins: 120 }], 'wins', 100, 120), { kind: 'unknown' });
});

test('timeline reads each season on its own', () => {
  const old = { A: [snap('2026-11-01', 10, 1, 10), snap('2026-11-02', 12, 2, 15)] };
  const cur = { A: [snap('2026-11-02', 12, 2, 15), snap('2026-11-03', 13, 2, 17)] }; // restamped copy first
  const tl = buildTimeline([old, cur]);
  assert.equal(tl.events.length, 2);
  assert.deepEqual(tl.events.map((e) => e.total.matches), [12, 13]);
  assert.deepEqual(tl.points.A.map((p) => p.kind), ['base', 'event', 'event']);
});

test('a jump between seasons is a gap, not an invented event', () => {
  const tl = buildTimeline([{ A: [snap('2026-11-01', 10, 1, 10)] }, { A: [snap('2026-12-01', 30, 4, 50)] }]);
  assert.deepEqual(tl.points.A.map((p) => p.kind), ['base', 'gap']);
  assert.equal(tl.events.length, 0);
});

test('archive: totals add up to the archived lifetime numbers', () => {
  const tl = buildTimeline([archive]);
  for (const name of NAMES) {
    const last = archive[name].at(-1);
    assert.equal(tl.points[name].at(-1).matches, last.matches);
    assert.equal(tl.points[name].at(-1).kills, last.kills);
  }
});

test('personal bests only call exact events a single match', () => {
  const tl = buildTimeline([archive]);
  const mine = tl.events.filter((e) => e.player === 'Kaiser2007');
  const b = personalBests(mine);
  assert.ok(b.night.kills > 0 && b.week.kills >= b.night.kills);
  const exactMax = Math.max(...mine.filter((e) => e.exact).map((e) => e.kills));
  assert.equal(b.match.kills, exactMax);
  const manyMatchEvent = Math.max(...mine.map((e) => e.kills));
  assert.ok(manyMatchEvent >= exactMax);
  assert.deepEqual(personalBests([]), { night: null, week: null, match: null });
});

test('record ties keep the earliest date', () => {
  const ev = (night, kills) => ({ player: 'A', t: Date.parse(night + 'T20:00:00Z'), night, kills, wins: 0, matches: 1, exact: true });
  const b = personalBests([ev('2026-11-02', 5), ev('2026-11-09', 5)]);
  assert.equal(b.night.night, '2026-11-02');
  assert.equal(b.match.night, '2026-11-02');
});

test('badge dates are fixed by history and do not move when later data is added', () => {
  const run = (hist) => {
    const tl = buildTimeline([hist]);
    return computeBadges({ name: 'A', timeline: tl, current: { wins: 7, kills: 90, matches: 40 }, teammates: [], days: activeDays([hist], 'A') });
  };
  const h1 = { A: [snap('2026-11-01', 10, 1, 10), snap('2026-11-01', 14, 6, 50, 23), snap('2026-11-02', 16, 6, 60)] };
  const h2 = { A: [...h1.A, snap('2026-11-05', 30, 12, 150)] };
  const pick = (bs, id) => bs.find((b) => b.id === id);
  const a = pick(run(h1), 'wins-night-5'), b = pick(run(h2), 'wins-night-5');
  assert.deepEqual(a.when, { kind: 'night', night: '2026-11-01' });
  assert.deepEqual(a.when, b.when);
  assert.equal(pick(run(h1), 'kills-night-30').earned, true);
  assert.equal(pick(run(h1), 'kills-match-10').earned, false);
});

test('single-match badge needs an exact event', () => {
  const multi = { A: [snap('2026-11-01', 10, 1, 10), snap('2026-11-01', 12, 1, 30, 23)] }; // 2 matches, 20 kills
  const one = { A: [snap('2026-11-01', 10, 1, 10), snap('2026-11-01', 11, 1, 22, 23)] };
  const ok = (h) => computeBadges({ name: 'A', timeline: buildTimeline([h]), current: {}, teammates: [], days: [] }).find((b) => b.id === 'kills-match-10');
  assert.equal(ok(multi).earned, false);
  assert.equal(ok(multi).have, 0);
  assert.equal(ok(one).earned, true);
});

test('archive: lineup badge is inferred, dated and counted', () => {
  const tl = buildTimeline([archive]);
  const others = (n) => NAMES.filter((x) => x !== n);
  const badges = computeBadges({ name: 'Kaiser2007', timeline: tl, current: {}, teammates: others('Kaiser2007'), days: [] });
  const t = badges.find((b) => b.id === 'every-teammate');
  assert.equal(t.inferred, true);
  assert.ok(t.have <= t.need);
  const alone = computeBadges({ name: 'Kaiser2007', timeline: tl, current: {}, teammates: [], days: [] }).find((b) => b.id === 'every-teammate');
  assert.equal(alone.earned, false);
  assert.equal(badges.length, 12);
});

test('milestone badges: total from before tracking is undated', () => {
  const tl = buildTimeline([archive]);
  const life = Object.fromEntries(['wins', 'kills', 'matches'].map((k) => [k, archive.Kaiser2007.at(-1)[k]]));
  const b = computeBadges({ name: 'Kaiser2007', timeline: tl, current: life, teammates: [], days: [] });
  const wins100 = b.find((x) => x.id === 'wins-100');
  assert.equal(wins100.earned, true);
  assert.equal(wins100.when.kind, 'before');
  assert.equal(whenText(wins100.when), 'Earned before tracking began');
});

test('streaks use the day runs and only count while live', () => {
  const keys = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-10'];
  assert.equal(streakReached(keys, 3), '2026-11-03');
  assert.equal(streakReached(keys, 4), null);
  assert.deepEqual([streakInfo(keys, '2026-11-10').current, streakInfo(keys, '2026-11-11').current, streakInfo(keys, '2026-11-12').current], [1, 1, 0]);
  assert.equal(streakInfo(keys, '2026-11-12').best, 3);
  assert.deepEqual(streakInfo([], '2026-11-12'), { best: 0, current: 0, bestRun: null });
});

test('active days come from daily gains', () => {
  const h = { A: [snap('2026-11-01', 1, 0, 0), snap('2026-11-02', 3, 0, 0), snap('2026-11-03', 3, 0, 0), snap('2026-11-04', 5, 0, 0)] };
  assert.deepEqual(activeDays([h, {}], 'A'), ['2026-11-02', '2026-11-04']);
  assert.deepEqual(activeDays([h], 'Nobody'), []);
  assert.equal(typeof dayKeyOf(Date.parse('2026-11-04T20:00:00Z')), 'string');
});

test('night labels do not depend on the viewer', () => {
  assert.equal(fmtNight('2026-11-24'), 'Nov 24, 2026');
  assert.equal(whenText({ kind: 'night', night: '2026-11-24' }), 'Earned the night of Nov 24, 2026');
  assert.equal(whenText(null), '');
});
