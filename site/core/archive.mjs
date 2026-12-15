const getJson = async (path) => {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
};

async function loadSeason(id) {
  const [season, goals, stats, history] = await Promise.all(
    ['season', 'goals', 'stats', 'history'].map((f) => getJson(`data/archive/${id}/${f}.json`)));
  return { id, season, goals, stats, history };
}

let archives = null;

// Finished seasons, oldest first: [{ id, season, goals, stats, history }], each as it
// was saved. Loads once, on first use, and leaves out any season that fails to load.
export function loadArchives() {
  archives ??= getJson('data/archive/index.json')
    .then((ids) => Promise.allSettled([...ids].sort().map(loadSeason)))
    .then((seasons) => seasons.filter((s) => s.status === 'fulfilled').map((s) => s.value))
    .catch(() => []);
  return archives;
}
