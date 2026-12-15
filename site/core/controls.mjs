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

// The options are only rebuilt when they change, so the dropdown keeps keyboard focus.
function dropdown(id, opts, current, onPick) {
  const el = document.getElementById(id);
  const html = Object.entries(opts).map(([k, label]) => `<option value="${k}">${label}</option>`).join('');
  if (el.dataset.html !== html) el.innerHTML = el.dataset.html = html;
  el.value = current;
  el.onchange = () => onPick(el.value);
}

// The tabs, plus the leaderboard's own filters when it is on screen.
export function renderControls(tabs, rerender) {
  segment('view', Object.fromEntries(tabs.map((t) => [t.id, t.label])), state.view, (k) => {
    if (k !== state.view) location.hash = k;
  });
  document.getElementById('view').classList.toggle('many', tabs.length > 3);
  const onBoard = state.view === 'board';
  document.getElementById('filters').hidden = !onBoard;
  if (!onBoard) return;

  const pick = (key) => (k) => { state[key] = k; rerender(); };
  dropdown('window', WINDOWS, state.window, pick('window'));
  dropdown('mode', MODES, state.mode, pick('mode'));
  const cols = sortCols();
  if (!cols.some(([k]) => k === state.sort)) state.sort = 'wins';
  dropdown('sort', Object.fromEntries(cols.map(([k, label]) => [k, 'By ' + label.toLowerCase()])), state.sort, pick('sort'));
}
