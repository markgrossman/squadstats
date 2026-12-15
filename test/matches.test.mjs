import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { nightOf, weekOf, matchEvents, groups, nights, finishedNight } from '../lib/matches.mjs';

const archive = JSON.parse(await readFile(new URL('../data/archive/2026-11-01_2026-12-05/history.json', import.meta.url), 'utf8'));
const events = matchEvents(archive);

const MODES = ['solo', 'duo', 'squad'];
const zero = () => ({ matches: 0, wins: 0, kills: 0, deaths: 0 });
// Two snapshots per player around one fetch run, with the given gains in one mode.
function run(mode, gains, t = '2026-12-10T04:00:00Z') {
  return Object.fromEntries(Object.entries(gains).map(([name, g], i) => {
    const gain = { ...zero(), ...g };
    const before = { t: '2026-12-10T03:00:00Z', ...zero(), minutesPlayed: 0, modes: Object.fromEntries(MODES.map((m) => [m, zero()])) };
    const after = { t: new Date(Date.parse(t) + i * 1500).toISOString(), ...gain, minutesPlayed: 10,
      modes: Object.fromEntries(MODES.map((m) => [m, m === mode ? gain : zero()])) };
    return [name, [before, after]];
  }));
}

test('a night runs 6am to 6am Pacific', () => {
  assert.equal(nightOf('2026-12-14T06:30:00Z'), '2026-12-13'); // 10:30pm
  assert.equal(nightOf('2026-12-14T13:59:00Z'), '2026-12-13'); // 5:59am
  assert.equal(nightOf('2026-12-14T14:00:00Z'), '2026-12-14'); // 6:00am
  assert.equal(nightOf('2027-01-01T09:00:00Z'), '2026-12-31'); // 1am New Year's Day
});

test('nights roll over at 6am on the days the clocks change', () => {
  // Clocks go back on 1 Nov 2026 and forward on 14 Mar 2027.
  assert.equal(nightOf('2026-11-01T13:59:00Z'), '2026-10-31');
  assert.equal(nightOf('2026-11-01T14:00:00Z'), '2026-11-01');
  assert.equal(nightOf('2027-03-14T12:59:00Z'), '2027-03-13');
  assert.equal(nightOf('2027-03-14T13:00:00Z'), '2027-03-14');
});

test('weeks start on Monday at 6am', () => {
  assert.equal(weekOf('2026-12-14T13:59:00Z'), '2026-12-07');
  assert.equal(weekOf('2026-12-14T14:00:00Z'), '2026-12-14');
  assert.equal(weekOf('2026-12-20T20:00:00Z'), '2026-12-14');
});

test('archived season: matches, a night and a week', () => {
  assert.equal(events.reduce((n, e) => n + e.matches, 0), 1294);
  const night = nights(events).find((n) => n.night === '2026-12-01');
  assert.deepEqual([night.players.length, night.wins, night.kills, night.matches], [3, 12, 125, 33]);
  const week = events.filter((e) => weekOf(e.t) === '2026-11-02');
  assert.deepEqual(['wins', 'kills', 'matches'].map((k) => week.reduce((n, e) => n + e[k], 0)), [45, 649, 240]);
});

test('archived season: lineups', () => {
  const total = (...players) => groups(events)
    .filter((g) => g.players.join() === players.join())
    .reduce(([m, w], g) => [m + g.matches, w + g.wins], [0, 0]);
  assert.deepEqual(total('Chopstix_02', 'Kaiser2007', 'Quietkoala5'), [64, 17]);
  assert.deepEqual(total('Chopstix_02', 'Quietkoala5'), [44, 7]);
  assert.deepEqual(total('CoolStoryDawg', 'Kaiser2007'), [54, 9]);
});

test('events are in time order, and modes add up to the total', () => {
  for (let i = 1; i < events.length; i++) assert.ok(events[i].t >= events[i - 1].t);
  for (const e of events.filter((x) => x.modes)) {
    for (const k of ['matches', 'wins', 'kills', 'deaths']) {
      assert.equal(Object.values(e.modes).reduce((n, m) => n + m[k], 0), e[k]);
    }
  }
});

test('modes are null when a snapshot predates per-mode tracking', () => {
  const h = run('duo', { A: { matches: 1 } });
  delete h.A[0].modes;
  const [e] = matchEvents(h);
  assert.equal(e.modes, null);
  assert.deepEqual(groups([e]), []);
});

test('several matches in one update stay one event', () => {
  const es = matchEvents(run('solo', { A: { matches: 4, wins: 1, kills: 9 } }));
  assert.equal(es.length, 1);
  assert.deepEqual([es[0].matches, es[0].kills, es[0].exact, es[0].minutes], [4, 9, false, 10]);
});

test('a shared win counts once, with kills per player', () => {
  const [g, ...rest] = groups(matchEvents(run('squad', {
    B: { matches: 1, wins: 1, kills: 5 }, A: { matches: 1, wins: 1, kills: 2, deaths: 1 }, C: { matches: 1, wins: 1 },
  })));
  assert.equal(rest.length, 0);
  assert.deepEqual([g.players, g.wins, g.kills, g.exact], [['A', 'B', 'C'], 1, 7, true]);
  assert.deepEqual(g.byPlayer.A, { kills: 2, deaths: 1 });
});

test('unclear lineups are dropped', () => {
  const lineups = (mode, gains) => groups(matchEvents(run(mode, gains)));
  const one = { matches: 1 };
  assert.deepEqual(lineups('duo', { A: one, B: one, C: one, D: one }), []); // which two duos?
  assert.deepEqual(lineups('squad', { A: one, B: one, C: one, D: one, E: one }), []); // too many for a squad
  assert.deepEqual(lineups('duo', { A: { matches: 1, wins: 1 }, B: one }), []); // only one of them won
  assert.deepEqual(lineups('solo', { A: one, B: one }), []);
  assert.deepEqual(lineups('duo', { A: one, B: { matches: 2 } }), []);
});

test('updates from different fetch runs are not grouped', () => {
  const h = { ...run('duo', { A: { matches: 1 } }), ...run('duo', { B: { matches: 1 } }, '2026-12-10T04:10:00Z') };
  assert.deepEqual(groups(matchEvents(h)), []);
});

test('a night is finished 45 minutes after its last match', () => {
  const h = run('solo', { A: { matches: 1 } });
  assert.equal(finishedNight(h, Date.parse('2026-12-10T04:44:00Z')), null);
  assert.equal(finishedNight(h, new Date('2026-12-10T04:45:00Z')), '2026-12-09');
});

test('empty history and a single snapshot', () => {
  for (const h of [{}, undefined, { A: [] }, { A: run('solo', { A: { matches: 1 } }).A.slice(0, 1) }]) {
    assert.deepEqual(matchEvents(h), []);
    assert.deepEqual(nights(matchEvents(h)), []);
    assert.equal(finishedNight(h), null);
  }
});

test('results do not depend on the machine timezone', () => {
  const code = `import { nightOf, weekOf } from ${JSON.stringify(new URL('../lib/matches.mjs', import.meta.url).href)};
    console.log(nightOf('2026-12-14T13:59:00Z'), weekOf('2026-12-14T13:59:00Z'));`;
  for (const TZ of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ }, encoding: 'utf8' });
    assert.equal(out.trim(), '2026-12-13 2026-12-07', TZ);
  }
});
