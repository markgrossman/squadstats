// minSpan keeps a ratio like K/D from turning noise into a dramatic line.
export function sparkline(vals, times, minSpan = 0) {
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const t0 = times[0], span = times.at(-1) - t0 || 1;
  const pts = vals.map((v, i) => {
    const x = ((times[i] - t0) / span) * 100;
    const y = hi === lo ? 18 : 34 - ((v - lo) / (hi - lo)) * 32;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return `<svg viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.join(' ')}"/></svg>`;
}

export function bars(vals) {
  const max = Math.max(...vals, 1), w = 100 / vals.length;
  const rects = vals.map((v, i) => {
    const h = Math.max((v / max) * 34, v > 0 ? 1.5 : 0.6);
    return `<rect x="${(i * w + w * 0.15).toFixed(2)}" y="${(36 - h).toFixed(2)}" width="${(w * 0.7).toFixed(2)}" height="${h.toFixed(2)}" rx="0.6"/>`;
  });
  return `<svg viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">${rects.join('')}</svg>`;
}
