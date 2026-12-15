import { PLAYER_COLORS } from './colors.mjs';

export function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = [PLAYER_COLORS, ['#f7c948', '#f6806a', '#7470f4', '#5fc9e8', '#f58fc2']].flat();
  for (let i = 0; i < 120; i++) {
    const c = document.createElement('i');
    c.className = 'confetti';
    c.style.cssText = `left:${Math.random() * 100}vw;background:${colors[i % colors.length]};--dx:${(Math.random() - .5) * 240}px;--rot:${Math.random() * 1080 - 540}deg;animation-duration:${2.2 + Math.random() * 2}s;animation-delay:${Math.random() * .6}s;border-radius:${i % 3 ? '2px' : '50%'}`;
    document.body.appendChild(c);
    c.addEventListener('animationend', () => c.remove());
  }
}
