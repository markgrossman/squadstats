import { COLS, MODES, WINDOWS } from './constants.mjs';
import { state } from './state.mjs';

// Level is the current season's battle pass level, so it means nothing for lifetime stats.
export const sortCols = () => (state.window === 'lifetime' ? COLS.filter(([k]) => k !== 'level') : COLS);

function segment(id, opts, current, onPick) {
  const el = document.getElementById(id);
  el.innerHTML = Object.entries(opts).map(([k, label]) =>
    `<button data-k="${k}" class="${current === k ? 'on' : ''}">${label}</button>`).join('');
  el.onclick = (e) => {
    const k = e.target.dataset?.k;
    if (k) onPick(k);
  };
}

// The tabs, plus the leaderboard's own controls when it is on screen.
export function renderControls(tabs, rerender) {
  segment('view', Object.fromEntries(tabs.map((t) => [t.id, t.label])), state.view, (k) => {
    if (k !== state.view) location.hash = k;
  });
  document.getElementById('view').classList.toggle('many', tabs.length > 3);
  const onBoard = state.view === 'board';
  for (const id of ['window', 'mode', 'sort']) document.getElementById(id).hidden = !onBoard;
  if (!onBoard) return;

  const pick = (key) => (k) => { state[key] = k; rerender(); };
  segment('window', WINDOWS, state.window, pick('window'));
  segment('mode', MODES, state.mode, pick('mode'));
  const cols = sortCols();
  if (!cols.some(([k]) => k === state.sort)) state.sort = 'wins';
  const sort = document.getElementById('sort');
  sort.innerHTML = '<span>Rank by</span>' + cols.map(([k, label]) =>
    `<button class="chip ${state.sort === k ? 'on' : ''}" data-k="${k}">${label}</button>`).join('');
  sort.onclick = (e) => { if (e.target.dataset?.k) pick('sort')(e.target.dataset.k); };
}
