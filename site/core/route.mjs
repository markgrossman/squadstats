// Reads links like #trends, #player/Name and #squad?h2h=A,B.
export function parseHash(hash) {
  const [path, query = ''] = splitOnce(String(hash ?? '').replace(/^#/, ''), '?');
  const [tab, rest] = splitOnce(path, '/');
  let player = null;
  if (tab === 'player' && rest) {
    try { player = decodeURIComponent(rest); } catch { player = rest; }
  }
  return { tab, player, params: new URLSearchParams(query) };
}

function splitOnce(s, sep) {
  const i = s.indexOf(sep);
  return i < 0 ? [s] : [s.slice(0, i), s.slice(i + 1)];
}

// What to show for a link: the tab it names if there is one, else the default.
// Home is the default once it has something of its own.
export function pickView(route, tabs, hasProfile) {
  if (route.tab === 'player') return route.player && hasProfile ? 'player' : 'board';
  if (tabs.includes(route.tab)) return route.tab;
  return tabs.includes('home') ? 'home' : 'board';
}
