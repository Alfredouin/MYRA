'use strict';
var { BRAND_NAME } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreBrand.sys.mjs");

// Cinema (ported from the earlier design's cinema page; the parts that were
// Electron's are in core-cinema-bridge.js): a library of your videos and YouTube links, and a
// full-window player with its own controls for both. Local files play in a
// <video>; YouTube plays in its embedded player, driven through its
// postMessage API so the same controls work for it.

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
};

// --- Icons (24×24, stroked with currentColor) -----------------------------------

const PATHS = {
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  rew: '<path d="M11.5 5.5 6 10l5.5 4.5"/><path d="M6.5 10H14a5 5 0 0 1 0 10h-2"/><text x="14.3" y="16.6" font-size="6.4" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="-apple-system, system-ui">10</text>',
  ffw: '<path d="M12.5 5.5 18 10l-5.5 4.5"/><path d="M17.5 10H10a5 5 0 0 0 0 10h2"/><text x="9.7" y="16.6" font-size="6.4" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="-apple-system, system-ui">10</text>',
  volume: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  volumeLow: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6"/>',
  mute: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor"/><path d="m16 9.5 5 5"/><path d="m21 9.5-5 5"/>',
  next: '<path d="M5 5v14l10-7z" fill="currentColor" stroke="none"/><path d="M18.5 5v14"/>',
  cc: '<rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M10.5 10.2a2.6 2.6 0 1 0 0 3.6"/><path d="M17.5 10.2a2.6 2.6 0 1 0 0 3.6"/>',
  speed: '<path d="M4.5 16.5a8 8 0 1 1 15 0"/><path d="m12 13 3.5-4"/><circle cx="12" cy="13.2" r="1.3" fill="currentColor"/>',
  picture: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
  pip: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><rect x="12" y="11.5" width="7" height="5.5" rx="1" fill="currentColor"/>',
  full: '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9"/><path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9"/><path d="M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>',
  unfull: '<path d="M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4"/><path d="M20 9h-3.5A1.5 1.5 0 0 1 15 7.5V4"/><path d="M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20"/><path d="M4 15h3.5A1.5 1.5 0 0 1 9 16.5V20"/>',
  back: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  folder: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l2.8-2.8a4.5 4.5 0 0 0-6.4-6.4l-1.1 1.1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-2.8 2.8a4.5 4.5 0 0 0 6.4 6.4l1.1-1.1"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7.5 4v16"/><path d="M16.5 4v16"/><path d="M3 9h4.5"/><path d="M3 15h4.5"/><path d="M16.5 9H21"/><path d="M16.5 15H21"/>',
  restart: '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10 9.5v5l4.5-2.5z" fill="currentColor"/>',
  warning: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5"/><path d="M12 17.3v.2"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2.5 19h19"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5s1.2-6.1 3.6-8.5z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  tv: '<rect x="2.5" y="6" width="19" height="13" rx="2.5"/><path d="m8.5 2.5 3.5 3.5 3.5-3.5"/>',
  list: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>',
  trash: '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6 7l1 12.5h10L18 7"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.3 0 1.8-.9 1.4-1.9-.5-1.1.2-2.3 1.5-2.3h1.6a4 4 0 0 0 4-4c0-4.9-3.8-8.8-8.5-8.8z"/><circle cx="7.8" cy="11" r="1.1" fill="currentColor"/><circle cx="10.5" cy="7.4" r="1.1" fill="currentColor"/><circle cx="15" cy="7.8" r="1.1" fill="currentColor"/>',
};
function svg(name, size = 24) {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ''}</svg>`;
}
function setIcon(node, name, size) {
  node.innerHTML = svg(name, size);
}

// --- Small helpers ------------------------------------------------------------

function clock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

function longDuration(seconds) {
  if (!seconds) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
}

let toastTimer = null;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// Player settings (volume, subtitles, picture…) in one the browser preference
// (a browser page has no localStorage of its own to rely on).
const STORE_PREF = 'core.cinema.player';
const store = {
  all() {
    try {
      return JSON.parse(Services.prefs.getStringPref(STORE_PREF, '{}')) || {};
    } catch {
      return {};
    }
  },
  get(key, fallback) {
    return this.all()[key] ?? fallback;
  },
  set(key, value) {
    const all = this.all();
    all[key] = value;
    Services.prefs.setStringPref(STORE_PREF, JSON.stringify(all));
  },
};

const state = { items: [], config: { ambient: true, autoplayNext: true, quietTabs: true }, current: null, queue: [] };

// --- Library ------------------------------------------------------------------

setIcon($('link-icon'), 'link', 18);
setIcon($('search-icon'), 'search', 16);
$('add').innerHTML = `${svg('plus', 18)}<span>Add</span>`;
$('add-show').innerHTML = `${svg('tv', 18)}<span><b>A series</b><small>A show’s folder, with its seasons</small></span>`;
$('add-files').innerHTML = `${svg('film', 18)}<span><b>Videos</b><small>One or more movies or clips</small></span>`;
$('add-folder').innerHTML = `${svg('folder', 18)}<span><b>A folder of videos</b><small>Everything inside it</small></span>`;
$('drop-icon').innerHTML = svg('film', 34);

const inProgress = (i) => i.position > 15 && (!i.duration || i.position < i.duration - 20);
const ordered = () => [...state.items].sort((a, b) => b.added - a.added);
const isLocal = (i) => i.kind === 'file';
const isEpisode = (i) => Boolean(i.showId);
const epCode = (i) => `S${i.season} · E${i.episode}`;
// What a card or the player calls a video: an episode by its show.
const mainTitle = (i) => (isEpisode(i) ? i.showTitle || i.title : i.title);
const subTitle = (i) => (isEpisode(i) ? `${epCode(i)} · ${i.epTitle}` : '');

// --- Shows: their episodes, in order, and where you are in them ----------------

function episodesOf(showId) {
  return state.items.filter((i) => i.showId === showId).sort((a, b) => a.season - b.season || a.episode - b.episode);
}
function seasonsOf(eps) {
  return [...new Set(eps.map((e) => e.season))].sort((a, b) => a - b);
}
// The episode to play next: the one you're in the middle of, or the one after
// the last you watched, or the first.
function upNext(eps) {
  const watched = eps.filter((e) => e.watchedAt).sort((a, b) => b.watchedAt - a.watchedAt);
  const last = watched[0];
  if (!last) return eps[0];
  if (inProgress(last) || !last.finished) return last;
  const i = eps.indexOf(last);
  return eps.slice(i + 1).find((e) => !e.missing && !e.error) || last;
}
function showInfo(show) {
  const eps = episodesOf(show.id);
  const seasons = seasonsOf(eps);
  const poster = eps.find((e) => e.posterURL && e.season === seasons[0])?.posterURL || eps.find((e) => e.posterURL)?.posterURL || '';
  const seen = eps.filter((e) => e.finished).length;
  const lastWatched = Math.max(0, ...eps.map((e) => e.watchedAt || 0));
  return { ...show, eps, seasons, poster, seen, lastWatched, next: upNext(eps) };
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// --- Cards -----------------------------------------------------------------------

function art(url, item) {
  const box = el('div', 'cin-card-art');
  if (url) {
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = url;
    // YouTube's largest thumbnail doesn't exist for every video.
    if (item?.kind === 'youtube') img.onerror = () => (img.src = `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`);
    box.append(img);
  } else {
    box.append(el('div', 'cin-card-blank', (item ? mainTitle(item) : '').slice(0, 1).toUpperCase()));
  }
  return box;
}

function progressBar(item, cls = 'cin-card-progress') {
  const bar = el('div', cls);
  const fill = el('i');
  fill.style.width = `${Math.min(100, (item.position / item.duration) * 100)}%`;
  bar.append(fill);
  return bar;
}

function card(item) {
  const c = el('button', `cin-card${item.missing || item.error ? ' broken' : ''}`);
  c.dataset.id = item.id;
  const playBadge = el('span', 'cin-card-play');
  playBadge.innerHTML = svg('play', 22);
  const info = el('div', 'cin-card-info');
  info.append(el('div', 'cin-card-title', mainTitle(item)));
  const meta = el('div', 'cin-card-meta');
  if (isEpisode(item)) meta.append(el('span', 'cin-card-ep', subTitle(item)));
  if (item.kind === 'youtube') {
    const y = el('span', 'cin-yt');
    y.innerHTML = svg('youtube', 14);
    meta.append(y, el('span', '', item.channel || 'YouTube'));
  }
  if (item.missing) meta.append(el('span', 'cin-warn', 'File moved or deleted'));
  else if (item.error) meta.append(el('span', 'cin-warn', item.error));
  else if (inProgress(item)) meta.append(el('span', '', `${clock(item.duration - item.position)} left`));
  else if (item.duration && !isEpisode(item)) meta.append(el('span', '', longDuration(item.duration)));
  info.append(meta);
  c.append(art(item.posterURL, item), el('div', 'cin-card-shade'), playBadge);
  // An episode is taken out with its show, from the show's page.
  if (!isEpisode(item)) {
    const remove = el('span', 'cin-card-remove');
    remove.title = 'Remove from your library (the file stays on your Mac)';
    remove.innerHTML = svg('close', 14);
    remove.addEventListener('click', async (e) => {
      e.stopPropagation();
      await nova.call('cinema:remove', { id: item.id });
      toast(`Removed “${item.title}”`);
      load();
    });
    c.append(remove);
  }
  if (inProgress(item) && item.duration) c.append(progressBar(item));
  const wrap = el('div', 'cin-tile');
  wrap.append(c, info);
  c.addEventListener('click', () => openPlayer(item.id, { fromList: true }));
  return wrap;
}

function showCard(show) {
  const s = showInfo(show);
  const c = el('button', 'cin-card show');
  c.dataset.show = s.id;
  const badge = el('span', 'cin-card-badge', plural(s.seasons.length, 'season'));
  c.append(art(s.poster, s.eps[0]), el('div', 'cin-card-shade'), badge);
  if (s.eps.length) {
    const bar = el('div', 'cin-card-progress seen');
    const fill = el('i');
    fill.style.width = `${(s.seen / s.eps.length) * 100}%`;
    bar.append(fill);
    if (s.seen) c.append(bar);
  }
  const info = el('div', 'cin-card-info');
  info.append(el('div', 'cin-card-title', s.title));
  const meta = el('div', 'cin-card-meta');
  meta.append(el('span', '', `${plural(s.eps.length, 'episode')}${s.seen ? ` · ${s.seen} watched` : ''}`));
  info.append(meta);
  c.addEventListener('click', () => openShow(s.id));
  const wrap = el('div', 'cin-tile');
  wrap.append(c, info);
  return wrap;
}

function strip(nodes) {
  const wrap = el('div', 'cin-row-wrap');
  const s = el('div', 'cin-strip');
  nodes.forEach((n, i) => {
    n.style.animationDelay = `${Math.min(i, 8) * 40}ms`;
    s.append(n);
  });
  const arrow = (dir) => {
    const b = el('button', `cin-arrow ${dir}`);
    b.innerHTML = svg('back', 26);
    b.addEventListener('click', () => s.scrollBy({ left: (dir === 'left' ? -1 : 1) * s.clientWidth * 0.85, behavior: 'smooth' }));
    return b;
  };
  wrap.append(arrow('left'), s, arrow('right'));
  // Arrows only where there's more to scroll to.
  const update = () => {
    wrap.classList.toggle('can-left', s.scrollLeft > 4);
    wrap.classList.toggle('can-right', s.scrollLeft + s.clientWidth < s.scrollWidth - 4);
  };
  s.addEventListener('scroll', update);
  requestAnimationFrame(update);
  return wrap;
}

function row(title, nodes, { more } = {}) {
  const section = el('section', 'cin-row');
  const head = el('div', 'cin-row-head');
  head.append(el('h2', '', title));
  if (more) {
    const b = el('button', 'cin-row-more', 'See all');
    b.addEventListener('click', more);
    head.append(b);
  }
  section.append(head, strip(nodes));
  return section;
}

function grid(title, nodes) {
  const section = el('section', 'cin-row');
  if (title) section.append(el('div', 'cin-row-head'));
  if (title) section.firstChild.append(el('h2', '', title));
  const g = el('div', 'cin-grid');
  nodes.forEach((n, i) => {
    n.style.animationDelay = `${Math.min(i, 12) * 30}ms`;
    g.append(n);
  });
  section.append(g);
  return section;
}

// --- The big banner at the top ------------------------------------------------

function renderHero(item) {
  const hero = $('hero');
  hero.hidden = !item;
  if (!item) return;
  hero.replaceChildren();
  const back = el('div', 'cin-hero-art');
  if (item.posterURL) {
    const img = el('img');
    img.alt = '';
    img.src = item.posterURL;
    if (item.kind === 'youtube') img.onerror = () => (img.src = `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`);
    back.append(img);
  }
  const text = el('div', 'cin-hero-text');
  text.append(el('div', 'cin-hero-kicker', inProgress(item) ? 'Continue watching' : isEpisode(item) ? 'Up next' : 'Just added'), el('h1', 'cin-hero-title', mainTitle(item)));
  if (isEpisode(item)) text.append(el('div', 'cin-hero-ep', subTitle(item)));
  const meta = el('div', 'cin-hero-meta');
  if (item.kind === 'youtube') meta.append(el('span', '', item.channel || 'YouTube'));
  if (item.duration) meta.append(el('span', '', longDuration(item.duration)));
  if (inProgress(item)) meta.append(el('span', '', `${clock(item.duration - item.position)} left`));
  text.append(meta);
  if (inProgress(item) && item.duration) text.append(progressBar(item, 'cin-hero-progress'));
  const actions = el('div', 'cin-hero-actions');
  const play = el('button', 'cin-btn light big');
  play.innerHTML = `${svg('play', 22)}<span>${inProgress(item) ? 'Resume' : 'Play'}</span>`;
  play.addEventListener('click', () => openPlayer(item.id, { fromList: true }));
  actions.append(play);
  if (isEpisode(item)) {
    const eps = el('button', 'cin-btn glass big');
    eps.innerHTML = `${svg('list', 20)}<span>All episodes</span>`;
    eps.addEventListener('click', () => openShow(item.showId, item.season));
    actions.append(eps);
  } else if (inProgress(item)) {
    const again = el('button', 'cin-btn glass big');
    again.innerHTML = `${svg('restart', 20)}<span>From the beginning</span>`;
    again.addEventListener('click', () => openPlayer(item.id, { fromList: true, restart: true }));
    actions.append(again);
  }
  text.append(actions);
  hero.append(back, text);
}

// --- When there's nothing to show --------------------------------------------

function renderEmpty(view) {
  const empty = $('empty');
  empty.replaceChildren();
  const glow = el('div', 'cin-empty-glow');
  const iconBox = el('div', 'cin-empty-icon');
  const actions = el('div', 'cin-hero-actions');
  const button = (cls, icon, label, fn) => {
    const b = el('button', `cin-btn ${cls} big`);
    b.innerHTML = `${svg(icon, 20)}<span>${label}</span>`;
    b.addEventListener('click', fn);
    actions.append(b);
  };
  if (view === 'search') {
    iconBox.innerHTML = svg('search', 40);
    empty.append(glow, iconBox, el('h1', '', 'Nothing found'), el('p', '', `Nothing in your library matches “${state.query}”.`));
    return;
  }
  if (view === 'online') {
    iconBox.innerHTML = svg('globe', 40);
    empty.append(glow, iconBox, el('h1', '', 'Your films from the web'), el('p', '', 'Paste a YouTube link, or the address of a video file from any website, in the field above. Right-click a YouTube video and choose Watch in Movie Mode to bring it here.'));
    button('light', 'link', 'Paste a link', () => $('link').focus());
    empty.append(actions);
    return;
  }
  if (view === 'shows') {
    iconBox.innerHTML = svg('tv', 40);
    empty.append(glow, iconBox, el('h1', '', 'Your series'), el('p', '', 'Choose the folder of a series. Cinema finds its seasons and episodes, lists them in order, and plays the next one for you.'));
    button('light', 'folder', 'Add a series', pickShow);
    empty.append(actions);
    return;
  }
  iconBox.innerHTML = svg('film', 40);
  empty.append(glow, iconBox, el('h1', '', view === 'movies' ? 'Your movies' : 'Your private cinema'), el('p', '', `Add your movies, videos and series from your Mac. Everything plays here, dark and quiet, and ${BRAND_NAME} remembers where you stopped.`));
  if (view !== 'movies') button('light', 'tv', 'Add a series', pickShow);
  button(view === 'movies' ? 'light' : 'glass', 'plus', 'Add videos', () => pick(false));
  button('glass', 'folder', 'Add a folder', () => pick(true));
  empty.append(actions, el('div', 'cin-empty-hint', 'or drop videos and folders anywhere on this page'));
}

// --- The views: Home, Shows, Movies, Online, and search ------------------------

const VIEWS = ['home', 'shows', 'movies', 'online'];
state.view = VIEWS.includes(store.get('view')) ? store.get('view') : 'home';
state.query = '';
state.show = null;

function setView(view, { keepShow = false } = {}) {
  state.view = VIEWS.includes(view) ? view : 'home';
  store.set('view', state.view);
  if (!keepShow) state.show = null;
  for (const b of $('nav').children) {
    const on = !state.show && b.dataset.view === state.view;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on);
  }
  $('link-form').hidden = state.view !== 'online' || Boolean(state.show);
  if (!state.current) render();
}
for (const b of $('nav').children)
  b.addEventListener('click', () => {
    if (state.query) {
      state.query = '';
      $('search').value = '';
    }
    setView(b.dataset.view);
    $('home').scrollTo({ top: 0 });
  });

// quiet: no entrance for the cards (the page again after a new poster).
function render(quiet = false) {
  document.body.classList.toggle('still', quiet);
  if (state.show) return renderShow();
  $('show').hidden = true;
  renderHome();
}

function renderHome() {
  const rows = $('rows');
  rows.replaceChildren();
  rows.hidden = false;
  document.body.dataset.view = state.query ? 'search' : state.view;
  const movies = ordered().filter((i) => isLocal(i) && !isEpisode(i));
  const online = ordered().filter((i) => !isLocal(i));
  const shows = (state.shows || []).map(showInfo).filter((s) => s.eps.length);
  const showEmpty = (view) => {
    renderHero(null);
    renderEmpty(view);
    $('empty').hidden = false;
    document.body.classList.add('is-empty');
  };
  $('empty').hidden = true;
  document.body.classList.remove('is-empty');

  if (state.query) {
    const q = state.query.toLowerCase();
    const has = (t) => (t || '').toLowerCase().includes(q);
    const foundShows = shows.filter((s) => has(s.title));
    const found = ordered().filter((i) => has(i.title) || has(i.epTitle) || has(i.showTitle));
    state.queue = found.filter((i) => !isEpisode(i)).map((i) => i.id);
    renderHero(null);
    if (!foundShows.length && !found.length) return showEmpty('search');
    if (foundShows.length) rows.append(grid('Series', foundShows.map(showCard)));
    const eps = found.filter(isEpisode);
    const rest = found.filter((i) => !isEpisode(i));
    if (rest.length) rows.append(grid('Videos', rest.map(card)));
    if (eps.length) rows.append(grid('Episodes', eps.slice(0, 60).map(card)));
    return;
  }

  if (state.view === 'shows') {
    renderHero(null);
    if (!shows.length) return showEmpty('shows');
    rows.append(grid('Your series', shows.sort((a, b) => b.lastWatched - a.lastWatched || b.added - a.added).map(showCard)));
    return;
  }
  if (state.view === 'movies') {
    state.queue = movies.map((i) => i.id);
    if (!movies.length) return showEmpty('movies');
    const continuing = movies.filter(inProgress).sort((a, b) => b.watchedAt - a.watchedAt);
    renderHero(continuing[0] || movies[0]);
    if (continuing.length) rows.append(row('Continue watching', continuing.map(card)));
    rows.append(grid('All movies and videos', movies.map(card)));
    return;
  }
  if (state.view === 'online') {
    state.queue = online.map((i) => i.id);
    if (!online.length) return showEmpty('online');
    const continuing = online.filter(inProgress).sort((a, b) => b.watchedAt - a.watchedAt);
    renderHero(continuing[0] || online[0]);
    if (continuing.length) rows.append(row('Continue watching', continuing.map(card)));
    const youtube = online.filter((i) => i.kind === 'youtube');
    const web = online.filter((i) => i.kind === 'web');
    if (youtube.length) rows.append(row('From YouTube', youtube.map(card)));
    if (web.length) rows.append(row('From the web', web.map(card)));
    return;
  }

  // Home: what you're watching, your series, your movies, the web.
  state.queue = movies.map((i) => i.id);
  if (!movies.length && !online.length && !shows.length) return showEmpty('home');
  // One card per show in Continue watching: its episode you're on.
  const continuing = [];
  const seenShow = new Set();
  for (const i of ordered().filter((x) => x.watchedAt).sort((a, b) => b.watchedAt - a.watchedAt)) {
    if (isEpisode(i)) {
      if (seenShow.has(i.showId)) continue;
      seenShow.add(i.showId);
      const s = shows.find((x) => x.id === i.showId);
      const next = s?.next;
      if (next && (inProgress(next) || next !== i || !i.finished)) continuing.push(next);
    } else if (inProgress(i)) continuing.push(i);
  }
  renderHero(continuing[0] || (shows[0] && shows[0].next) || movies[0] || online[0]);
  if (continuing.length) rows.append(row('Continue watching', continuing.slice(0, 20).map(card)));
  if (shows.length) rows.append(row('Series', shows.sort((a, b) => b.lastWatched - a.lastWatched || b.added - a.added).map(showCard), { more: () => setView('shows') }));
  if (movies.length) rows.append(row('Movies and videos', movies.map(card), { more: () => setView('movies') }));
  if (online.length) rows.append(row('From the web', online.map(card), { more: () => setView('online') }));
}

// --- A show's page: seasons and episodes ------------------------------------------

function openShow(id, season) {
  const s = (state.shows || []).find((x) => x.id === id);
  if (!s) return;
  state.show = id;
  state.season = season ?? showInfo(s).next?.season ?? 1;
  state.query = '';
  $('search').value = '';
  setView(state.view, { keepShow: true });
  $('home').scrollTo({ top: 0 });
}
function closeShow() {
  state.show = null;
  setView(state.view);
}

function episodeRow(item, { compact = false } = {}) {
  const r = el('button', `cin-ep${item.missing || item.error ? ' broken' : ''}${item.finished ? ' seen' : ''}${state.current?.id === item.id ? ' now' : ''}`);
  r.dataset.id = item.id;
  const thumb = el('div', 'cin-ep-art');
  if (item.posterURL) {
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = item.posterURL;
    thumb.append(img);
  }
  const play = el('span', 'cin-ep-play');
  play.innerHTML = svg('play', compact ? 16 : 20);
  thumb.append(play);
  if (inProgress(item) && item.duration) thumb.append(progressBar(item, 'cin-ep-progress'));
  const text = el('div', 'cin-ep-text');
  const top = el('div', 'cin-ep-top');
  top.append(el('span', 'cin-ep-num', String(item.episode)), el('span', 'cin-ep-title', item.epTitle || item.title));
  text.append(top);
  const meta = el('div', 'cin-ep-meta');
  if (item.missing) meta.append(el('span', 'cin-warn', 'File moved or deleted'));
  else if (item.error) meta.append(el('span', 'cin-warn', item.error));
  else {
    if (item.duration) meta.append(el('span', '', longDuration(item.duration)));
    if (inProgress(item)) meta.append(el('span', 'cin-ep-left', `${clock(item.duration - item.position)} left`));
    if (item.subtitles?.length) meta.append(el('span', 'cin-ep-cc', 'CC'));
  }
  text.append(meta);
  const mark = el('span', 'cin-ep-mark');
  if (item.finished) {
    mark.innerHTML = svg('check', 16);
    mark.title = 'Watched';
  }
  r.append(thumb, text, mark);
  r.addEventListener('click', () => openPlayer(item.id, { fromList: true }));
  return r;
}

function seasonPills(seasons, current, onPick, eps) {
  const bar = el('div', 'cin-seasons');
  bar.setAttribute('role', 'tablist');
  for (const n of seasons) {
    const b = el('button', `cin-season${n === current ? ' on' : ''}`);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', n === current);
    const count = eps.filter((e) => e.season === n).length;
    b.append(el('span', '', n === 0 ? 'Extras' : `Season ${n}`), el('small', '', String(count)));
    b.addEventListener('click', () => onPick(n));
    bar.append(b);
  }
  return bar;
}

function renderShow() {
  const s0 = (state.shows || []).find((x) => x.id === state.show);
  if (!s0) {
    state.show = null;
    return render();
  }
  const s = showInfo(s0);
  document.body.dataset.view = 'show';
  document.body.classList.remove('is-empty');
  $('hero').hidden = true;
  $('rows').hidden = true;
  $('empty').hidden = true;
  const page = $('show');
  page.hidden = false;
  page.replaceChildren();
  if (!s.seasons.includes(state.season)) state.season = s.seasons[0];

  // The banner: a frame from the episode up next, the title, and Play.
  const head = el('div', 'cin-show-head');
  const back = el('div', 'cin-hero-art');
  const bg = s.next?.posterURL || s.poster;
  if (bg) {
    const img = el('img');
    img.alt = '';
    img.src = bg;
    back.append(img);
  }
  const text = el('div', 'cin-show-text');
  const crumbs = el('button', 'cin-crumb');
  crumbs.innerHTML = `${svg('back', 16)}<span>${state.view === 'shows' ? 'Series' : state.view === 'home' ? 'Home' : 'Back'}</span>`;
  crumbs.addEventListener('click', closeShow);
  text.append(crumbs, el('h1', 'cin-hero-title', s.title));
  const meta = el('div', 'cin-hero-meta');
  meta.append(el('span', '', plural(s.seasons.filter((n) => n > 0).length || s.seasons.length, 'season')), el('span', '', plural(s.eps.length, 'episode')));
  if (s.seen) meta.append(el('span', '', `${s.seen} of ${s.eps.length} watched`));
  text.append(meta);
  const actions = el('div', 'cin-hero-actions');
  if (s.next) {
    const play = el('button', 'cin-btn light big');
    const resuming = inProgress(s.next);
    play.innerHTML = `${svg('play', 22)}<span>${resuming ? 'Resume' : s.seen || s.next.watchedAt ? 'Play' : 'Start watching'} · ${epCode(s.next)}</span>`;
    play.title = s.next.epTitle;
    play.addEventListener('click', () => openPlayer(s.next.id, { fromList: true }));
    actions.append(play);
    if (resuming) {
      const again = el('button', 'cin-btn glass big');
      again.innerHTML = `${svg('restart', 20)}<span>From the beginning</span>`;
      again.addEventListener('click', () => openPlayer(s.next.id, { fromList: true, restart: true }));
      actions.append(again);
    }
  }
  const remove = el('button', 'cin-btn glass big icon-only');
  remove.title = 'Remove this series from Cinema (its files stay on your Mac)';
  remove.innerHTML = svg('trash', 20);
  remove.addEventListener('click', async () => {
    if (!remove.classList.contains('confirm')) {
      remove.classList.add('confirm');
      remove.innerHTML = `${svg('trash', 20)}<span>Remove from Cinema?</span>`;
      setTimeout(() => {
        if (!remove.isConnected) return;
        remove.classList.remove('confirm');
        remove.innerHTML = svg('trash', 20);
      }, 4000);
      return;
    }
    await nova.call('cinema:show-remove', { id: s.id });
    toast(`Removed “${s.title}” (its files are still on your Mac)`);
    state.show = null;
    await load();
  });
  actions.append(remove);
  text.append(actions);
  if (s.next) {
    const up = el('div', 'cin-show-next');
    up.append(el('span', 'cin-show-next-label', inProgress(s.next) ? 'You’re watching' : 'Up next'), el('span', '', `${epCode(s.next)} · ${s.next.epTitle}`));
    text.append(up);
  }
  head.append(back, text);

  // Seasons, then that season's episodes.
  const body = el('div', 'cin-show-body');
  body.append(
    seasonPills(s.seasons, state.season, (n) => {
      state.season = n;
      renderShow();
    }, s.eps),
  );
  const list = el('div', 'cin-eps');
  s.eps
    .filter((e) => e.season === state.season)
    .forEach((e, i) => {
      const r = episodeRow(e);
      r.style.animationDelay = `${Math.min(i, 12) * 25}ms`;
      list.append(r);
    });
  body.append(list);
  page.append(head, body);
}

// --- Loading and adding ----------------------------------------------------------

async function load() {
  const data = await nova.call('cinema:list');
  state.items = data.items;
  state.shows = data.shows || [];
  state.config = data.config;
  render();
  makePosters();
  return data;
}

async function pick(folder) {
  closeAddMenu();
  const added = await nova.call('cinema:pick', { folder });
  if (!added.length) return;
  await load();
  // A series' folder added as a folder of videos becomes a show.
  const showId = added.find(isEpisode)?.showId;
  if (showId) {
    toast(`Added the series “${added.find(isEpisode).showTitle}”`);
    return openShow(showId);
  }
  toast(added.length === 1 ? `Added “${added[0].title}”` : `Added ${added.length} videos`);
  setView('movies');
}

async function pickShow() {
  closeAddMenu();
  try {
    const show = await nova.call('cinema:pick-show');
    if (!show) return;
    toast(`Added “${show.title}”: ${plural(show.count, 'episode')}`);
    await load();
    setView('shows');
    openShow(show.id);
  } catch (err) {
    toast((err.message || '').replace(/^.*Error: /, '') || 'That folder can’t be added');
  }
}

// The Add button's menu.
function closeAddMenu() {
  $('add-menu').hidden = true;
  $('add').classList.remove('on');
}
$('add').addEventListener('click', (e) => {
  e.stopPropagation();
  const m = $('add-menu');
  if (!m.hidden) return closeAddMenu();
  const r = $('add').getBoundingClientRect();
  m.style.top = `${r.bottom + 8}px`;
  m.style.right = `${innerWidth - r.right}px`;
  m.hidden = false;
  $('add').classList.add('on');
});
document.addEventListener('mousedown', (e) => {
  if (!$('add-menu').hidden && !$('add-menu').contains(e.target) && !$('add').contains(e.target)) closeAddMenu();
});
$('add-show').addEventListener('click', pickShow);
$('add-files').addEventListener('click', () => pick(false));
$('add-folder').addEventListener('click', () => pick(true));

// Search your library.
$('search').addEventListener('input', () => {
  state.query = $('search').value.trim();
  if (state.query) state.show = null;
  render();
});
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('search').value = '';
    state.query = '';
    $('search').blur();
    render();
  }
});

$('link-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('link').value.trim();
  if (!text) return;
  try {
    const item = await nova.call('cinema:link', { url: text });
    $('link').value = '';
    $('link').blur();
    await load();
    openPlayer(item.id, { fromList: true });
  } catch (err) {
    toast((err.message || '').replace(/^.*Error: /, '') || 'That link can’t be played');
  }
});

// The top bar turns solid once you scroll past the hero.
$('home').addEventListener('scroll', () => $('top').classList.toggle('solid', $('home').scrollTop > 40));

// After a new poster: the page again, without its cards' entrance.
let softTimer = null;
function softRender() {
  if (softTimer) return;
  softTimer = setTimeout(() => {
    softTimer = null;
    if (state.current || $('home').hidden) return;
    const strips = [...document.querySelectorAll('.cin-strip')].map((x) => x.scrollLeft);
    render(true);
    document.querySelectorAll('.cin-strip').forEach((x, i) => (x.scrollLeft = strips[i] || 0));
  }, 1200);
}

// Posters for your own videos: a frame from about a sixth of the way in.
let postering = false;
async function makePosters() {
  if (postering) return;
  postering = true;
  try {
    for (const item of state.items) {
      if ((item.kind !== 'file' && item.kind !== 'web') || item.poster || item.missing || item.error || item.noPoster) continue;
      const result = await posterFor(item);
      item.noPoster = true;
      if (result) {
        const saved = await nova.call('cinema:poster', { id: item.id, data: result.data });
        await nova.call('cinema:update', { id: item.id, duration: result.duration });
        Object.assign(item, saved, { duration: result.duration });
      }
      if (!$('home').hidden) softRender();
    }
  } finally {
    postering = false;
  }
}

function posterFor(item) {
  const v = $('poster-video');
  return new Promise((resolve) => {
    const done = (value) => {
      clearTimeout(timer);
      v.onloadedmetadata = v.onseeked = v.onerror = null;
      v.removeAttribute('src');
      v.load();
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 15000);
    v.onerror = async () => {
      await nova.call('cinema:update', { id: item.id, error: 'This format can’t be played' }).catch(() => {});
      item.error = 'This format can’t be played';
      done(null);
    };
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(v.duration * 0.17 || 0, 300);
    };
    v.onseeked = () => {
      if (!v.videoWidth) return done(null);
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const g = c.getContext('2d');
      const scale = Math.max(640 / v.videoWidth, 360 / v.videoHeight);
      const w = v.videoWidth * scale;
      const h = v.videoHeight * scale;
      g.drawImage(v, (640 - w) / 2, (360 - h) / 2, w, h);
      c.toBlob(async (blob) => done(blob ? { data: new Uint8Array(await blob.arrayBuffer()), duration: v.duration } : null), 'image/jpeg', 0.85);
    };
    v.src = item.src;
  });
}

// Drop videos (or folders) anywhere.
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragenter', (e) => {
  if (!hasFiles(e) || !$('player').hidden) return;
  dragDepth++;
  $('drop').classList.add('show');
});
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('drop').classList.remove('show');
});
document.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
document.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('drop').classList.remove('show');
  const paths = [...e.dataTransfer.files].map((f) => nova.filePath(f)).filter(Boolean);
  if (!paths.length) return;
  const added = await nova.call('cinema:add-paths', { paths });
  await load();
  const ep = added.find(isEpisode);
  if (ep) {
    toast(`Added the series “${ep.showTitle}”`);
    return openShow(ep.showId);
  }
  toast(added.length ? (added.length === 1 ? `Added “${added[0].title}”` : `Added ${added.length} videos`) : 'No videos Cinema can play there');
  if (added.length) setView(added.some(isLocal) ? 'movies' : 'online');
});

// --- The player: one interface for local files and YouTube --------------------

const video = $('video');
const yt = $('yt');

const local = {
  load(item, start) {
    video.hidden = false;
    yt.hidden = true;
    video.replaceChildren();
    for (const [n, s] of (item.subtitles || []).entries()) {
      const track = el('track');
      track.kind = 'subtitles';
      track.label = s.label;
      track.src = s.src;
      track.dataset.n = n;
      video.append(track);
    }
    video.src = item.src;
    video.currentTime = start || 0;
    video.playbackRate = settings.rate;
    video.volume = settings.volume;
    video.muted = settings.muted;
    applySubtitle();
    return video.play().catch(() => {});
  },
  unload() {
    video.pause();
    video.removeAttribute('src');
    video.replaceChildren();
    video.load();
  },
  play: () => video.play().catch(() => {}),
  pause: () => video.pause(),
  get paused() {
    return video.paused;
  },
  get time() {
    return video.currentTime;
  },
  get duration() {
    return video.duration || state.current?.duration || 0;
  },
  seek(t) {
    video.currentTime = Math.max(0, Math.min(t, (video.duration || t) - 0.1));
  },
  get buffered() {
    const d = video.duration;
    if (!d || !video.buffered.length) return 0;
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= video.currentTime + 0.5) {
        if (video.buffered.end(i) >= video.currentTime) return video.buffered.end(i) / d;
      }
    }
    return video.currentTime / d;
  },
  setVolume(v, muted) {
    video.volume = v;
    video.muted = muted;
  },
  setRate(r) {
    video.playbackRate = r;
  },
  get ended() {
    return video.ended;
  },
};

// YouTube's embedded player speaks JSON over postMessage.
const YT_ORIGIN = 'https://www.youtube-nocookie.com';
const ytState = { ready: false, time: 0, at: 0, duration: 0, playing: false, state: -1, loaded: 0, captions: false, listen: null };
const ytSend = (func, args = []) => yt.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), YT_ORIGIN);

const youtube = {
  load(item, start) {
    video.hidden = true;
    yt.hidden = false;
    Object.assign(ytState, { ready: false, time: start || 0, at: performance.now(), duration: item.duration || 0, playing: false, state: -1, loaded: 0 });
    // YouTube's watch page, which the Cinema helper turns into a bare
    // player (its embedded player refuses to play outside a website).
    const params = new URLSearchParams({ v: item.videoId, t: `${Math.floor(start || 0)}s` });
    yt.src = `https://www.youtube.com/watch?${params}`;
    clearInterval(ytState.listen);
    // Keep saying hello until the player answers.
    ytState.listen = setInterval(() => {
      if (ytState.ready) return clearInterval(ytState.listen);
      yt.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_ORIGIN);
    }, 250);
  },
  unload() {
    clearInterval(ytState.listen);
    yt.src = 'about:blank';
    yt.hidden = true;
  },
  play: () => ytSend('playVideo'),
  pause: () => ytSend('pauseVideo'),
  get paused() {
    return !ytState.playing;
  },
  get time() {
    return ytState.playing ? ytState.time + ((performance.now() - ytState.at) / 1000) * settings.rate : ytState.time;
  },
  get duration() {
    return ytState.duration;
  },
  seek(t) {
    ytState.time = Math.max(0, t);
    ytState.at = performance.now();
    ytSend('seekTo', [ytState.time, true]);
  },
  get buffered() {
    return ytState.loaded;
  },
  setVolume(v, muted) {
    ytSend('setVolume', [Math.round(v * 100)]);
    ytSend(muted ? 'mute' : 'unMute');
  },
  setRate(r) {
    ytSend('setPlaybackRate', [r]);
  },
  get ended() {
    return ytState.state === 0;
  },
};

