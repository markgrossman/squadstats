import { esc } from '../core/format.mjs';

export const className = 'viz';

export const MAP_URL = 'https://fortnite-api.com/v1/map';
export const STORAGE_KEY = 'squadstats.drop.vetoes';
export const NO_REPEAT = 3;

// World units to image position, fitted by eye-and-least-squares against the labelled
// map image (data.images.pois, 2048x2048) on 14 Dec 2026
// (images and places from https://fortnite-api.com/v1/map).
// Checked places (label centre read off the image vs the world location in the API):
// Signal Summit, Ripe Retreat, Biters Bay, Weeping Waters, Slurp Station, Peely's Point,
// Ruins Reef, Rifted Relics, Wallside Watch, Flaming Fields, Hungry Heights, Burdies,
// Pitcher's Pit and Bluebell Bluffs. All 14 land within 0.001 of the image width (about 2 px).
// The axes are NOT swapped or flipped: world x runs left to right and world y runs
// top to bottom. One image is about 310,100 world units across, and world (0, 0) sits at
// (47.74%, 49.65%) of the image. The map changes with seasons, so a place that
// converts to outside the image gets no marker (see mapPosition).
export const MAP_FIT = { scale: 1 / 310100, x0: 0.4774, y0: 0.4965 };

// Position as percentages of the image, or null when it is not a usable point on the image.
export function mapPosition(loc, fit = MAP_FIT) {
  const x = Number(loc?.x), y = Number(loc?.y);
  if (loc?.x == null || loc?.y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const left = (x * fit.scale + fit.x0) * 100, top = (y * fit.scale + fit.y0) * 100;
  if (left < 0 || left > 100 || top < 0 || top > 100) return null;
  return { left, top };
}

// Named places have ids like "Athena.Location.POI.Generic.07". Unnamed landmarks
// ("Athena.Location.UnNamedPOI.Landmark.24", often several with one name) are left out.
export function namedPlaces(pois) {
  if (!Array.isArray(pois)) return [];
  const seen = new Set(), out = [];
  for (const p of pois) {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') continue;
    if (!/^Athena\.Location\.POI\./.test(p.id) || !p.name.trim() || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({ id: p.id, name: p.name.trim(), location: p.location ?? null });
  }
  return out;
}

// Pick a place that is not vetoed and not among the last NO_REPEAT picks. If that leaves
// nothing (nearly everything vetoed), allow the most recent picks first, then older ones.
// Returns null only when every place is vetoed. rand() returns [0, 1).
export function pickPlace(places, vetoed, recent, rand) {
  const veto = vetoed instanceof Set ? vetoed : new Set(vetoed);
  const open = places.filter((p) => !veto.has(p.id));
  if (!open.length) return null;
  for (let keep = Math.min(NO_REPEAT, recent.length); keep >= 0; keep--) {
    const avoid = new Set(recent.slice(recent.length - keep));
    const pool = open.filter((p) => !avoid.has(p.id));
    if (pool.length) return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  }
  return null;
}

// Saved vetoes: a list of ids. Anything else (junk, no storage) means none.
export function parseVetoes(raw) {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : [];
  } catch {
    return [];
  }
}

export function loadVetoes(storage) {
  try {
    return new Set(parseVetoes(storage?.getItem(STORAGE_KEY)));
  } catch {
    return new Set();
  }
}

export function saveVetoes(storage, set) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify([...set]));
    return true;
  } catch {
    return false;
  }
}

// Reads the response, which must have named places and an https image.
export function parseMap(json) {
  const d = json?.data;
  const places = namedPlaces(d?.pois);
  const isHttps = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
  const image = [d?.images?.pois, d?.images?.blank].find((u) => typeof u === 'string' && isHttps(u));
  if (!places.length || !image) throw new Error('The map data looked wrong');
  return { places, image, labelled: image === d?.images?.pois };
}

// ---- Page part: everything below touches the browser and is not unit tested. ----

const S = { status: 'idle', map: null, vetoed: null, recent: [], current: null, spinning: null, announce: '', err: "", note: "" };
let root = null;

const storage = () => { try { return globalThis.localStorage; } catch { return null; } };
const reduced = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

async function loadMap() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(MAP_URL, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const map = parseMap(await res.json());
    await new Promise((ok, no) => {
      const img = new Image();
      img.onload = ok;
      img.onerror = () => no(new Error('The map image did not load'));
      img.src = map.image;
    });
    return map;
  } finally {
    clearTimeout(timer);
  }
}

function pick() {
  const m = S.map;
  const place = pickPlace(m.places, S.vetoed, S.recent, Math.random);
  if (!place) {
    S.current = null;
    S.announce = 'Every place is vetoed. Bring some back to pick again.';
    return draw();
  }
  S.recent.push(place.id);
  const land = () => {
    S.spinning = null;
    S.current = place;
    S.announce = (S.note ? S.note + " " : "") + `Drop at ${place.name}`;
    S.note = "";
    draw();
  };
  if (reduced()) return land();
  let n = 0;
  S.current = null;
  const tick = () => {
    if (++n > 9) return land();
    S.spinning = m.places[Math.floor(Math.random() * m.places.length)].name;
    draw();
    setTimeout(tick, 80);
  };
  tick();
}

