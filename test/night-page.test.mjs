import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, summarize, cardHtml, pageHtml, fingerprint } from '../scripts/jobs/night-page.mjs';

const MODES = ['solo', 'duo', 'squad'];
const zero = () => ({ matches: 0, wins: 0, kills: 0, deaths: 0 });
const snap = (t, total, mode = 'squad') => ({ t, ...total, minutesPlayed: total.matches * 10, modes: Object.fromEntries(MODES.map((m) => [m, m === mode ? total : zero()])) });

// Each player plays `count` single squad matches, 10 minutes apart from 04:00Z
// (8pm Pacific on 2026-12-13). Wins and kills are per match.
function historyOf(names, count = 3, { win = 1, kills = 2, start = '2026-12-14T04:00:00Z' } = {}) {
  return Object.fromEntries(names.map((name, p) => {
    const snaps = [snap('2026-12-14T03:00:00Z', zero())];
    const total = zero();
    for (let i = 0; i < count; i++) {
      total.matches++; total.wins += i < win ? 1 : 0; total.kills += kills; total.deaths += 1;
      snaps.push(snap(new Date(Date.parse(start) + i * 600000 + p * 1000).toISOString(), { ...total }));
    }
    return [name, snaps];
  }));
}
const LATER = Date.parse('2026-12-14T08:00:00Z'); // hours after the last match
const png = (bytes = 5000, w = 1200, h = 630) => {
  const b = Buffer.alloc(bytes);
  b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
};