// What the player says (relayed by core-cinema-bridge.js).
window.addEventListener('cinema-yt-message', (e) => {
  let msg;
  try {
    msg = typeof e.detail === 'string' ? JSON.parse(e.detail) : e.detail;
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object') return;
  if (msg.event === 'onReady') {
    ytState.ready = true;
    youtube.setVolume(settings.volume, settings.muted);
    // YouTube turns some videos' captions on by itself.
    ytSend(settings.ytCaptions ? 'loadModule' : 'unloadModule', ['captions']);
    if (settings.rate !== 1) youtube.setRate(settings.rate);
  } else if (msg.event === 'infoDelivery' && msg.info) {
    const i = msg.info;
    if (Number.isFinite(i.currentTime)) {
      ytState.time = i.currentTime;
      ytState.at = performance.now();
    }
    if (i.duration) ytState.duration = i.duration;
    if (Number.isFinite(i.videoLoadedFraction)) ytState.loaded = i.videoLoadedFraction;
    if (Number.isFinite(i.playerState)) ytStateChange(i.playerState);
    if (i.videoData?.title && state.current && state.current.title === 'YouTube video') {
      state.current.title = i.videoData.title;
      $('ptitle').textContent = i.videoData.title;
      $('paused-title').textContent = i.videoData.title;
      $('bar-title').textContent = i.videoData.title;
      nova.call('cinema:update', { id: state.current.id, title: i.videoData.title });
    }
  } else if (msg.event === 'onStateChange') {
    ytStateChange(msg.info);
  } else if (msg.event === 'onError') {
    showError(
      [101, 150, 153].includes(msg.info) ? 'The owner of this video doesn’t allow it to play outside YouTube.' : 'This YouTube video can’t be played right now.',
      true,
    );
  }
});

function ytStateChange(s) {
  if (s === ytState.state) return;
  ytState.state = s;
  ytState.playing = s === 1;
  ytState.at = performance.now();
  $('spinner').hidden = s !== 3;
  if (s === 1) onPlay();
  else if (s === 2) onPause();
  else if (s === 0) onEnded();
}

let media = local;

// --- Settings that follow you from video to video ---------------------------------

const settings = {
  volume: store.get('volume', 1),
  muted: store.get('muted', false),
  rate: 1,
  subtitle: store.get('subtitle', true),
  subSize: store.get('subSize', 'm'),
  ytCaptions: store.get('ytCaptions', false),
  brightness: store.get('brightness', 100),
  contrast: store.get('contrast', 100),
  saturation: store.get('saturation', 100),
  // more picture controls (Hue in degrees, Warmth from cool to warm,
  // Sharpness from none).
  hue: store.get('hue', 0),
  warmth: store.get('warmth', 0),
  sharpness: store.get('sharpness', 0),
  fit: store.get('fit', 'contain'),
  remaining: store.get('remaining', false),
};

function applyPicture() {
  // Warmth tilts red up and blue down (or the other way); Sharpness is an
  // unsharp kernel. Both live in the page's SVG filter (#cin-fx).
  const k = settings.warmth / 50;
  $('cin-fx-warmth').setAttribute('values', `${1 + 0.16 * k} 0 0 0 0  0 ${1 + 0.03 * k} 0 0 0  0 0 ${1 - 0.16 * k} 0 0  0 0 0 1 0`);
  const a = (settings.sharpness / 100) * 1.1;
  $('cin-fx-sharp').setAttribute('kernelMatrix', `0 ${-a} 0 ${-a} ${1 + 4 * a} ${-a} 0 ${-a} 0`);
  const parts = [];
  if (settings.brightness !== 100) parts.push(`brightness(${settings.brightness}%)`);
  if (settings.contrast !== 100) parts.push(`contrast(${settings.contrast}%)`);
  if (settings.saturation !== 100) parts.push(`saturate(${settings.saturation}%)`);
  if (settings.hue) parts.push(`hue-rotate(${settings.hue}deg)`);
  if (settings.warmth || settings.sharpness) parts.push('url(#cin-fx)');
  $('stage').style.filter = parts.join(' ');
  video.style.objectFit = settings.fit;
  // Fill for YouTube: scale the 16:9 player until it covers the window.
  const ratio = innerWidth / innerHeight;
  yt.style.transform = settings.fit === 'cover' ? `scale(${Math.max(ratio / (16 / 9), 16 / 9 / ratio)})` : '';
  const ambientOn = state.config.ambient;
  $('player').classList.toggle('ambient-on', ambientOn);
  document.documentElement.style.setProperty('--sub-size', { s: '2.2vh', m: '3vh', l: '4vh' }[settings.subSize]);
}
addEventListener('resize', applyPicture);

// --- Open and close ---------------------------------------------------------------

let saveTimer = null;
let quieted = false;

async function openPlayer(id, { fromList = false, restart = false, push = true } = {}) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  if (item.missing) return toast('That file was moved or deleted');
  if (state.current) closePlayer({ pop: false, keepFullscreen: true });
  state.current = item;
  media = item.kind === 'youtube' ? youtube : local;
  hideError();
  $('nextup').hidden = true;
  // An episode: its show, then season, number and name; Next goes on
  // through the show, season after season.
  const ep = isEpisode(item);
  if (ep) state.queue = episodesOf(item.showId).map((i) => i.id);
  else if (!state.queue.includes(item.id)) state.queue = [item.id];
  $('ptitle').textContent = mainTitle(item);
  $('psub').textContent = ep ? subTitle(item) : item.kind === 'youtube' ? item.channel || 'YouTube' : item.kind === 'web' ? item.site || '' : '';
  $('bar-title').textContent = ep ? `${mainTitle(item)} · ${epCode(item)}` : item.title;
  $('paused-title').textContent = mainTitle(item);
  $('paused-meta').textContent = [ep ? subTitle(item) : item.kind === 'youtube' ? item.channel || 'YouTube' : '', longDuration(item.duration)].filter(Boolean).join(' · ');
  $('eps').hidden = !ep;
  $('eplist').hidden = true;
  $('player').classList.remove('eplist-open');
  $('player').classList.toggle('youtube', item.kind === 'youtube');
  $('player').classList.remove('paused');
  $('subs').replaceChildren();
  document.title = `${ep ? `${mainTitle(item)} ${epCode(item)}` : item.title} — Cinema`;
  const ambientImg = $('ambient-img');
  ambientImg.hidden = item.kind !== 'youtube';
  if (item.kind === 'youtube') ambientImg.src = `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
  $('ambient').hidden = item.kind === 'youtube';
  setIcon($('next'), 'next');
  $('next').hidden = !nextItem();
  $('pip').hidden = item.kind === 'youtube';
  const start = !restart && inProgress(item) ? item.position : 0;
  $('home').hidden = true;
  $('player').hidden = false;
  $('player').classList.remove('enter');
  void $('player').offsetWidth;
  $('player').classList.add('enter');
  applyPicture();
  updateTime();
  showControls();
  if (push && location.hash !== `#play=${id}`) history.pushState({ play: id }, '', `#play=${id}`);
  quieted = false;
  if (fromList && state.config.fullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  $('spinner').hidden = false;
  media.load(item, start);
  if (start) showResume(start);
  clearInterval(saveTimer);
  saveTimer = setInterval(saveProgress, 5000);
}

function closePlayer({ pop = true, keepFullscreen = false } = {}) {
  if (!state.current) return;
  saveProgress();
  clearInterval(saveTimer);
  media.unload();
  // Back on a series' page: the season of the episode you watched.
  if (isEpisode(state.current) && state.show === state.current.showId) state.season = state.current.season;
  state.current = null;
  closeMenu();
  $('player').hidden = true;
  $('home').hidden = false;
  $('resume').hidden = true;
  $('nextup').hidden = true;
  clearInterval(nextTimer);
  document.title = 'Cinema';
  if (!keepFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (pop && location.hash.startsWith('#play=')) history.pushState(null, '', location.href.split('#')[0]);
  load();
}

// Back and forward, and videos sent here from the toolbar or a link menu.
async function followHash() {
  const m = /^#play=(\w+)/.exec(location.hash);
  if (m && m[1] !== state.current?.id) {
    if (!state.items.some((i) => i.id === m[1])) await load();
    openPlayer(m[1], { push: false });
  } else if (!m && state.current) closePlayer({ pop: false });
}
addEventListener('popstate', followHash);
addEventListener('hashchange', followHash);

function saveProgress() {
  const item = state.current;
  if (!item) return;
  const t = media.time;
  const d = media.duration;
  if (!d && !t) return;
  const done = d && t > d * 0.96;
  item.position = done ? 0 : t;
  if (d) item.duration = d;
  if (done) item.finished = true;
  item.watchedAt = Date.now();
  nova.call('cinema:update', { id: item.id, position: item.position, duration: d || undefined, watched: true, ...(done ? { finished: true } : {}) }).catch(() => {});
}

function nextItem() {
  if (!state.current) return null;
  const i = state.queue.indexOf(state.current.id);
  if (i < 0) return null;
  // The next one that can actually play.
  for (const nextId of state.queue.slice(i + 1)) {
    const x = state.items.find((item) => item.id === nextId);
    if (x && !x.missing && !x.error) return x;
  }
  return null;
}

// --- Playing ------------------------------------------------------------------

function onPlay() {
  showPaused(false);
  $('spinner').hidden = true;
  setIcon($('play'), 'pause');
  $('play').title = 'Pause (Space)';
  $('player').classList.add('playing');
  scheduleHide();
  if (state.config.quietTabs && !quieted) {
    quieted = true;
    nova.call('cinema:quiet').catch(() => {});
  }
}

// Paused: the picture dims and blurs, and the title comes up. For YouTube
// right away, which also hides YouTube's own paused screen.
let pausedTimer = null;
function showPaused(show) {
  clearTimeout(pausedTimer);
  if (!show) return $('player').classList.remove('paused');
  pausedTimer = setTimeout(
    () => {
      if (state.current && media.paused && !media.ended && $('error').hidden) $('player').classList.add('paused');
    },
    media === youtube ? 150 : 2500,
  );
}

function onPause() {
  setIcon($('play'), 'play');
  $('play').title = 'Play (Space)';
  $('player').classList.remove('playing');
  showPaused(true);
  showControls();
  saveProgress();
}

let nextTimer = null;
function onEnded() {
  saveProgress();
  onPause();
  const next = state.config.autoplayNext ? nextItem() : null;
  if (!next) {
    toast('That’s the end. Back to your library…');
    setTimeout(() => state.current && media.ended && closePlayer(), 2200);
    return;
  }
  const box = $('nextup');
  box.replaceChildren();
  const art = el('div', 'cin-nextup-art');
  if (next.posterURL) {
    const img = el('img');
    img.alt = '';
    img.src = next.posterURL;
    art.append(img);
  }
  let left = 8;
  const label = el('div', 'cin-nextup-label', `Next in ${left}`);
  const text = el('div', 'cin-nextup-text');
  text.append(label, el('div', 'cin-nextup-title', isEpisode(next) ? `${epCode(next)} · ${next.epTitle}` : next.title));
  const buttons = el('div', 'cin-nextup-buttons');
  const now = el('button', 'cin-btn light');
  now.innerHTML = `${svg('play', 16)}<span>Play now</span>`;
  now.addEventListener('click', () => openPlayer(next.id));
  const cancel = el('button', 'cin-btn glass', 'Cancel');
  cancel.addEventListener('click', () => {
    clearInterval(nextTimer);
    box.hidden = true;
  });
  buttons.append(now, cancel);
  text.append(buttons);
  box.append(art, text);
  box.hidden = false;
  clearInterval(nextTimer);
  nextTimer = setInterval(() => {
    left--;
    label.textContent = `Next in ${left}`;
    if (left <= 0) {
      clearInterval(nextTimer);
      openPlayer(next.id);
    }
  }, 1000);
}

video.addEventListener('play', onPlay);
video.addEventListener('pause', () => !video.ended && onPause());
video.addEventListener('ended', onEnded);
video.addEventListener('waiting', () => ($('spinner').hidden = false));
video.addEventListener('playing', () => ($('spinner').hidden = true));
video.addEventListener('canplay', () => ($('spinner').hidden = true));
video.addEventListener('loadedmetadata', () => {
  if (state.current && video.duration && !state.current.duration) nova.call('cinema:update', { id: state.current.id, duration: video.duration });
  updateTime();
});
video.addEventListener('error', () => {
  if (!video.getAttribute('src')) return;
  showError('This video’s format can’t be played here. MP4 (H.264 or HEVC) and WebM work best.');
  if (state.current) nova.call('cinema:update', { id: state.current.id, error: 'This format can’t be played' });
});

function togglePlay() {
  if (!state.current) return;
  if (media.paused) media.play();
  else media.pause();
  flash(media.paused ? 'play' : 'pause');
}

function skip(seconds) {
  if (!state.current) return;
  media.seek(media.time + seconds);
  osd(`${seconds > 0 ? '+' : '−'}${Math.abs(seconds)} s`);
  updateTime();
}

function flash(name) {
  const f = $('flash');
  f.innerHTML = svg(name, 44);
  f.classList.remove('go');
  void f.offsetWidth;
  f.classList.add('go');
}

let osdTimer = null;
function osd(text) {
  const o = $('osd');
  o.textContent = text;
  o.classList.add('show');
  clearTimeout(osdTimer);
  osdTimer = setTimeout(() => o.classList.remove('show'), 900);
}

function showResume(at) {
  const box = $('resume');
  box.replaceChildren();
  box.append(el('span', '', `Resumed at ${clock(at)}`));
  const over = el('button', '', 'Start over');
  over.addEventListener('click', () => {
    media.seek(0);
    box.hidden = true;
  });
  box.append(over);
  box.hidden = false;
  box.classList.remove('leave');
  setTimeout(() => box.classList.add('leave'), 5500);
  setTimeout(() => (box.hidden = true), 6000);
}

function showError(text, youtubeLink = false) {
  const box = $('error');
  box.replaceChildren();
  const icon = el('div', 'cin-error-icon');
  icon.innerHTML = svg('warning', 28);
  box.append(icon, el('p', '', text));
  const actions = el('div', 'cin-hero-actions');
  if (youtubeLink && state.current) {
    const open = el('button', 'cin-btn light');
    open.innerHTML = `${svg('youtube', 18)}<span>Watch on YouTube</span>`;
    const id = state.current.videoId;
    open.addEventListener('click', () => nova.call('navigate', { url: `https://www.youtube.com/watch?v=${id}`, newTab: true }));
    actions.append(open);
  }
  const back = el('button', 'cin-btn glass', 'Back to library');
  back.addEventListener('click', () => closePlayer());
  actions.append(back);
  box.append(actions);
  box.hidden = false;
  $('spinner').hidden = true;
}
function hideError() {
  $('error').hidden = true;
}

// --- Controls -----------------------------------------------------------------

setIcon($('back'), 'back', 26);
setIcon($('play'), 'play');
setIcon($('rew'), 'rew');
setIcon($('ffw'), 'ffw');
setIcon($('cc'), 'cc');
setIcon($('speed'), 'speed');
setIcon($('picture'), 'picture');
setIcon($('pip'), 'pip');
setIcon($('full'), 'full');

function volumeIcon() {
  setIcon($('mute'), settings.muted || settings.volume === 0 ? 'mute' : settings.volume < 0.5 ? 'volumeLow' : 'volume');
  $('volume').value = settings.muted ? 0 : settings.volume;
  $('volume').style.setProperty('--v', `${(settings.muted ? 0 : settings.volume) * 100}%`);
}
function setVolume(v, muted = false) {
  settings.volume = Math.max(0, Math.min(1, v));
  settings.muted = muted || settings.volume === 0;
  store.set('volume', settings.volume);
  store.set('muted', settings.muted);
  media.setVolume(settings.volume, settings.muted);
  volumeIcon();
}
volumeIcon();

$('back').addEventListener('click', () => closePlayer());
$('play').addEventListener('click', togglePlay);
$('rew').addEventListener('click', () => skip(-10));
$('ffw').addEventListener('click', () => skip(10));
$('mute').addEventListener('click', () => setVolume(settings.muted && settings.volume === 0 ? 0.6 : settings.volume, !settings.muted));
$('volume').addEventListener('input', () => setVolume(Number($('volume').value)));
$('time').addEventListener('click', () => {
  settings.remaining = !settings.remaining;
  store.set('remaining', settings.remaining);
  updateTime();
});
$('next').addEventListener('click', () => {
  const next = nextItem();
  if (next) openPlayer(next.id);
});
$('full').addEventListener('click', toggleFullscreen);

// Episodes: a panel beside the picture, to switch episode or season.
setIcon($('eps'), 'list');
let epSeason = 1;
function toggleEpisodes(force) {
  const box = $('eplist');
  const open = force ?? box.hidden;
  if (!open || !state.current || !isEpisode(state.current)) {
    box.hidden = true;
    $('player').classList.remove('eplist-open');
    $('eps').classList.remove('on');
    return;
  }
  closeMenu();
  epSeason = state.current.season;
  fillEpisodes(true);
  box.hidden = false;
  $('player').classList.add('eplist-open');
  $('eps').classList.add('on');
  showControls();
}
function fillEpisodes(scroll = false) {
  const box = $('eplist');
  const item = state.current;
  const eps = episodesOf(item.showId);
  box.replaceChildren();
  const head = el('div', 'cin-eplist-head');
  const titles = el('div', 'cin-eplist-titles');
  titles.append(el('div', 'cin-eplist-kicker', 'Episodes'), el('div', 'cin-eplist-title', mainTitle(item)));
  const close = el('button', 'cin-icon');
  close.title = 'Close (E)';
  close.innerHTML = svg('close', 18);
  close.addEventListener('click', () => toggleEpisodes(false));
  head.append(titles, close);
  box.append(head, seasonPills(seasonsOf(eps), epSeason, (n) => {
    epSeason = n;
    fillEpisodes();
    box.querySelector('.cin-eps').scrollTop = 0;
  }, eps));
  const list = el('div', 'cin-eps');
  for (const e of eps.filter((x) => x.season === epSeason)) list.append(episodeRow(e, { compact: true }));
  box.append(list);
  if (scroll) requestAnimationFrame(() => list.querySelector('.now')?.scrollIntoView({ block: 'center' }));
}
$('eps').addEventListener('click', () => toggleEpisodes());
$('eplist').addEventListener('mousemove', (e) => {
  e.stopPropagation();
  showControls();
});
$('pip').addEventListener('click', async () => {
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await video.requestPictureInPicture();
  } catch {
    toast('Picture in picture isn’t available for this video');
  }
});

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => {});
}
document.addEventListener('fullscreenchange', () => {
  setIcon($('full'), document.fullscreenElement ? 'unfull' : 'full');
  $('full').title = document.fullscreenElement ? 'Exit full screen (F)' : 'Full screen (F)';
  setTimeout(applyPicture, 300);
});

