import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHash, pickView } from '../site/core/route.mjs';

test('reads tabs, players and parameters from links', () => {
  assert.equal(parseHash('').tab, '');
  assert.equal(parseHash('#trends').tab, 'trends');
  assert.equal(parseHash('#player/Chopstix_02').player, 'Chopstix_02');
  assert.equal(parseHash('#player/A%20B%2FC').player, 'A B/C');
  assert.equal(parseHash('#player/100%').player, '100%'); // badly encoded
  const squad = parseHash('#squad?h2h=A,B');
  assert.deepEqual([squad.tab, squad.player, squad.params.get('h2h')], ['squad', null, 'A,B']);
});

test('picks a view that exists', () => {
  const view = (hash, tabs, profile = false) => pickView(parseHash(hash), tabs, profile);
  const now = ['board', 'trends'], later = ['home', 'board', 'squad', 'trends'];
  assert.equal(view('', now), 'board');
  assert.equal(view('#trends', now), 'trends');
  assert.equal(view('#squad', now), 'board');
  assert.equal(view('', later), 'home');
  assert.equal(view('#nonsense', later), 'home');
  assert.equal(view('#board', later), 'board');
  assert.equal(view('#player/A', later), 'board');
  assert.equal(view('#player/A', later, true), 'player');
  assert.equal(view('#player', later, true), 'board');
});