async function setup(extra = {}) {
  const root = await mkdtemp(join(tmpdir(), 'night-test-'));
  await mkdir(join(root, 'data'));
  const calls = [];
  const opts = { root, now: LATER, log() {}, makeImage: async (html) => { calls.push(html); return png(); }, ...extra };
  return { root, calls, opts, dir: join(root, 'night', '2026-12-13'), cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('builds the page and card for the finished night, image first', async () => {
  const t = await setup({ history: historyOf(['Ann', 'Bo', 'Cy']) });
  try {
    const order = [];
    const r = await run({ ...t.opts, makeImage: async () => { order.push(existsSync(t.dir)); return png(); } });
    assert.deepEqual(r, { night: '2026-12-13', status: 'built' });
    assert.deepEqual(order, [false], 'the folder is created only after the image exists');
    assert.deepEqual((await readdir(t.dir)).sort(), ['card.png', 'index.html']);
    const html = await readFile(join(t.dir, 'index.html'), 'utf8');
    assert.match(html, /<meta property="og:image" content="https:\/\/squadstats\.net\/night\/2026-12-13\/card\.png\?v=[0-9a-f]+">/);
    assert.match(html, /<meta property="og:url" content="https:\/\/squadstats\.net\/night\/2026-12-13\/">/);
    for (const tag of ['og:image:alt', 'og:image:width" content="1200"', 'og:image:height" content="630"', 'twitter:card', 'twitter:image"', 'og:title', 'og:description']) assert.ok(html.includes(tag), tag);
    assert.match(html, /href="\/#home"/);
    assert.ok(!/<script/i.test(html));
    assert.ok(!/\d{1,2}:\d{2}/.test(html), 'no clock times');
  } finally { await t.cleanup(); }
});

test('running twice changes nothing and does not start the image maker again', async () => {
  const t = await setup({ history: historyOf(['Ann', 'Bo']) });
  try {
    await run(t.opts);
    const before = await readFile(join(t.dir, 'index.html'), 'utf8');
    const r = await run(t.opts);
    assert.equal(r.status, 'current');
    assert.equal(t.calls.length, 1);
    assert.equal(await readFile(join(t.dir, 'index.html'), 'utf8'), before);
  } finally { await t.cleanup(); }
});

test('rebuilds when more matches arrive', async () => {
  const t = await setup();
  try {
    await run({ ...t.opts, history: historyOf(['Ann', 'Bo'], 3) });
    const r = await run({ ...t.opts, history: historyOf(['Ann', 'Bo'], 4) });
    assert.equal(r.status, 'built');
    assert.equal(t.calls.length, 2);
  } finally { await t.cleanup(); }
});

test('a missing card is rebuilt even if the page is current', async () => {
  const t = await setup({ history: historyOf(['Ann']) });
  try {
    await run(t.opts);
    await rm(join(t.dir, 'card.png'));
    assert.equal((await run(t.opts)).status, 'built');
    assert.ok(existsSync(join(t.dir, 'card.png')));
  } finally { await t.cleanup(); }
});

test('does nothing while the squad is still playing, or with under 3 matches, or no data', async () => {
  const t = await setup();
  try {
    const h = historyOf(['Ann', 'Bo']);
    assert.equal((await run({ ...t.opts, history: h, now: Date.parse('2026-12-14T05:00:00Z') })).status, 'none');
    assert.equal((await run({ ...t.opts, history: historyOf(['Ann', 'Bo'], 2) })).status, 'none');
    assert.equal((await run({ ...t.opts, history: {} })).status, 'none');
    assert.equal(t.calls.length, 0);
    assert.ok(!existsSync(join(t.root, 'night')));
  } finally { await t.cleanup(); }
});

test('only the newest finished night is built; older nights are left alone', async () => {
  const t = await setup();
  try {
    const old = historyOf(['Ann', 'Bo'], 3, { start: '2026-12-08T04:00:00Z' });
    const now = historyOf(['Ann', 'Bo'], 3);
    const history = Object.fromEntries(Object.keys(now).map((k) => [k, [...old[k], ...now[k].slice(1).map((s) => ({ ...s, matches: s.matches + 3, wins: s.wins + 1, kills: s.kills + 6, deaths: s.deaths + 3, modes: { ...s.modes, squad: { matches: s.matches + 3, wins: s.wins + 1, kills: s.kills + 6, deaths: s.deaths + 3 } } }))]]));
    await run({ ...t.opts, history });
    assert.deepEqual(await readdir(join(t.root, 'night')), ['2026-12-13']);
  } finally { await t.cleanup(); }
});

test('a failed image leaves no page and no temp files', async () => {
  const t = await setup({ history: historyOf(['Ann', 'Bo']) });
  try {
    await assert.rejects(run({ ...t.opts, makeImage: async () => { throw new Error('Chrome not found'); } }), /Chrome not found/);
    assert.ok(!existsSync(t.dir));
    for (const bad of [png(200 * 1024), png(5000, 1200, 600), Buffer.alloc(0)]) {
      await assert.rejects(run({ ...t.opts, makeImage: async () => bad }));
      assert.ok(!existsSync(t.dir));
    }
  } finally { await t.cleanup(); }
});

test('a failing write leaves no temp file behind', async () => {
  const t = await setup({ history: historyOf(['Ann', 'Bo']) });
  try {
    await mkdir(join(t.dir, 'index.html'), { recursive: true }); // the page can't be written over a folder
    await assert.rejects(run(t.opts));
    assert.ok(!(await readdir(t.dir)).some((f) => f.endsWith('.tmp')));
  } finally { await t.cleanup(); }
});

test('shared wins come from lineups and count once, not once per player', () => {
  const s = summarize(historyOf(['Ann', 'Bo', 'Cy'], 3, { win: 1 }), '2026-12-13');
  assert.equal(s.players.reduce((n, p) => n + p.wins, 0), 3);
  assert.equal(s.sharedWins, 1);
  assert.equal(s.kills, 18);
});

test('names are escaped in the page and the card', () => {
  const s = summarize(historyOf(['<img src=x onerror=alert(1)>', 'B"o&']), '2026-12-13');
  const page = pageHtml(s, fingerprint(s));
  const card = cardHtml('<div>{{DATE}}{{TILES}}{{ROWS_CLASS}}{{ROWS}}{{NOTE}}</div>', s);
  for (const out of [page, card]) {
    assert.ok(!out.includes('<img src=x'));
    assert.ok(out.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(out.includes('B&quot;o&amp;'));
  }
});

test('the card copes with 1 to 8 players and long names', () => {
  for (const n of [1, 2, 3, 4, 5, 6, 8]) {
    const names = Array.from({ length: n }, (_, i) => `Player${i}_` + 'x'.repeat(40));
    const s = summarize(historyOf(names), '2026-12-13');
    const html = cardHtml('{{ROWS_CLASS}}|{{ROWS}}|{{TILES}}', s);
    const rows = (html.match(/class="row/g) ?? []).length;
    assert.equal(rows, Math.min(n, 6), `${n} players`);
    if (n > 6) assert.ok(html.includes('+3 more'));
  }
});

test('zero shared wins are left out rather than shown', () => {
  const s = summarize(historyOf(['Ann', 'Bo'], 3, { win: 0 }), '2026-12-13');
  assert.equal(s.sharedWins, 0);
  assert.ok(!cardHtml('{{TILES}}{{NOTE}}', s).includes('together'));
  assert.ok(!/wins? together/.test(pageHtml(s, 'abc').match(/<meta name="description" content="([^"]*)"/)[1]));
});

test('the fingerprint follows the numbers only', () => {
  const a = summarize(historyOf(['Ann', 'Bo'], 3), '2026-12-13');
  assert.equal(fingerprint(a), fingerprint(summarize(historyOf(['Ann', 'Bo'], 3), '2026-12-13')));
  assert.notEqual(fingerprint(a), fingerprint(summarize(historyOf(['Ann', 'Bo'], 4), '2026-12-13')));
});
