import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describeNight, highlights, killRank, lifetimeKpmBefore, neighbours, noteText, nightTitle, recap, seasonModel, winBreakdown } from '../site/features/last-night.mjs';

const archive = JSON.parse(await readFile(new URL('../data/archive/2026-11-01_2026-12-05/history.json', import.meta.url), 'utf8'));

const MODES = ['solo', 'duo', 'squad'];
const zero = () => ({ matches: 0, wins: 0, kills: 0, deaths: 0 });
const snap = (t, total, mode, gain) => ({
  t, matches: total.matches, wins: total.wins, kills: total.kills, deaths: total.deaths, minutesPlayed: 0,
  modes: Object.fromEntries(MODES.map((m) => [m, m === mode ? gain : zero()])),
});
// Each player starts with a lifetime of `life` (kills/matches) and then plays one fetch run in `mode`.
function history(players, mode = 'squad', night = '2026-12-10T04:00:00Z') {
  return Object.fromEntries(Object.entries(players).map(([name, { life = [100, 400], ...g }], i) => {
    const gain = { ...zero(), ...g };
    const base = { matches: life[1], wins: 0, kills: life[0], deaths: 0 };
    const before = snap('2026-12-08T04:00:00Z', base, null, zero());
    const after = snap(new Date(Date.parse(night) + i * 1500).toISOString(), {
      matches: base.matches + gain.matches, wins: gain.wins, kills: base.kills + gain.kills, deaths: gain.deaths,
    }, mode, gain);
    return [name, [before, after]];
  }));
}

test('titles depend on age and whether the squad is done', () => {
  const now = Date.parse('2026-12-14T03:00:00Z'); // 7pm on the 13th
  assert.equal(nightTitle('2026-12-13', now, false), 'Tonight so far');
  assert.equal(nightTitle('2026-12-13', now, true), 'Tonight');
  assert.equal(nightTitle('2026-12-12', now), 'Last night');
  assert.equal(nightTitle('2026-12-10', now), 'Thu, Dec 10');
  assert.equal(nightTitle('2026-12-13', Date.parse('2026-12-14T15:00:00Z')), 'Last night'); // 7am next morning
});

test('a trio win is one shared win, not three', () => {
  const h = history({ A: { matches: 2, wins: 1, kills: 5 }, B: { matches: 2, wins: 1, kills: 4 }, C: { matches: 2, wins: 1, kills: 3 } });
  const m = seasonModel(h);
  const w = winBreakdown('2026-12-09', m.events, m.lineups);
  assert.deepEqual(w, { shared: 1, solo: 0, other: 0, playerWins: 3 });
  assert.equal(describeNight('2026-12-09', m, h).recap, '1 shared win, 12 kills, 6 matches');
});

test('solo wins and wins with no lineup are still counted', () => {
  const h = history({ A: { matches: 3, wins: 1, kills: 5 } }, 'solo');
  const m = seasonModel(h);
  assert.deepEqual(winBreakdown('2026-12-09', m.events, m.lineups), { shared: 0, solo: 1, other: 0, playerWins: 1 });
  // Four-way squad run with different win counts can't be placed in a lineup.
  const odd = history({ A: { matches: 2, wins: 1, kills: 1 }, B: { matches: 2, wins: 0, kills: 1 } });
  const mo = seasonModel(odd);
  assert.deepEqual(winBreakdown('2026-12-09', mo.events, mo.lineups), { shared: 0, solo: 0, other: 1, playerWins: 1 });
});

test('a one-player night reads naturally', () => {
  const h = history({ A: { matches: 4, wins: 1, kills: 12 } }, 'solo');
  const d = describeNight('2026-12-09', seasonModel(h), h);
  assert.equal(d.players.length, 1);
  assert.equal(d.recap, '1 win, 12 kills, 4 matches');
  assert.ok(d.players[0].highlight.text);
});

