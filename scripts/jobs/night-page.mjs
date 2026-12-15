// Step 11 of .github/plans/engagement.md: a shareable page and 1200x630 card for
// the latest finished squad night, at night/YYYY-MM-DD/.
//
// Which nights qualify: only the one finishedNight() returns, the newest night with
// nothing new for 45 minutes, and only if its busiest player played 3+ matches.
// Older nights are never looked at, so nothing is built for nights from before this
// shipped. The page stores a fingerprint of the night's totals; it is rebuilt only
// when the fingerprint changes (more matches arrived), never because of file times
// or image bytes, and a change to the template doesn't rebuild anything.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finishedNight, groups, matchEvents, nights } from '../../lib/matches.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SITE = 'https://squadstats.net';
const MIN_MATCHES = 3;
const MAX_PNG_BYTES = 150 * 1024;
const CHROME_TIMEOUT_MS = 90 * 1000;
const COLORS = ['#f6806a', '#f7c948', '#7470f4', '#5fc9e8', '#f58fc2'];
const LIGHT_TEXT = new Set(['#7470f4']); // colours that need white text
const MAX_ROWS = 6;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FP_TAG = /<meta name="night-fingerprint" content="([0-9a-f]+)">/;

// "Sunday, December 13" for 2026-12-13. Dates only, never clock times.
export function prettyNight(night, opts = { weekday: 'long', month: 'long', day: 'numeric' }) {
  return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(new Date(night + 'T12:00:00Z'));
}

// What we show for a night: per-player totals plus shared wins (from groups(),
// inferred, counted once). nights() alone would count a trio win three times.
export function summarize(history, night) {
  const events = matchEvents(history);
  const n = nights(events).find((x) => x.night === night);
  if (!n) return null;
  const players = [...n.players].sort((a, b) => b.kills - a.kills || (a.name < b.name ? -1 : 1));
  const sharedWins = groups(events.filter((e) => e.night === night)).reduce((sum, g) => sum + g.wins, 0);
  return {
    night,
    players: players.map(({ name, matches, wins, kills, deaths }) => ({ name, matches, wins, kills, deaths })),
    kills: n.kills,
    sharedWins,
    busiest: Math.max(...players.map((p) => p.matches)),
  };
}

export function fingerprint(summary) {
  return createHash('sha256').update(JSON.stringify(summary)).digest('hex').slice(0, 16);
}

const tile = (value, label) => `<div class="tile"><b>${value}</b><small>${esc(label)}</small></div>`;

function tilesFor(s) {
  const out = [tile(s.players.length, s.players.length === 1 ? 'Player' : 'Players'), tile(s.kills, 'Kills')];
  if (s.sharedWins > 0) out.push(tile(s.sharedWins, 'Wins together (inferred)'));
  return out;
}

export function cardHtml(template, s, order = []) {
  // Same colour as on the site: by place in stats.json's player list. Unknown names follow on after.
  const color = (name) => {
    const i = order.indexOf(name.toLowerCase());
    return COLORS[(i >= 0 ? i : order.length + s.players.findIndex((p) => p.name === name)) % COLORS.length];
  };
  const shown = s.players.length > MAX_ROWS ? s.players.slice(0, MAX_ROWS - 1) : s.players;
  const stat = (v, l) => `<div class="stat"><b>${v}</b><small>${l}</small></div>`;
  const rows = shown.map((p) => {
    const c = color(p.name);
    return `<div class="row${LIGHT_TEXT.has(c) ? ' light' : ''}" style="background:${c}"><span class="name">${esc(p.name)}</span>${stat(p.matches, 'Matches')}${stat(p.wins, 'Wins')}${stat(p.kills, 'Kills')}</div>`;
  });
  if (shown.length < s.players.length) rows.push(`<div class="row more">+${s.players.length - shown.length} more</div>`);
  return template
    .replace('{{DATE}}', () => esc(prettyNight(s.night, { weekday: 'long', month: 'short', day: 'numeric' })))
    .replace('{{TILES}}', () => tilesFor(s).join(''))
    .replace('{{ROWS_CLASS}}', rows.length > 3 ? ' two' : '')
    .replace('{{ROWS}}', () => rows.join(''))
    .replace('{{NOTE}}', s.sharedWins > 0 ? 'Played together (inferred)' : '');
}

