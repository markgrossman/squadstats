import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const json = async (...path) => JSON.parse(await readFile(join(...path), 'utf8'));

test('every season in the archive index exists', async () => {
  for (const id of await json(ROOT, 'data/archive/index.json')) await access(join(ROOT, 'data/archive', id, 'stats.json'));
});

test('starting a new season adds the finished one to the index', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'new-season-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const f of ['data', 'scripts', 'goals.json', 'season.json']) await cp(join(ROOT, f), join(dir, f), { recursive: true });
  const before = await json(dir, 'data/archive/index.json');
  const season = await json(dir, 'season.json');
  execFileSync(process.execPath, ['scripts/new-season.mjs', '2099-01-01', '2099-03-01'], { cwd: dir });
  const id = `${season.start}_${season.end}`;
  assert.deepEqual(await json(dir, 'data/archive/index.json'), [...before, id]);
  await access(join(dir, 'data/archive', id, 'history.json'));
});
