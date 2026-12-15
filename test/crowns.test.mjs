import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekCrowns, seasonCrowns, weekStartMs, windowGains, noCrownText } from '../site/features/crowns.mjs';
import { comparablePlayers, parsePair, choosePair, sharedNights, figures } from '../site/features/head-to-head.mjs';
import { matchEvents } from '../lib/matches.mjs';

// Made-up history. Week of Mon 7 Dec 2026 starts 14:00 UTC; the week after, 14 Dec.
const snap = (t, matches, wins, kills, deaths = matches - wins) => ({ t, matches, wins, kills, deaths });
const T = (s) => Date.parse(s);

// Everyone starts the week of 7 Dec with 100 matches and 2 kills per match.
const history = (extra = {}) => ({
  Ann: [snap('2026-12-07T13:00:00Z', 100, 20, 200), snap('2026-12-10T04:00:00Z', 110, 25, 260), snap('2026-12-15T04:00:00Z', 120, 26, 270)],
  Bob: [snap('2026-12-07T13:00:00Z', 100, 20, 200), snap('2026-12-10T04:00:00Z', 110, 22, 230)],
  Cy: [snap('2026-12-07T13:00:00Z', 100, 20, 200), snap('2026-12-10T04:00:00Z', 103, 21, 210)], // too few matches
  ...extra,
});

test('weeks start Monday 6am Pacific, in winter and summer time', () => {
  assert.equal(new Date(weekStartMs('2026-12-07')).toISOString(), '2026-12-07T14:00:00.000Z');
  assert.equal(new Date(weekStartMs('2027-03-15')).toISOString(), '2027-03-15T13:00:00.000Z');
});

test('windowGains starts from the snapshot before the window', () => {
  const g = windowGains(history().Ann, weekStartMs('2026-12-07'), weekStartMs('2026-12-14'));
  assert.deepEqual([g.matches, g.wins, g.kills, g.baseKpm], [10, 5, 60, 2]);
  assert.equal(windowGains([], 0), null);
});

test('crowns go to the best of those with 5+ matches', () => {
  const w = weekCrowns(history(), '2026-12-07', T('2026-12-20T00:00:00Z'));
  assert.equal(w.finished, true);
  assert.equal(w.crowns.kpm.status, 'won');
  assert.deepEqual(w.crowns.kpm.winners, ['Ann']); // 6.0 vs 3.0; Cy has 3 matches
  assert.equal(w.crowns.kpm.value, 6);
  assert.equal(w.crowns.kpm.gap, 3);
  assert.equal(w.crowns.kpm.runnerUp, 'Bob');
  assert.deepEqual(w.crowns.winRate.winners, ['Ann']);
  assert.deepEqual(w.crowns.improve.winners, ['Ann']);
  assert.equal(w.crowns.improve.value, 4); // 6 now vs 2 lifetime
});

test('a finished week never changes as more history arrives', () => {
  const before = weekCrowns(history(), '2026-12-07', T('2026-12-20T00:00:00Z'));
  const later = history();
  later.Bob.push(snap('2026-12-16T04:00:00Z', 200, 90, 900), snap('2026-12-30T04:00:00Z', 400, 190, 2000));
  later.Bob.unshift(snap('2026-11-01T00:00:00Z', 5, 0, 0));
  later.Dee = [snap('2026-12-16T04:00:00Z', 50, 10, 100), snap('2026-12-18T04:00:00Z', 90, 40, 400)];
  assert.deepEqual(weekCrowns(later, '2026-12-07', T('2027-01-20T00:00:00Z')).crowns, before.crowns);
});