// Click the picture to play or pause; double-click for full screen.
let clickTimer = null;
$('catch').addEventListener('click', () => {
  if (!$('menu').hidden) return closeMenu();
  clearTimeout(clickTimer);
  clickTimer = setTimeout(togglePlay, 220);
});
$('catch').addEventListener('dblclick', () => {
  clearTimeout(clickTimer);
  toggleFullscreen();
});

// Controls fade away while you watch, and come back when you move.
let hideTimer = null;
function showControls() {
  $('player').classList.remove('idle');
  scheduleHide();
}
function scheduleHide() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (!media.paused && $('menu').hidden && $('eplist').hidden && !$('controls').matches(':hover')) $('player').classList.add('idle');
  }, 2600);
}
$('player').addEventListener('mousemove', showControls);
$('player').addEventListener('mouseleave', () => {
  if (!media.paused && $('menu').hidden && $('eplist').hidden) $('player').classList.add('idle');
});

// The timeline: buffered, played, a hover preview with the frame there.
const previewVideo = $('preview-video');
let seeking = false;
let previewWant = null;
let previewBusy = false;

function timelineFraction(e) {
  const r = $('timeline').getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
}
$('timeline').addEventListener('mousemove', (e) => {
  const f = timelineFraction(e);
  const d = media.duration;
  const preview = $('preview');
  const r = $('timeline').getBoundingClientRect();
  $('hover-fill').style.transform = `scaleX(${f})`;
  $('preview-time').textContent = clock(f * d);
  const w = preview.offsetWidth || 120;
  preview.style.left = `${Math.max(w / 2, Math.min(r.width - w / 2, f * r.width))}px`;
  preview.classList.add('show');
  preview.classList.toggle('frames', media === local);
  if (seeking) seekTo(f);
  if (media === local && d) wantPreview(f * d);
});
$('timeline').addEventListener('mouseleave', () => {
  $('preview').classList.remove('show');
  $('hover-fill').style.transform = 'scaleX(0)';
});
$('timeline').addEventListener('mousedown', (e) => {
  seeking = true;
  $('timeline').classList.add('dragging');
  seekTo(timelineFraction(e));
});
addEventListener('mouseup', () => {
  if (!seeking) return;
  seeking = false;
  $('timeline').classList.remove('dragging');
});
addEventListener('mousemove', (e) => {
  if (seeking) seekTo(timelineFraction(e));
});
function seekTo(f) {
  const d = media.duration;
  if (!d) return;
  media.seek(f * d);
  updateTime();
}

