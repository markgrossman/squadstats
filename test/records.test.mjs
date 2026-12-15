import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dailyGains, dayKey, dayLabel, dayRuns, nightBefore, recentNights } from '../site/core/daily.mjs';
import { computeRecords } from '../site/features/records.mjs';

// The archived season never changes, so these tests don't depend on the live data.
const archive = JSON.parse(await readFile(new URL('../data/archive/2026-11-01_2026-12-05/history.json', import.meta.url), 'utf8'));
const names = Object.keys(archive);
const ARCHIVE_NOW = Date.parse('2026-12-05T20:00:00Z');

const MODES = ['solo', 'duo', 'squad'];
const zero = () => ({ matches: 0, wins: 0, kills: 0, deaths: 0 });
// A snapshot with running totals; `mode` says where the matches were played.
const snap = (t, total, mode = 'squad') => ({
  t, ...total, minutesPlayed: 0,
  modes: Object.fromEntries(MODES.map((m) => [m, m === mode ? { ...total } : zero()])),
});
const totals = (matches, wins, kills, deaths = 0) => ({ matches, wins, kills, deaths });

test('a session from 10pm to 2am counts as one night', () => {
  // 10pm and 2am Pacific on 12-12 to 12-13 (UTC+8 in winter).
  const pts = [
    snap('2026-12-11T20:00:00Z', totals(10, 1, 20)), // earlier night
    snap('2026-12-13T06:00:00Z', totals(12, 1, 25)), // 10pm 12-12
    snap('2026-12-13T10:00:00Z', totals(15, 2, 33)), // 2am 12-13
  ];
  const days = dailyGains(pts);
  assert.equal(days.length, 1);
  assert.deepEqual([days[0].day, days[0].matches, days[0].kills], ['2026-12-12', 5, 13]);
});

test('streaks follow nights, so a late session does not break or double a run', () => {
  assert.deepEqual(dayRuns(['2026-12-10', '2026-12-11', '2026-12-12']).best, { start: '2026-12-10', end: '2026-12-12', len: 3 });
  assert.equal(dayKey('2026-12-12T07:59:00Z'), '2026-12-11'); // 11:59pm
  assert.equal(dayKey('2026-12-12T08:01:00Z'), '2026-12-11'); // 12:01am is still the night before
  assert.equal(dayKey('2026-12-12T14:00:00Z'), '2026-12-12'); // 6:00am
});

test('"yesterday" in streaks moves at 6am Pacific and survives clock changes', () => {
  const history = { A: [snap('2026-12-10T20:00:00Z', totals(0, 0, 0)), snap('2026-12-11T20:00:00Z', totals(3, 0, 5)), snap('2026-12-12T20:00:00Z', totals(6, 0, 9))] };
  // Night of 12-11 and 12-12 are played. At 5:59am on 12-14 the current night is 12-13, so 12-12 is yesterday.
  const live = (iso) => computeRecords(history, ['A'], Date.parse(iso)).recs.play.live;
  assert.equal(live('2026-12-14T13:59:00Z'), true);
  assert.equal(live('2026-12-14T14:00:00Z'), false); // 6:00am: now night 12-14, yesterday is 12-13
  assert.equal(nightBefore('2026-03-15'), '2026-03-14');
  assert.equal(nightBefore('2026-11-02'), '2026-11-01');
});

test('recent nights are consecutive, ending now, across clock changes', () => {
  for (let t = Date.parse('2026-10-20T00:00:00Z'); t < Date.parse('2027-04-10T00:00:00Z'); t += 37 * 60e3) {
    const keys = recentNights(30, t);
    assert.equal(keys.at(-1), dayKey(t));
    assert.equal(new Set(keys).size, 30);
    keys.forEach((k, i) => i && assert.equal(nightBefore(k), keys[i - 1]));
  }
});