async function press() {
  if (S.status === 'loading' || S.spinning) return;
  if (S.status !== 'ready') {
    S.status = 'loading';
    S.err = '';
    draw();
    try {
      S.map = await loadMap();
      S.status = 'ready';
    } catch (err) {
      console.warn('drop picker: map failed', err);
      S.status = 'error';
      S.err = 'Could not load the map right now. Check your connection and try again.';
      return draw();
    }
  }
  pick();
}

function veto(id) {
  S.vetoed.add(id);
  saveVetoes(storage(), S.vetoed);
  if (S.current?.id === id) {
    const name = S.current.name;
    S.current = null;
    S.note = `${name} vetoed.`;
    pick();
  } else {
    draw();
  }
}

function restore(id) {
  if (id) S.vetoed.delete(id); else S.vetoed.clear();
  saveVetoes(storage(), S.vetoed);
  S.announce = id ? 'Place brought back' : 'All places brought back';
  draw();
}

function build(el) {
  el.innerHTML = `<h2>Drop picker</h2>
    <button type="button" class="drop-go">Where we dropping?</button>
    <p class="drop-msg" hidden></p>
    <button type="button" class="drop-retry" hidden>Try again</button>
    <div class="drop-result" hidden>
      <div class="drop-name" aria-hidden="true"></div>
      <div class="drop-frame"><img class="drop-img" alt="Fortnite island map with place names" width="2048" height="2048" decoding="async"><i class="drop-pin" hidden></i></div>
      <button type="button" class="drop-veto"></button>
    </div>
    <details class="drop-vetoes" hidden><summary></summary><div class="drop-list"></div></details>
    <p class="drop-sr drop-live" role="status" aria-live="polite"></p>`;
  const q = (s) => el.querySelector(s);
  q('.drop-go').onclick = press;
  q('.drop-retry').onclick = press;
  q('.drop-veto').onclick = () => S.current && veto(S.current.id);
  q('.drop-list').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) restore(b.dataset.id || null);
  };
}

function draw() {
  const el = root;
  if (!el?.isConnected) return;
  const q = (s) => el.querySelector(s);
  const busy = S.status === 'loading' || !!S.spinning;
  const go = q('.drop-go');
  go.disabled = busy;
  go.setAttribute('aria-busy', String(busy));
  go.textContent = S.status === 'loading' ? 'Loading the map…' : S.current || S.spinning ? 'Pick again' : 'Where we dropping?';

  const allVetoed = S.status === 'ready' && S.vetoed && S.map.places.every((p) => S.vetoed.has(p.id));
  const msg = q('.drop-msg');
  msg.textContent = S.status === 'error' ? S.err : allVetoed ? 'Every place is vetoed. Bring some back to pick again.' : '';
  msg.hidden = !msg.textContent;
  q('.drop-retry').hidden = S.status !== 'error';
  go.hidden = S.status === 'error' || allVetoed;

  const shown = S.current || S.spinning;
  const result = q('.drop-result');
  result.hidden = !(S.status === 'ready' && shown);
  if (!result.hidden) {
    const img = q('.drop-img');
    if (img.getAttribute('src') !== S.map.image) img.src = S.map.image;
    img.alt = S.map.labelled ? 'Fortnite island map with place names' : 'Fortnite island map';
    q('.drop-name').textContent = S.current ? S.current.name : S.spinning;
    result.classList.toggle('spinning', !!S.spinning);
    const pin = q('.drop-pin');
    const pos = S.current && mapPosition(S.current.location);
    pin.hidden = !pos;
    if (pos) {
      pin.style.left = pos.left.toFixed(2) + '%';
      pin.style.top = pos.top.toFixed(2) + '%';
      // Restart the pop-in only for a new pick, not every redraw.
      if (pin.dataset.id !== S.current.id) {
        pin.dataset.id = S.current.id;
        pin.classList.remove('pop');
        void pin.offsetWidth;
        pin.classList.add('pop');
      }
    }
    const vb = q('.drop-veto');
    vb.hidden = !S.current;
    vb.disabled = busy;
    if (S.current) vb.textContent = 'Not here, never pick it';
    vb.setAttribute('aria-label', S.current ? `Veto ${S.current.name} and pick another` : '');
  }

  // Vetoed places that are on the current map, with a way back for each.
  const det = q('.drop-vetoes');
  const gone = S.status === 'ready' ? S.map.places.filter((p) => S.vetoed.has(p.id)) : [];
  det.hidden = !gone.length;
  if (gone.length) {
    q('.drop-vetoes summary').textContent = `Vetoed places (${gone.length})`;
    q('.drop-list').innerHTML = gone.map((p) =>
      `<button type="button" class="drop-chip" data-id="${esc(p.id)}" aria-label="Bring back ${esc(p.name)}">${esc(p.name)} <span aria-hidden="true">+</span></button>`).join('')
      + `<button type="button" class="drop-chip all">Bring all back</button>`;
  }
  const live = q('.drop-live');
  if (live.textContent !== S.announce) live.textContent = S.announce;
}

export function render(el) {
  if (root !== el || !el.querySelector('.drop-go')) {
    root = el;
    build(el);
  }
  S.vetoed ??= loadVetoes(storage());
  draw();
  return true;
}