export function pageHtml(s, fp) {
  const url = `${SITE}/night/${s.night}/`;
  const image = `${url}card.png?v=${fp}`;
  const date = prettyNight(s.night);
  const title = `Squad night, ${date} | Squad Stats`;
  const bits = [`${s.players.length} ${s.players.length === 1 ? 'player' : 'players'}`, `${s.kills} kills`];
  if (s.sharedWins > 0) bits.push(`${s.sharedWins} ${s.sharedWins === 1 ? 'win' : 'wins'} together (inferred)`);
  const desc = `Squad night, ${date}: ${bits.join(', ')}.`;
  const alt = `Squad night card for ${date}: ${s.players.map((p) => `${p.name} with ${p.kills} kills`).join(', ')}.`;
  const rows = s.players.map((p) => `<tr><th scope="row">${esc(p.name)}</th><td>${p.matches}</td><td>${p.wins}</td><td>${p.kills}</td></tr>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="night-fingerprint" content="${fp}">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#b8cfc3">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Squad Stats">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="twitter:image:alt" content="${esc(alt)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&display=swap" rel="stylesheet">
<style>
:root { --bg:#b8cfc3; --ink:#161616; --display:'Barlow Condensed','Arial Narrow',Impact,sans-serif; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:16px/1.45 system-ui,sans-serif; -webkit-text-size-adjust:100%; }
main { max-width:680px; margin:0 auto; padding:24px max(16px, env(safe-area-inset-right)) 48px max(16px, env(safe-area-inset-left)); }
h1 { margin:0 0 16px; font:800 2.6rem/.95 var(--display); text-transform:uppercase; overflow-wrap:anywhere; }
img { display:block; width:100%; height:auto; border-radius:20px; background:#fff; }
.stats { margin:20px 0; padding:8px 16px 12px; background:#fff; border-radius:20px; }
table { width:100%; border-collapse:collapse; }
caption { text-align:left; font:800 1.3rem var(--display); text-transform:uppercase; padding:8px 0; }
th, td { padding:8px 0; border-top:1px solid rgba(0,0,0,.12); text-align:right; font-variant-numeric:tabular-nums; }
thead th { border-top:0; font:700 .85rem var(--display); text-transform:uppercase; letter-spacing:.06em; opacity:.7; }
tbody th { text-align:left; font-weight:700; overflow-wrap:anywhere; padding-right:8px; }
.totals { margin:12px 0 0; font-size:.95rem; }
.note { font-size:.85rem; opacity:.75; margin:8px 0 0; }
.go { display:inline-block; margin-top:8px; padding:12px 22px; background:var(--ink); color:#fff; border-radius:999px; font:700 1.1rem var(--display); text-transform:uppercase; letter-spacing:.04em; text-decoration:none; }
.go:focus-visible { outline:3px solid #fff; outline-offset:3px; }
</style>
</head>
<body>
<main>
<h1>Squad night<br>${esc(date)}</h1>
<img src="card.png?v=${fp}" width="1200" height="630" alt="${esc(alt)}">
<section class="stats">
<table>
<caption>The night</caption>
<thead><tr><th scope="col" style="text-align:left">Player</th><th scope="col">Matches</th><th scope="col">Wins</th><th scope="col">Kills</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p class="totals">${esc(bits.join(' · '))}</p>
<p class="note">Each player's own matches, wins and kills for the night. Wins together are worked out from the stats, so they are an inference, and a shared win counts once.</p>
</section>
<a class="go" href="/#home">See all squad stats</a>
</main>
</body>
</html>
`;
}

// Renders html with the runner's Chrome and returns a 1200x630 PNG. Chrome is
// started here and only here, and always stopped, including on errors and hangs.
export async function chromeImage(html, { timeoutMs = CHROME_TIMEOUT_MS } = {}) {
  const chromePath = [
    process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => p && existsSync(p));
  if (!chromePath) throw new Error('Chrome not found. Set CHROME to its path.');

  const profile = await mkdtemp(join(tmpdir(), 'night-card-'));
  const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise((r) => chrome.once('exit', r));
  const killNow = () => { try { chrome.kill('SIGKILL'); } catch { /* already gone */ } };
  process.once('exit', killNow);
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Chrome took more than ${timeoutMs / 1000}s`)), timeoutMs); });
  let ws;
  try {
    return await Promise.race([deadline, (async () => {
      const browserUrl = await new Promise((resolve, reject) => {
        let log = '';
        chrome.stderr.on('data', (d) => {
          log += d;
          const m = log.match(/DevTools listening on (ws:\S+)/);
          if (m) resolve(m[1]);
        });
        exited.then(() => reject(new Error('Chrome quit early:\n' + log)));
      });
      const pages = await (await fetch(`http://${new URL(browserUrl).host}/json`)).json();
      ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
      await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('DevTools connection failed')); });
      let id = 0;
      const pending = new Map();
      let onLoad = () => {};
      ws.onmessage = ({ data }) => {
        const m = JSON.parse(data);
        if (m.id) {
          const p = pending.get(m.id);
          pending.delete(m.id);
          return m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
        }
        if (m.method === 'Page.loadEventFired') onLoad();
      };
      const send = (method, params = {}) => new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
      await send('Page.enable');
      await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
      const loaded = new Promise((r) => { onLoad = r; });
      await send('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64') });
      // The fonts come from Google. Give them a few seconds; the card has fallback fonts.
      await Promise.race([loaded, new Promise((r) => setTimeout(r, 8000))]);
      await send('Runtime.evaluate', {
        expression: `Promise.race([document.fonts.load('800 40px "Barlow Condensed"').then(() => document.fonts.ready), new Promise((r) => setTimeout(r, 5000))]).then(() => new Promise((r) => setTimeout(r, 150)))`,
        awaitPromise: true,
      });
      const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 } });
      return Buffer.from(data, 'base64');
    })()]);
  } finally {
    clearTimeout(timer);
    try { ws?.close(); } catch { /* ignore */ }
    killNow();
    process.removeListener('exit', killNow);
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}