function wantPreview(t) {
  previewWant = t;
  if (previewVideo.getAttribute('src') !== state.current.src) {
    previewVideo.src = state.current.src;
  }
  if (!previewBusy) nextPreview();
}
function nextPreview() {
  if (previewWant === null) return;
  previewBusy = true;
  previewVideo.currentTime = previewWant;
  previewWant = null;
}
previewVideo.addEventListener('seeked', () => {
  const c = $('preview-canvas');
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  if (previewVideo.videoWidth) {
    const s = Math.min(c.width / previewVideo.videoWidth, c.height / previewVideo.videoHeight);
    const w = previewVideo.videoWidth * s;
    const h = previewVideo.videoHeight * s;
    g.drawImage(previewVideo, (c.width - w) / 2, (c.height - h) / 2, w, h);
  }
  previewBusy = false;
  nextPreview();
});

function updateTime() {
  const t = media.time;
  const d = media.duration;
  const f = d ? Math.min(1, t / d) : 0;
  $('played').style.transform = `scaleX(${f})`;
  $('knob').style.left = `${f * 100}%`;
  $('buffered').style.transform = `scaleX(${Math.max(f, media.buffered || 0)})`;
  $('time').textContent = settings.remaining && d ? `−${clock(d - t)}` : `${clock(t)} / ${clock(d)}`;
}

