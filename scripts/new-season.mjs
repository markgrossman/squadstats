// Starts a new season: archives the finished one, restarts history and season
// totals from zero, and writes season.json. Edit goals.json afterwards.
//   node scripts/new-season.mjs 2026-12-05 2027-03-04
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { ZERO_MODES } from './season-baseline.mjs';

const [start, end] = process.argv.slice(2);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '');
if (!isDate(start) || !isDate(end) || end <= start) {
  console.error('usage: node scripts/new-season.mjs START END   (YYYY-MM-DD)');
  process.exit(1);
}

const read = async (path) => JSON.parse(await readFile(path, 'utf8'));
const write = (path, value, indent = 2) => writeFile(path, JSON.stringify(value, null, indent) + '\n');

const [season, goals, stats, history] = await Promise.all(
  ['season.json', 'goals.json', 'data/stats.json', 'data/history.json'].map(read),
);

const dir = `data/archive/${season.start}_${season.end}`;
if (await access(dir).then(() => true, () => false)) {
  console.error(`${dir} already exists; this season has been archived.`);
  process.exit(1);
}
await mkdir(dir, { recursive: true });
await write(`${dir}/season.json`, season);
await write(`${dir}/goals.json`, goals);
await write(`${dir}/stats.json`, stats);
await write(`${dir}/history.json`, history, 1);
// The page can't list folders, so it finds archived seasons through this file.
const index = await read('data/archive/index.json').catch(() => []);
await writeFile('data/archive/index.json', JSON.stringify([...index, `${season.start}_${season.end}`]) + '\n');

// Remember where each player's season totals stood, so they count from zero even
// if the stats API hasn't rolled over to the new season yet.
const baseline = {};
for (const p of stats.players) {
  if (p.season?.overall?.matches > 0) baseline[p.name] = p.season;
  p.season = ZERO_MODES();
}
await write('data/baseline.json', baseline);

// Weekly numbers, trends and records all come from history: keep only each
// player's latest snapshot, restamped as the new starting point.
const now = new Date().toISOString();
for (const [name, snaps] of Object.entries(history)) {
  history[name] = snaps.slice(-1).map((s) => ({ ...s, t: now }));
}
await write('data/history.json', history, 1);
await write('data/stats.json', { ...stats, updatedAt: now });
await writeFile('season.json', `{ "start": "${start}", "end": "${end}" }\n`);
console.log(`Archived to ${dir}. New season ${start} to ${end}. Now update goals.json.`);
