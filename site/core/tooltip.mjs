// Tooltips: hover on desktop, tap on touch screens (title attributes don't work on phones).
const tipEl = document.createElement('div');
tipEl.id = 'tip'; tipEl.hidden = true; tipEl.setAttribute('role', 'tooltip');
document.body.append(tipEl);
let tipTarget = null;
export function hideTip() { tipTarget = null; tipEl.hidden = true; }
function showTip(t) {
  tipTarget = t;
  tipEl.textContent = t.dataset.tip;
  tipEl.style.left = tipEl.style.top = '0px';
  tipEl.hidden = false;
  const r = t.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + 'px';
  tipEl.style.top = (r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8) + 'px';
}
const canHover = matchMedia('(hover: hover)').matches;
document.addEventListener(canHover ? 'mouseover' : 'click', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (!t || (!canHover && t === tipTarget)) return hideTip();
  showTip(t);
});
document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) hideTip(); });
addEventListener('scroll', hideTip, { passive: true });
addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