async function readIf(file) {
  try { return await readFile(file, 'utf8'); } catch { return null; }
}

async function writeAtomic(file, data) {
  const tmp = `${file}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

// Options exist so tests can use temp folders, a fixed clock and a fake image maker.
//   root: folder holding data/history.json, data/stats.json and the night/ output
//   history, now, makeImage(html) => Buffer
// Returns { night, status } where status is 'none', 'built' or 'current'.
export async function run({
  root = ROOT,
  outDir = join(root, 'night'),
  historyFile = join(root, 'data', 'history.json'),
  templateFile = join(ROOT, 'scripts', 'templates', 'night-card.html'),
  now = Date.now(),
  history,
  makeImage = chromeImage,
  log = console.log,
} = {}) {
  history ??= JSON.parse(await readFile(historyFile, 'utf8'));
  const night = finishedNight(history, now);
  if (!night) return { night: null, status: 'none' };
  const s = summarize(history, night);
  if (!s || s.busiest < MIN_MATCHES) return { night, status: 'none' };

  const fp = fingerprint(s);
  const dir = join(outDir, night);
  const old = await readIf(join(dir, 'index.html'));
  if (old?.match(FP_TAG)?.[1] === fp && existsSync(join(dir, 'card.png'))) {
    return { night, status: 'current' };
  }

  let order = [];
  try { order = JSON.parse(await readFile(join(root, 'data', 'stats.json'), 'utf8')).players.map((p) => p.name.toLowerCase()); } catch { /* colours follow the card's own order */ }
  const png = await makeImage(cardHtml(await readFile(templateFile, 'utf8'), s, order));
  if (!Buffer.isBuffer(png) || png.length === 0) throw new Error('Card image is empty');
  if (png.length > MAX_PNG_BYTES) throw new Error(`Card image is ${png.length} bytes, over the ${MAX_PNG_BYTES} limit`);
  if (png.readUInt32BE(16) !== 1200 || png.readUInt32BE(20) !== 630) throw new Error('Card image is not 1200x630');

  // Image first, then the page, so a page never points at a missing image.
  await mkdir(dir, { recursive: true });
  await writeAtomic(join(dir, 'card.png'), png);
  await writeAtomic(join(dir, 'index.html'), pageHtml(s, fp));
  log(`night-page: built ${night} (${png.length} bytes)`);
  return { night, status: 'built' };
}
