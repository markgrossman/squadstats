import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { lineupsFrom, splitLineups, bestWith, activePlayers, suggestLineup } from '../site/features/lineups.mjs';

const archive = JSON.parse(await readFile(new URL('../data/archive/2026-11-01_2026-12-05/history.json', import.meta.url), 'utf8'));
const find = (lineups, ...names) => lineups.find((l) => l.key === [...names].sort().join('\n'));

test('archive lineups match the match engine numbers', () => {
  const l = lineupsFrom([archive]);
  const trio = find(l, 'Chopstix_02', 'Kaiser2007', 'Quietkoala5');
  assert.equal(trio.matches, 64);
  assert.equal(trio.wins, 17);
  assert.equal(find(l, 'Chopstix_02', 'Quietkoala5').matches, 44);
  assert.equal(find(l, 'Chopstix_02', 'Quietkoala5').wins, 7);
  assert.equal(find(l, 'CoolStoryDawg', 'Kaiser2007').matches, 54);
  assert.equal(find(l, 'CoolStoryDawg', 'Kaiser2007').wins, 9);
  assert.equal(trio.winPct, (17 / 64) * 100);
  assert.equal(trio.killsPerMatch, trio.kills / 64);
});

test('seasons are counted separately, then added', () => {
  const once = lineupsFrom([archive]);
  const twice = lineupsFrom([archive, archive]);
  assert.equal(find(twice, 'Chopstix_02', 'Quietkoala5').matches, 88);
  assert.equal(once.length, twice.length);
  assert.deepEqual(lineupsFrom([]), []);
  assert.deepEqual(lineupsFrom([{}]), []);
});

const lu = (players, matches, wins, kills = 0) => ({
  key: [...players].sort().join('\n'), players: [...players].sort(), matches, wins, kills,
  winPct: (wins / matches) * 100, killsPerMatch: kills / matches,
});

test('small samples never rank; the rest count down to 10', () => {
  const { ranked, building } = splitLineups([lu(['A', 'B'], 3, 3), lu(['A', 'C'], 10, 4), lu(['B', 'C'], 9, 1)]);
  assert.deepEqual(ranked.map((l) => l.key), ['A\nC']);
  assert.deepEqual(building.map((l) => [l.key, l.toGo]), [['B\nC', 1], ['A\nB', 7]]);
});

test('ranking is by win rate, then games', () => {
  const { ranked } = splitLineups([lu(['A', 'B'], 20, 10), lu(['A', 'C'], 10, 5), lu(['B', 'C'], 12, 9)]);
  assert.deepEqual(ranked.map((l) => l.key), ['B\nC', 'A\nB', 'A\nC']);
});

test('best with adds up every lineup that has both players', () => {
  const l = [lu(['A', 'B'], 6, 3), lu(['A', 'B', 'C'], 6, 6), lu(['A', 'C'], 4, 0), lu(['B', 'C'], 9, 1)];
  const best = bestWith(l);
  // A+B: 12 games, 9 wins. A+C: 10 games, 6 wins. B+C: 15 games, 7 wins.
  assert.deepEqual(best.map((b) => [b.player, b.mate, b.matches, b.wins]),
    [['A', 'B', 12, 9], ['B', 'A', 12, 9], ['C', 'A', 10, 6]]);
  assert.deepEqual(bestWith([lu(['A', 'B'], 9, 9)]), []);
});

test('best with leaves out anyone off the roster', () => {
  const l = [lu(['A', 'B'], 10, 9), lu(['A', 'C'], 10, 5)];
  assert.deepEqual(bestWith(l, 10, ['A', 'C']).map((b) => [b.player, b.mate]), [['A', 'C'], ['C', 'A']]);
});

test('active players are those with a match in the last 14 days', () => {
  const zero = { matches: 0, wins: 0, kills: 0, deaths: 0 };
  const snap = (t, m) => ({ t, ...zero, matches: m });
  const history = {
    A: [snap('2026-12-01T00:00:00Z', 1), snap('2026-12-10T00:00:00Z', 2)],
    B: [snap('2026-11-01T00:00:00Z', 1), snap('2026-11-02T00:00:00Z', 2)],
  };
  assert.deepEqual(activePlayers(history, Date.parse('2026-12-14T00:00:00Z')), ['A']);
  assert.deepEqual(activePlayers({}, Date.now()), []);
});

test('the suggestion is the least-played lineup of active roster players', () => {
  const l = [lu(['A', 'B'], 2, 1), lu(['A', 'C'], 1, 0), lu(['A', 'B', 'D'], 30, 10)];
  assert.deepEqual(suggestLineup(l, ['A', 'B', 'C', 'D'], ['A', 'B', 'D']).players, ['A', 'B']);
  // C is inactive, D is not on the roster: neither is ever suggested.
  assert.deepEqual(suggestLineup(l, ['A', 'B', 'C'], ['A', 'B', 'D']).players, ['A', 'B']);
  assert.equal(suggestLineup(l, ['A'], ['A']), null);
  assert.equal(suggestLineup([], ['A', 'B'], ['A', 'B']), null);
});
