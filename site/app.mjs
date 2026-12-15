import { renderControls } from './core/controls.mjs';
import { DAY } from './core/constants.mjs';
import { ago } from './core/format.mjs';
import { parseHash, pickView } from './core/route.mjs';
import { SEASON, seasonDate, state } from './core/state.mjs';
import { hideTip } from './core/tooltip.mjs';
import { PROFILE, TABS } from './features/registry.mjs';

const NAMES = [...new Set([...TABS.flatMap((t) => t.features), PROFILE])];

// A card that fails to load or render is left out; the rest of the page still works.
const loadFeatures = async () => new Map(await Promise.all(NAMES.map(async (name) => {
  try {
    return [name, await import(`./features/${name}.mjs`)];
  } catch (err) {
    console.error(`${name} failed to load`, err);
    return [name, null];
  }
})));

let features, tabs;
const cards = new Map();

const isBuilt = (name) => !!features.get(name) && !features.get(name).stub;

function setUp() {
  // Goals existed before Home did, so they don't make it appear by themselves.
  tabs = TABS.filter((t) => !t.hidden).filter((t) => t.id === 'board' || t.features.some((f) => f !== 'goals' && isBuilt(f)));
  const hasHome = tabs.some((t) => t.id === 'home');
  tabs = tabs.map((t) => (t.id === 'board' && hasHome ? { ...t, features: t.features.filter((f) => f !== 'goals') } : t));
  const root = document.getElementById('cards');
  for (const name of NAMES.filter(isBuilt)) {
    const el = document.createElement('div');
    el.id = 'card-' + name;
    el.className = features.get(name).className ?? 'viz';
    el.hidden = true;
    root.append(el);
    cards.set(name, el);
  }
}

function render() {
  hideTip();
  const route = parseHash(location.hash);
  state.view = pickView(route, tabs.map((t) => t.id), isBuilt(PROFILE));
  renderControls(tabs, render);
  const ctx = {
    data: state.data, history: state.history, goals: state.goals, season: SEASON, state,
    now: Date.now(), params: route.params, player: route.player, rerender: render,
  };
  const showing = state.view === 'player' ? [PROFILE] : tabs.find((t) => t.id === state.view).features;
  for (const [name, el] of cards) {
    let shown = false;
    if (showing.includes(name)) {
      try {
        shown = features.get(name).render(el, ctx) === true;
      } catch (err) {
        console.error(`${name} failed to render`, err);
      }
    }
    el.hidden = !shown;
  }
}

function showSeasonEnd() {
  const el = document.getElementById('season-end');
  const end = SEASON.end, today = new Date(new Date().toDateString());
  if (!end) return;
  const days = Math.round((end - today) / DAY);
  const date = end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  el.textContent = days < 0 ? `Season ended ${date}`
    : `Season ends ${date} · ${days === 0 ? 'today' : days === 1 ? '1 day left' : days + ' days left'}`;
  el.hidden = false;
}

// updatedAt = numbers last changed; checkedAt = last successful check (recorded at most every 30 min).
function showFreshness() {
  const d = state.data, el = document.getElementById('updated');
  if (!d.updatedAt) { el.textContent = 'Waiting for the first update run.'; return; }
  const checked = Date.parse(d.checkedAt ?? d.updatedAt), changed = Date.parse(d.updatedAt);
  const age = Date.now() - checked;
  el.textContent = `${age < 60 * 6e4 ? 'Checked within the hour' : 'Checked ' + ago(age)} · New stats ${ago(Date.now() - changed)}`;
  el.dataset.tip = `Last checked ${new Date(checked).toLocaleString()}. Numbers last changed ${new Date(changed).toLocaleString()}.`;
}

Promise.all([
  fetch('data/stats.json').then((r) => r.json()),
  fetch('data/history.json').then((r) => r.json()).catch(() => ({})),
  fetch('goals.json').then((r) => r.json()).catch(() => []),
  fetch('season.json').then((r) => r.json()).catch(() => ({})),
  loadFeatures(),
]).then(([data, history, goals, season, loaded]) => {
  state.data = data;
  state.goals = goals;
  state.history = history;
  SEASON.start = seasonDate(season.start);
  SEASON.end = seasonDate(season.end);
  features = loaded;
  setUp();
  showFreshness();
  setInterval(showFreshness, 6e4);
  showSeasonEnd();
  render();
  addEventListener('hashchange', render);
}).catch((err) => {
  console.error(err);
  document.getElementById('updated').textContent = 'Could not load stats.';
});