test('improvement is against lifetime as of the week start, not today', () => {
  const h = {
    A: [snap('2026-12-06T00:00:00Z', 100, 10, 400), snap('2026-12-08T00:00:00Z', 110, 12, 450), snap('2026-12-20T00:00:00Z', 300, 50, 300)],
    B: [snap('2026-12-06T00:00:00Z', 100, 10, 100), snap('2026-12-08T00:00:00Z', 110, 12, 130)],
  };
  const w = weekCrowns(h, '2026-12-07', T('2026-12-25T00:00:00Z'));
  assert.equal(w.crowns.improve.status, 'won');
  assert.deepEqual(w.crowns.improve.winners, ['B']); // A: 5.0 vs 4.0 (+1); B: 3.0 vs 1.0 (+2)
});

test('ties share the crown', () => {
  const h = {
    A: [snap('2026-12-07T13:00:00Z', 10, 1, 10), snap('2026-12-09T00:00:00Z', 20, 3, 30)],
    B: [snap('2026-12-07T13:00:00Z', 10, 1, 10), snap('2026-12-09T00:00:00Z', 20, 3, 30)],
    C: [snap('2026-12-07T13:00:00Z', 10, 1, 10), snap('2026-12-09T00:00:00Z', 20, 2, 20)],
  };
  const w = weekCrowns(h, '2026-12-07', T('2026-12-20T00:00:00Z'));
  assert.deepEqual(w.crowns.kpm.winners, ['A', 'B']);
  assert.equal(w.crowns.kpm.runnerUp, 'C');
});

test('a crown nobody improved for is not given to the least-bad player', () => {
  const h = {
    A: [snap('2026-12-07T13:00:00Z', 100, 20, 400), snap('2026-12-09T00:00:00Z', 110, 21, 420)], // 2 vs 4
    B: [snap('2026-12-07T13:00:00Z', 100, 20, 300), snap('2026-12-09T00:00:00Z', 110, 21, 330)], // 3 vs 3: level, not above
  };
  const w = weekCrowns(h, '2026-12-07', T('2026-12-20T00:00:00Z'));
  assert.equal(w.crowns.improve.status, 'none');
  assert.deepEqual(w.crowns.improve.winners, []);
  assert.equal(w.crowns.kpm.status, 'won');
});

test('fewer than two eligible players: open this week, not enough once finished', () => {
  const h = { A: history().Ann };
  assert.equal(weekCrowns(h, '2026-12-07', T('2026-12-09T00:00:00Z')).crowns.kpm.status, 'open');
  assert.equal(weekCrowns(h, '2026-12-07', T('2026-12-20T00:00:00Z')).crowns.kpm.status, 'short');
  assert.equal(weekCrowns({}, '2026-12-07', T('2026-12-09T00:00:00Z')).crowns.winRate.status, 'open');
  assert.equal(weekCrowns(h, '2026-12-07', T('2026-12-09T00:00:00Z')).crowns.kpm.eligible, 1);
});

test('the current week shows leaders but is not final', () => {
  const w = weekCrowns(history(), '2026-12-07', T('2026-12-09T00:00:00Z') + 0);
  assert.equal(w.finished, false);
  assert.equal(w.crowns.kpm.status, 'leading');
});

test('season tally counts finished weeks only', () => {
  const now = T('2026-12-14T20:00:00Z'); // Monday 14 Dec, past 6am
  const { weeks, tally } = seasonCrowns(history(), '2026-12-05', now);
  assert.deepEqual(weeks.map((w) => w.week), ['2026-11-30', '2026-12-07']);
  assert.equal(tally.Ann, 3);
  assert.equal(seasonCrowns(history(), '2026-12-05', T('2026-12-10T00:00:00Z')).weeks.length, 1);
  assert.deepEqual(seasonCrowns({}, '2026-12-05', now).tally, {});
});

test('names match without regard to case; unknown and repeated names are ignored', () => {
  const names = ['SirChawlz', 'Kaiser2007', 'Ann'];
  assert.deepEqual(parsePair('sirchawlz,KAISER2007', names), ['SirChawlz', 'Kaiser2007']);
  assert.deepEqual(parsePair('nobody,Ann', names), ['Ann']);
  assert.deepEqual(parsePair('Ann,ann', names), ['Ann']);
  assert.deepEqual(parsePair(null, names), []);
  assert.deepEqual(parsePair('Ann,Kaiser2007,SirChawlz', names), ['Ann', 'Kaiser2007']);
});

