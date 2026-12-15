// Opens the page in Chrome at phone and desktop widths, visits every tab, saves
// screenshots and fails on errors, missing player cards, sideways scrolling
// or a menu that moves between tabs.
//   node scripts/check-page.mjs [SCREENSHOT_DIR]
// Set CHROME to the browser's path if it isn't found.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = process.argv[2] ?? 'screenshots';
const WIDTHS = [375, 1000];
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

const chromePath = [
  process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!chromePath) {
  console.error('Chrome not found. Set CHROME to its path.');
  process.exit(1);
}

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = join(ROOT, path.endsWith(sep) ? path + 'index.html' : path);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const profile = await mkdtemp(join(tmpdir(), 'check-page-'));
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const exited = new Promise((r) => chrome.once('exit', r));
const problems = [];

try {
  const browserUrl = await new Promise((resolve, reject) => {
    let log = '';
    chrome.stderr.on('data', (d) => {
      log += d;
      const m = log.match(/DevTools listening on (ws:\S+)/);
      if (m) resolve(m[1]);
    });
    exited.then(() => reject(new Error('Chrome quit early:\n' + log)));
    setTimeout(() => reject(new Error('Chrome did not start in 30s:\n' + log)), 30000).unref();
  });
  const pages = await (await fetch(`http://${new URL(browserUrl).host}/json`)).json();
  const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let id = 0, where = '';
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      return m.error ? reject(new Error(m.error.message)) : resolve(m.result);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      problems.push(`${where}: ${d.exception?.description ?? d.text}`);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.push(`${where}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    }
    // Files of ours that failed to load. Fonts and other outside files don't count.
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && m.params.entry.url?.startsWith(base)) {
      problems.push(`${where}: ${m.params.entry.text} ${m.params.entry.url}`);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression, what) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(expression).catch(() => false)) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    problems.push(`${where}: timed out waiting for ${what}`);
    return false;
  };

  await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable'].map((m) => send(m)));
  await mkdir(OUT, { recursive: true });
  const players = JSON.parse(await readFile(join(ROOT, 'players.json'), 'utf8')).length;

  for (const width of WIDTHS) {
    where = `${width}px`;
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await send('Page.navigate', { url: `${base}/?w=${width}#board` });
    if (!await waitFor(`document.querySelectorAll('#card-leaderboard .player').length === ${players}`, `${players} player cards`)) continue;
    const tabs = await evaluate(`[...document.querySelectorAll('#view button')].map((b) => b.dataset.k)`);
    let menu = null;
    for (const tab of tabs) {
      where = `${tab} at ${width}px`;
      await evaluate(`location.hash = '${tab}'`);
      await waitFor(`document.querySelector('#view .on')?.dataset.k === '${tab}' && document.querySelector('#cards > :not([hidden])')`, 'the tab to show a card');
      // Give late content a moment, and fonts up to 3 seconds.
      await evaluate(`Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 3000))]).then(() => new Promise((r) => setTimeout(r, 300)))`);
      // The menu must stay put from tab to tab.
      const place = await evaluate(`JSON.stringify([...document.querySelectorAll('#view, #view button')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }))`);
      menu ??= place;
      if (place !== menu) problems.push(`${where}: the menu moved`);
      const extra = await evaluate('document.documentElement.scrollWidth - innerWidth');
      if (extra > 0) problems.push(`${where}: page is ${extra}px too wide`);
      const { data } = await send('Page.captureScreenshot', { captureBeyondViewport: true, format: 'png' });
      await writeFile(join(OUT, `${tab}-${width}.png`), Buffer.from(data, 'base64'));
      console.log(`checked ${where}`);
    }
  }
  ws.close();
} catch (err) {
  problems.push(err.stack);
} finally {
  chrome.kill();
  await exited;
  server.close();
  server.closeAllConnections();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`All good. Screenshots are in ${OUT}/`);