test('improvement compares with the lifetime average before that night', () => {
  const h = history({ A: { matches: 4, kills: 12, life: [400, 400] }, B: { matches: 4, kills: 4, life: [400, 400] } });
  // Later play must not change how the earlier night is judged.
  h.A.push(snap('2026-12-20T04:00:00Z', { matches: 4004, wins: 0, kills: 9000, deaths: 0 }, 'squad', zero()));
  assert.equal(lifetimeKpmBefore(h.A, '2026-12-09'), 1);
  const m = seasonModel(h);
  const hl = highlights('2026-12-09', m.nights[0], m.events, h);
  assert.equal(hl.A.kind, 'kills'); // most kills takes priority
  assert.equal(hl.B.kind, 'played'); // 1.00 per match is level with a 1.00 lifetime: nothing to claim
  const solo = history({ A: { matches: 4, kills: 12, life: [400, 400] } }, 'solo');
  const ms = seasonModel(solo);
  assert.match(highlights('2026-12-09', ms.nights[0], ms.events, solo).A.text, /3\.00 kills per match, up from 1\.00 lifetime/);
  assert.equal(lifetimeKpmBefore(solo.A, '2026-12-07'), null);
});

test('biggest match only uses single-match events', () => {
  const one = history({ A: { matches: 1, kills: 9 } }, 'solo');
  const m1 = seasonModel(one);
  assert.equal(highlights('2026-12-09', m1.nights[0], m1.events, one).A.text, 'Biggest match · 9 kills');
  const many = history({ A: { matches: 2, kills: 9 } }, 'solo');
  const m2 = seasonModel(many);
  assert.equal(highlights('2026-12-09', m2.nights[0], m2.events, many).A.kind, 'played');
});

test('kill rank, ties and nights outside the season', () => {
  const ns = [{ night: 'a', kills: 10 }, { night: 'b', kills: 30 }, { night: 'c', kills: 20 }, { night: 'd', kills: 5 }];
  assert.equal(killRank('b', ns), 'Best kill night this season');
  assert.equal(killRank('c', ns), '2nd-best kill night this season');
  assert.equal(killRank('d', ns), null); // never single out a weak night
  assert.equal(killRank('a', [ns[0]]), null);
  assert.equal(killRank('x', ns), null);
  assert.equal(killRank('a', [ns[0], { night: 'z', kills: 10 }]), 'Ties the best kill night this season');
});

test('no matches this season, or a brand-new season, gives no nights', () => {
  assert.equal(seasonModel({}).nights.length, 0);
  assert.equal(seasonModel(null).nights.length, 0);
  const one = { A: [{ t: '2026-12-10T04:00:00Z', matches: 5, wins: 1, kills: 9, deaths: 3, modes: {} }] };
  assert.equal(seasonModel(one, '2026-12-05').nights.length, 0);
  const h = history({ A: { matches: 1, kills: 1 } });
  assert.equal(seasonModel(h, '2026-12-11').nights.length, 0);
  assert.equal(seasonModel(h, '2026-12-09').nights.length, 1);
});

test('neighbours stop at both ends', () => {
  const l = [{ night: 'a' }, { night: 'b' }, { night: 'c' }];
  assert.deepEqual(neighbours(l, 'a'), { earlier: null, later: 'b' });
  assert.deepEqual(neighbours(l, 'c'), { earlier: 'b', later: null });
  assert.deepEqual(neighbours(l, 'zz'), { earlier: null, later: null });
});

test('a past night from the archive stays put', () => {
  const m = seasonModel(archive, '2026-11-01');
  assert.ok(m.nights.length > 3);
  const night = m.nights.find((n) => n.players.length >= 2).night;
  const d = describeNight(night, m, archive);
  assert.equal(d.kills, m.nights.find((n) => n.night === night).kills);
  assert.ok(d.wins.shared <= d.wins.playerWins);
  assert.ok(d.players.every((p) => p.highlight.text));
  assert.equal(recap(d), d.recap);
});

test('the note under the tiles only says what is worth saying', () => {
  assert.equal(noteText(1, { shared: 0, solo: 0, other: 0, playerWins: 0 }), '');
  assert.equal(noteText(1, { shared: 0, solo: 1, other: 0, playerWins: 1 }), '');
  const plain = noteText(3, { shared: 2, solo: 0, other: 0, playerWins: 6 });
  assert.match(plain, /played together \(inferred\), counted once\. Matches add up each player’s own games\.$/);
  const both = noteText(3, { shared: 2, solo: 1, other: 2, playerWins: 9 });
  assert.match(both, /Also 1 solo win and 2 wins with no lineup we could work out\.$/);
  assert.equal((both.match(/inferred/g) ?? []).length, 1);
});