test('choosePair fills gaps with the most active players', () => {
  const ps = [{ name: 'A', matches: 5 }, { name: 'B', matches: 50 }, { name: 'C', matches: 20 }];
  assert.deepEqual(choosePair([], ps), ['B', 'C']);
  assert.deepEqual(choosePair(['B'], ps), ['B', 'C']);
  assert.deepEqual(choosePair(['C'], ps), ['C', 'B']);
  assert.equal(choosePair([], [ps[0]]), null);
});

test('shared nights count nights both played and who had more kills', () => {
  const h = {
    A: [snap('2026-12-07T10:00:00Z', 0, 0, 0), snap('2026-12-08T04:00:00Z', 2, 1, 10), snap('2026-12-09T04:00:00Z', 4, 1, 12), snap('2026-12-10T04:00:00Z', 5, 1, 20)],
    B: [snap('2026-12-07T10:00:00Z', 0, 0, 0), snap('2026-12-08T04:00:00Z', 2, 1, 4), snap('2026-12-09T04:00:00Z', 4, 2, 12)],
    C: [snap('2026-12-07T10:00:00Z', 0, 0, 0), snap('2026-12-12T04:00:00Z', 2, 0, 2)],
  };
  const ev = matchEvents(h);
  assert.deepEqual(sharedNights(ev, 'A', 'B'), { count: 2, aKills: 12, bKills: 12, aLed: 1, bLed: 1, tied: 0 });
  assert.equal(sharedNights(ev, 'A', 'C').count, 0); // never overlapped
  assert.equal(sharedNights([], 'A', 'B').count, 0);
});

test('figures handle no matches and no deaths', () => {
  assert.equal(figures({ matches: 0, wins: 0, kills: 0, deaths: 0 }), null);
  assert.equal(figures(null), null);
  assert.equal(figures({ matches: 4, wins: 1, kills: 8, deaths: 0 }).kd, 8);
});

test('each crown has its own kind wording when nobody earns it, finished or running', () => {
  const zeroHist = {
    A: [snap('2026-12-07T13:00:00Z', 10, 0, 0), snap('2026-12-09T00:00:00Z', 20, 0, 0)],
    B: [snap('2026-12-07T13:00:00Z', 10, 0, 0), snap('2026-12-09T00:00:00Z', 20, 0, 0)],
  };
  for (const [now, finished] of [['2026-12-20T00:00:00Z', true], ['2026-12-09T12:00:00Z', false]]) {
    const w = weekCrowns(zeroHist, '2026-12-07', T(now));
    for (const k of ['kpm', 'winRate']) {
      assert.equal(w.crowns[k].status, 'none');
      assert.equal(w.crowns[k].finished, finished);
    }
    const t = (k) => noCrownText(k, w.crowns[k].finished);
    assert.equal(t('kpm').title, finished ? 'No crown this week' : 'Up for grabs');
    assert.match(t('kpm').note, /kills/);
    assert.match(t('winRate').note, /wins/);
    assert.match(t('improve').note, /lifetime average/);
    assert.equal(t('winRate').title, t('kpm').title);
  }
  assert.doesNotMatch(noCrownText('winRate', true).note, /lifetime/);
  assert.doesNotMatch(noCrownText('kpm', false).title, /No crown/);
});

test('players with an error but last known stats stay comparable', () => {
  const ps = [
    { name: 'A', lifetime: { overall: { matches: 1 } } },
    { name: 'B', error: 'API down', lifetime: { overall: { matches: 2 } } },
    { name: 'C', error: 'never fetched' },
    { name: 'D', lifetime: {} },
  ];
  assert.deepEqual(comparablePlayers(ps).map((p) => p.name), ['A', 'B']);
  assert.deepEqual(comparablePlayers(undefined), []);
});