// Ambient light: the picture's colors, blurred, spilling around it.
const ambientCanvas = $('ambient');
const ambientCtx = ambientCanvas.getContext('2d', { willReadFrequently: false });
let lastAmbient = 0;

function frame(now) {
  if (state.current) {
    updateTime();
    if (media === local && state.config.ambient && now - lastAmbient > 120 && video.readyState >= 2 && !video.paused) {
      lastAmbient = now;
      ambientCtx.drawImage(video, 0, 0, ambientCanvas.width, ambientCanvas.height);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
video.addEventListener('loadeddata', () => {
  if (state.config.ambient) ambientCtx.drawImage(video, 0, 0, ambientCanvas.width, ambientCanvas.height);
});

// --- Menus: subtitles, speed, picture ------------------------------------------------

let menuFor = null;
function closeMenu() {
  $('menu').hidden = true;
  menuFor = null;
  for (const b of document.querySelectorAll('.cin-bar .cin-icon.on')) b.classList.remove('on');
  scheduleHide();
}
// Rebuilds the open menu in place (after a choice inside it).
function rebuildMenu(build) {
  const m = $('menu');
  m.replaceChildren();
  build(m);
}

function openMenu(button, build) {
  if (menuFor === button) return closeMenu();
  closeMenu();
  menuFor = button;
  button.classList.add('on');
  const m = $('menu');
  m.classList.remove('wide');
  rebuildMenu(build);
  m.hidden = false;
  const r = button.getBoundingClientRect();
  m.style.right = `${Math.max(16, innerWidth - r.right - 10)}px`;
  m.classList.remove('enter');
  void m.offsetWidth;
  m.classList.add('enter');
  showControls();
}

function choice(label, on, onPick) {
  const b = el('button', `cin-choice${on ? ' on' : ''}`);
  b.innerHTML = `<span class="cin-check">${on ? svg('check', 16) : ''}</span>`;
  b.append(el('span', '', label));
  b.addEventListener('click', onPick);
  return b;
}

// Subtitles are drawn by Cinema (not the video), so they can rise above the
// controls when those are showing.
function applySubtitle() {
  const tracks = [...video.textTracks];
  tracks.forEach((t, i) => {
    t.mode = settings.subtitle && i === (settings.subtitleIndex || 0) ? 'hidden' : 'disabled';
    t.oncuechange = () => renderCues(t);
  });
  renderCues(tracks.find((t) => t.mode === 'hidden'));
  $('cc').classList.toggle('lit', media === local ? settings.subtitle && tracks.length > 0 : settings.ytCaptions);
}

function renderCues(track) {
  const box = $('subs');
  box.replaceChildren();
  if (!track || track.mode !== 'hidden' || media !== local) return;
  for (const cue of track.activeCues || []) {
    const line = el('span', 'cin-sub');
    line.append(cue.getCueAsHTML());
    box.append(line);
  }
}

function subtitleMenu(m) {
  m.append(el('div', 'cin-menu-title', 'Subtitles'));
  if (media === youtube) {
    m.append(
      choice('Off', !settings.ytCaptions, () => setYtCaptions(false)),
      choice('On (YouTube captions)', settings.ytCaptions, () => setYtCaptions(true)),
    );
    return;
  }
  const tracks = [...video.textTracks];
  m.append(
    choice('Off', !settings.subtitle || !tracks.length, () => {
      settings.subtitle = false;
      store.set('subtitle', false);
      applySubtitle();
      closeMenu();
    }),
  );
  tracks.forEach((t, i) =>
    m.append(
      choice(t.label || `Track ${i + 1}`, settings.subtitle && (settings.subtitleIndex || 0) === i, () => {
        settings.subtitle = true;
        settings.subtitleIndex = i;
        store.set('subtitle', true);
        applySubtitle();
        closeMenu();
      }),
    ),
  );
  const add = el('button', 'cin-choice add');
  add.innerHTML = `<span class="cin-check">${svg('plus', 16)}</span><span>Add a subtitle file…</span>`;
  add.addEventListener('click', async () => {
    closeMenu();
    const item = await nova.call('cinema:subtitle', { id: state.current.id });
    const t = media.time;
    Object.assign(state.current, item);
    const n = (item.subtitles || []).length - 1;
    if (n >= 0 && !video.querySelector(`track[data-n="${n}"]`)) {
      const track = el('track');
      track.kind = 'subtitles';
      track.label = item.subtitles[n].label;
      track.src = item.subtitles[n].src;
      track.dataset.n = n;
      video.append(track);
      settings.subtitle = true;
      settings.subtitleIndex = n;
      setTimeout(applySubtitle, 50);
      video.currentTime = t;
    }
  });
  m.append(add, el('div', 'cin-menu-title', 'Size'));
  const sizes = el('div', 'cin-seg');
  for (const [k, label] of [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]) {
    const b = el('button', settings.subSize === k ? 'on' : '', label);
    b.addEventListener('click', () => {
      settings.subSize = k;
      store.set('subSize', k);
      applyPicture();
      rebuildMenu(subtitleMenu);
    });
    sizes.append(b);
  }
  m.append(sizes);
}

function setYtCaptions(on) {
  settings.ytCaptions = on;
  store.set('ytCaptions', on);
  ytSend(on ? 'loadModule' : 'unloadModule', ['captions']);
  applySubtitle();
  closeMenu();
}

function speedMenu(m) {
  m.append(el('div', 'cin-menu-title', 'Speed'));
  for (const r of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) {
    m.append(choice(r === 1 ? 'Normal' : `${r}×`, settings.rate === r, () => setRate(r)));
  }
}
function setRate(r) {
  settings.rate = r;
  media.setRate(r);
  $('speed').classList.toggle('lit', r !== 1);
  osd(r === 1 ? 'Normal speed' : `${r}×`);
  closeMenu();
}

function slider(label, key, min, max, unit = '%') {
  const wrap = el('label', 'cin-slider');
  const top = el('div', 'cin-slider-top');
  const shown = () => (unit === '%' ? `${settings[key]}%` : unit === '°' ? `${settings[key]}°` : settings[key] > 0 ? `+${settings[key]}` : `${settings[key]}`);
  const value = el('span', '', shown());
  top.append(el('span', '', label), value);
  const input = el('input');
  input.type = 'range';
  input.min = min;
  input.max = max;
  input.value = settings[key];
  const paint = () => input.style.setProperty('--v', `${((settings[key] - min) / (max - min)) * 100}%`);
  paint();
  input.addEventListener('input', () => {
    settings[key] = Number(input.value);
    value.textContent = shown();
    store.set(key, settings[key]);
    paint();
    applyPicture();
  });
  wrap.append(top, input);
  return wrap;
}

function pictureMenu(m) {
  m.classList.add('wide');
  m.append(el('div', 'cin-menu-title', 'Picture'));
  m.append(
    slider('Brightness', 'brightness', 50, 150),
    slider('Contrast', 'contrast', 50, 150),
    slider('Colour', 'saturation', 0, 200),
    slider('Hue', 'hue', -180, 180, '°'),
    slider('Warmth', 'warmth', -50, 50, ''),
    slider('Sharpness', 'sharpness', 0, 100),
  );
  m.append(el('div', 'cin-menu-title', 'Size'));
  const fit = el('div', 'cin-seg');
  for (const [k, label] of [['contain', 'Fit'], ['cover', 'Fill']]) {
    const b = el('button', settings.fit === k ? 'on' : '', label);
    b.addEventListener('click', () => {
      settings.fit = k;
      store.set('fit', k);
      applyPicture();
      for (const x of fit.children) x.classList.toggle('on', x === b);
    });
    fit.append(b);
  }
  m.append(fit);
  const ambient = choice('Ambient light', state.config.ambient, async () => {
    state.config.ambient = !state.config.ambient;
    await nova.call('plugins:set', { id: 'cinema', key: 'ambient', value: state.config.ambient });
    applyPicture();
    ambient.classList.toggle('on', state.config.ambient);
    ambient.querySelector('.cin-check').innerHTML = state.config.ambient ? svg('check', 16) : '';
  });
  m.append(ambient);
  const reset = el('button', 'cin-reset', 'Reset picture');
  reset.addEventListener('click', () => {
    Object.assign(settings, { brightness: 100, contrast: 100, saturation: 100, hue: 0, warmth: 0, sharpness: 0, fit: 'contain' });
    for (const k of ['brightness', 'contrast', 'saturation', 'hue', 'warmth', 'sharpness', 'fit']) store.set(k, settings[k]);
    applyPicture();
    rebuildMenu(pictureMenu);
  });
  m.append(reset);
}

$('cc').addEventListener('click', () => openMenu($('cc'), subtitleMenu));
$('speed').addEventListener('click', () => openMenu($('speed'), speedMenu));
$('picture').addEventListener('click', () => openMenu($('picture'), pictureMenu));
$('menu').addEventListener('mousemove', (e) => e.stopPropagation());

// --- Keyboard -----------------------------------------------------------------

const KEYS = [
  ['Space / K', 'Play or pause'],
  ['← / →', 'Back or forward 5 seconds'],
  ['J / L', 'Back or forward 10 seconds'],
  ['↑ / ↓', 'Volume'],
  ['M', 'Mute'],
  ['F', 'Full screen'],
  ['C', 'Subtitles'],
  ['N', 'Next video or episode'],
  ['E', 'Episodes (a series)'],
  ['< / >', 'Slower or faster'],
  ['0 – 9', 'Jump to 0% – 90%'],
  ['Esc', 'Back to your library'],
];
function toggleKeys() {
  const box = $('keys');
  if (!box.hidden) {
    box.hidden = true;
    return;
  }
  box.replaceChildren(el('h3', '', 'Keyboard shortcuts'));
  for (const [k, what] of KEYS) {
    const r = el('div', 'cin-key');
    r.append(el('kbd', '', k), el('span', '', what));
    box.append(r);
  }
  box.hidden = false;
}

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!state.current) {
    if (e.key === '/' && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      (state.view === 'online' && !$('link-form').hidden ? $('link') : $('search')).focus();
    } else if (e.key === 'Escape' && state.show && !(e.target instanceof HTMLInputElement)) closeShow();
    return;
  }
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  const k = e.key;
  let handled = true;
  if (k === ' ' || k === 'k' || k === 'K') togglePlay();
  else if (k === 'ArrowLeft') skip(-5);
  else if (k === 'ArrowRight') skip(5);
  else if (k === 'j' || k === 'J') skip(-10);
  else if (k === 'l' || k === 'L') skip(10);
  else if (k === 'ArrowUp') {
    setVolume(settings.volume + 0.05);
    osd(`Volume ${Math.round(settings.volume * 100)}%`);
  } else if (k === 'ArrowDown') {
    setVolume(settings.volume - 0.05);
    osd(`Volume ${Math.round(settings.volume * 100)}%`);
  } else if (k === 'm' || k === 'M') {
    $('mute').click();
    osd(settings.muted ? 'Muted' : `Volume ${Math.round(settings.volume * 100)}%`);
  } else if (k === 'f' || k === 'F') toggleFullscreen();
  else if (k === 'c' || k === 'C') {
    if (media === youtube) setYtCaptions(!settings.ytCaptions);
    else if (video.textTracks.length) {
      settings.subtitle = !settings.subtitle;
      store.set('subtitle', settings.subtitle);
      applySubtitle();
      osd(settings.subtitle ? 'Subtitles on' : 'Subtitles off');
    } else osd('No subtitles');
  } else if (k === 'n' || k === 'N') $('next').click();
  else if ((k === 'e' || k === 'E') && !$('eps').hidden) toggleEpisodes();
  else if (k === '<' || k === ',') setRate(Math.max(0.25, Math.round((settings.rate - 0.25) * 100) / 100));
  else if (k === '>' || k === '.') setRate(Math.min(3, Math.round((settings.rate + 0.25) * 100) / 100));
  else if (k === '?') toggleKeys();
  else if (/^[0-9]$/.test(k)) seekTo(Number(k) / 10);
  else if (k === 'Escape') {
    if (!$('keys').hidden) $('keys').hidden = true;
    else if (!$('menu').hidden) closeMenu();
    else if (!$('eplist').hidden) toggleEpisodes(false);
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else closePlayer();
  } else handled = false;
  if (handled) {
    e.preventDefault();
    showControls();
  }
});

