import { COLS } from './constants.mjs';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const signed = (d, digits = 0) => {
  const r = Number(d.toFixed(digits));
  return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(digits);
};

export const fmtFor = (k) => COLS.find(([c]) => c === k)[2];

export function ago(ms) {
  const m = Math.round(ms / 6e4);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  return h < 48 ? h + 'h ago' : Math.round(h / 24) + 'd ago';
}