test('dayLabel names the same date whatever the timezone', () => {
  const out = ['UTC', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'].map((TZ) =>
    execFileSync(process.execPath, ['--input-type=module', '-e',
      `import { dayLabel } from ${JSON.stringify(new URL('../site/core/daily.mjs', import.meta.url).href)};
       console.log(dayLabel('2026-12-13') + '|' + dayLabel('2027-03-14'))`], { env: { ...process.env, TZ }, encoding: 'utf8' }).trim());
  assert.equal(new Set(out).size, 1);
  assert.match(out[0], /13.*\|.*14|Dec.*13/);
  assert.equal(dayLabel('2026-12-13'), new Date('2026-12-13T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }));
});

test('most kills in one match uses only exact events', () => {
  const history = {
    A: [
      snap('2026-12-09T05:00:00Z', totals(0, 0, 0)),
      snap('2026-12-10T05:00:00Z', totals(0, 0, 0)),
      snap('2026-12-10T06:00:00Z', totals(4, 0, 30)), // 4 matches, 30 kills: not one match
      snap('2026-12-10T07:00:00Z', totals(5, 0, 37)), // one match, 7 kills
    ],
  };
  const { recs } = computeRecords(history, ['A'], Date.parse('2026-12-11T00:00:00Z'));
  assert.equal(recs.match.v, 7);
  assert.equal(recs.kills.v, 37);
  const none = computeRecords({ A: [snap('2026-12-10T05:00:00Z', totals(0, 0, 0)), snap('2026-12-10T06:00:00Z', totals(4, 0, 30))] }, ['A']);
  assert.equal(none.recs.match, undefined);
});

test('best shared night counts a shared win once and needs inferred lineups', () => {
  const together = (t0, t, mA, mB) => ({
    A: [snap(t0, totals(0, 0, 0)), snap(t, mA)],
    B: [snap(t0, totals(0, 0, 0)), snap(new Date(Date.parse(t) + 2000).toISOString(), mB)],
  });
  const h = together('2026-12-10T03:00:00Z', '2026-12-10T05:00:00Z', totals(3, 2, 6), totals(3, 2, 4));
  const { recs } = computeRecords(h, ['A', 'B'], Date.parse('2026-12-11T00:00:00Z'));
  assert.equal(recs.shared.v, 2); // two shared wins, not four
  assert.deepEqual(recs.shared.names, ['A', 'B']);
  // Different win counts mean we can't tell who was together, so no shared night.
  const apart = together('2026-12-10T03:00:00Z', '2026-12-10T05:00:00Z', totals(3, 2, 6), totals(3, 1, 4));
  assert.equal(computeRecords(apart, ['A', 'B'], ARCHIVE_NOW).recs.shared, undefined);
});

test('archived season records', () => {
  const { recs, rolls } = computeRecords(archive, names, ARCHIVE_NOW);
  const row = (k) => [recs[k].v, recs[k].names.join('+'), recs[k].when];
  assert.deepEqual(row('kills').slice(0, 2), [71, 'Chopstix_02']);
  assert.deepEqual(row('wins').slice(0, 2), [6, 'Kaiser2007']);
  assert.deepEqual(row('play').slice(0, 2), [18, 'Chopstix_02']);
  assert.deepEqual(row('win').slice(0, 2), [12, 'Kaiser2007']);
  assert.deepEqual(row('match').slice(0, 2), [13, 'Quietkoala5']);
  assert.deepEqual(row('shared').slice(0, 2), [4, 'Chopstix_02+CoolStoryDawg+Kaiser2007+Quietkoala5']);
  assert.deepEqual(rolls.map((r) => r.len), [7, 7]);
});

test('records are identical in every browser timezone', () => {
  const dir = new URL('../', import.meta.url).href;
  const code = `
    import { readFileSync } from 'node:fs';
    import { computeRecords } from ${JSON.stringify(dir + 'site/features/records.mjs')};
    import { recentNights } from ${JSON.stringify(dir + 'site/core/daily.mjs')};
    const h = JSON.parse(readFileSync(new URL(${JSON.stringify(dir + 'data/archive/2026-11-01_2026-12-05/history.json')}), 'utf8'));
    const now = ${ARCHIVE_NOW};
    console.log(JSON.stringify([computeRecords(h, Object.keys(h), now), recentNights(30, now)]));`;
  const run = (TZ) => execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ }, encoding: 'utf8' });
  const base = run('UTC');
  for (const TZ of ['Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati']) assert.equal(run(TZ), base, TZ);
  assert.deepEqual(JSON.parse(base)[0], computeRecords(archive, names, ARCHIVE_NOW).recs ? JSON.parse(JSON.stringify(computeRecords(archive, names, ARCHIVE_NOW))) : null);
});