addEventListener('beforeunload', saveProgress);

// --- the views, and the theme colour ---------------------------------------

setView(state.view);

const THEMES = [
  ['ocean', 'Ocean', '#3d8bff'],
  ['violet', 'Violet', '#7c5cff'],
  ['mint', 'Mint', '#16c2a3'],
  ['rose', 'Rose', '#ff4d6d'],
  ['amber', 'Amber', '#ff9f1c'],
  ['classic', 'Classic', '#e50914'],
  ['silver', 'Silver', '#c9d1e6'],
];
setIcon($('theme-btn'), 'palette', 18);
const customColor = () => `hsl(${store.get('themeHue', 215)} 90% ${store.get('themeLight', 60)}%)`;
function themeColor() {
  const id = store.get('theme', 'ocean');
  if (id === 'custom') return customColor();
  return (THEMES.find((t) => t[0] === id) || THEMES[0])[2];
}
function applyTheme() {
  const color = themeColor();
  const root = document.documentElement;
  root.style.setProperty('--accent', color);
  // Text on the colour: dark on a light one (Silver), white otherwise.
  const probe = el('i');
  probe.style.color = color;
  document.body.append(probe);
  const m = /(\d+)[, ]+(\d+)[, ]+(\d+)/.exec(getComputedStyle(probe).color);
  probe.remove();
  const light = m && (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255 > 0.62;
  root.style.setProperty('--on-accent', light ? '#0b1020' : '#ffffff');
  const id = store.get('theme', 'ocean');
  for (const b of $('theme-grid').children) b.classList.toggle('on', b.dataset.id === id);
  $('theme-custom').hidden = id !== 'custom';
}
for (const [id, label, color] of [...THEMES, ['custom', 'Custom', '']]) {
  const b = el('button', 'cin-swatch');
  b.type = 'button';
  b.dataset.id = id;
  const dot = el('i');
  dot.style.background = id === 'custom' ? 'conic-gradient(#ff4d4d, #ffb020, #3ecf6e, #2fb4ff, #6b5cff, #ff4d4d)' : color;
  b.append(dot, el('span', '', label));
  b.addEventListener('click', () => {
    store.set('theme', id);
    applyTheme();
  });
  $('theme-grid').append(b);
}
$('theme-hue').value = store.get('themeHue', 215);
$('theme-light').value = store.get('themeLight', 60);
for (const [input, key] of [[$('theme-hue'), 'themeHue'], [$('theme-light'), 'themeLight']]) {
  input.addEventListener('input', () => {
    store.set(key, Number(input.value));
    applyTheme();
  });
}
$('theme-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  $('theme').hidden = !$('theme').hidden;
});
document.addEventListener('mousedown', (e) => {
  if (!$('theme').hidden && !$('theme').contains(e.target) && e.target !== $('theme-btn') && !$('theme-btn').contains(e.target)) $('theme').hidden = true;
});
applyTheme();

// --- Start --------------------------------------------------------------------

load().then(() => {
  const m = /^#play=(\w+)/.exec(location.hash);
  if (m) openPlayer(m[1], { push: false });
});
nova.on((name) => {
  if (name === 'cinema' && !state.current) load();
});
