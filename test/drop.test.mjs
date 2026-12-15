import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPosition, namedPlaces, pickPlace, parseVetoes, loadVetoes, saveVetoes, parseMap, STORAGE_KEY } from '../site/features/drop.mjs';

const places = ['a', 'b', 'c', 'd', 'e'].map((x) => ({ id: 'Athena.Location.POI.Generic.' + x, name: x.toUpperCase(), location: null }));
const ids = (...xs) => xs.map((x) => 'Athena.Location.POI.Generic.' + x);

test('mapPosition matches places read off the labelled image', () => {
  // [world x, world y, expected image fraction x, y] from label centres on the 2048px image
  const checks = [
    [1017, -113174, 930 / 1932, 255 / 1932], // Signal Summit
    [-97160, 10339, 317 / 1932, 1024 / 1932], // Flaming Fields
    [76610, -13642, 1400 / 1932, 874 / 1932], // Wallside Watch
    [-42382, 85169, 658 / 1932, 1490 / 1932], // Bluebell Bluffs
    [-35494, -38447, 702 / 1932, 719 / 1932], // Peely's Point
  ];
  for (const [x, y, fx, fy] of checks) {
    const p = mapPosition({ x, y, z: 0 });
    assert.ok(Math.abs(p.left / 100 - fx) < 0.005, `x ${x}`);
    assert.ok(Math.abs(p.top / 100 - fy) < 0.005, `y ${y}`);
  }
});

test('mapPosition hides markers outside the image or with bad input', () => {
  assert.equal(mapPosition({ x: 500000, y: 0 }), null);
  assert.equal(mapPosition({ x: 0, y: -500000 }), null);
  assert.equal(mapPosition(null), null);
  assert.equal(mapPosition({ x: 'a', y: 1 }), null);
  assert.equal(mapPosition({ y: 1 }), null);
  assert.equal(mapPosition({ x: null, y: 1 }), null);
});

test('namedPlaces keeps only named POIs', () => {
  const out = namedPlaces([
    { id: 'Athena.Location.POI.Generic.02', name: ' Bluebell Bluffs ', location: { x: 1, y: 2 } },
    { id: 'Athena.Location.UnNamedPOI.Landmark.24', name: 'Infinity Vault' },
    { id: 'Athena.Location.POI.Generic.02', name: 'Dup' },
    { id: 'Athena.Location.POI.Generic.03', name: '  ' },
    { id: 'Athena.Location.POI.Generic.04' },
    null, 5,
  ]);
  assert.deepEqual(out.map((p) => p.name), ['Bluebell Bluffs']);
  assert.deepEqual(namedPlaces(undefined), []);
});

test('pickPlace avoids vetoed places and the last 3 picks', () => {
  for (let i = 0; i < 50; i++) {
    const p = pickPlace(places, new Set(ids('a')), ids('b', 'c', 'd'), Math.random);
    assert.equal(p.id, ids('e')[0]);
  }
});

test('pickPlace uses the random source', () => {
  assert.equal(pickPlace(places, new Set(), [], () => 0).name, 'A');
  assert.equal(pickPlace(places, new Set(), [], () => 0.999999).name, 'E');
});

test('pickPlace relaxes the repeat rule when nearly everything is vetoed', () => {
  const p = pickPlace(places, new Set(ids('a', 'b', 'c', 'd')), ids('x', 'y', 'e'), () => 0);
  assert.equal(p.name, 'E');
  // two left, recent covers both: still picks the older one first
  const q = pickPlace(places, new Set(ids('a', 'b', 'c')), ids('d', 'e'), () => 0);
  assert.equal(q.name, 'D');
});

test('pickPlace returns null when everything is vetoed or there are no places', () => {
  assert.equal(pickPlace(places, new Set(ids('a', 'b', 'c', 'd', 'e')), [], Math.random), null);
  assert.equal(pickPlace([], new Set(), [], Math.random), null);
});

test('saved vetoes survive junk and missing storage', () => {
  assert.deepEqual(parseVetoes('["a","a",3,null]'), ['a']);
  assert.deepEqual(parseVetoes('{"a":1}'), []);
  assert.deepEqual(parseVetoes('not json'), []);
  assert.deepEqual(parseVetoes(null), []);
  assert.equal(loadVetoes(undefined).size, 0);
  assert.equal(loadVetoes({ getItem() { throw new Error('denied'); } }).size, 0);
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(saveVetoes(store, new Set(['x', 'y'])), true);
  assert.deepEqual([...loadVetoes(store)], ['x', 'y']);
  assert.equal(mem.has(STORAGE_KEY), true);
  assert.equal(saveVetoes({ setItem() { throw new Error('full'); } }, new Set(['x'])), false);
});

test('parseMap checks the response shape', () => {
  const ok = parseMap({ data: { images: { blank: 'https://x/b.png', pois: 'https://x/p.png' }, pois: [{ id: 'Athena.Location.POI.Generic.01', name: 'A', location: { x: 0, y: 0 } }] } });
  assert.equal(ok.image, 'https://x/p.png');
  assert.equal(ok.labelled, true);
  const blank = parseMap({ data: { images: { pois: 'javascript:alert(1)', blank: 'https://x/b.png' }, pois: [{ id: 'Athena.Location.POI.Generic.01', name: 'A' }] } });
  assert.equal(blank.image, 'https://x/b.png');
  assert.throws(() => parseMap({}));
  assert.throws(() => parseMap({ data: { images: { pois: 'https://x/p.png' }, pois: [] } }));
});
