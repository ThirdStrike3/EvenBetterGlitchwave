/*
 * EvenBetterGlitchwave - Hover preview
 *
 * Rest the mouse on a link to a game anywhere on Glitchwave and a small card
 * shows its cover, year, average rating, number of ratings, genres and
 * platforms.
 *
 * The card is filled from the JSON-LD block Glitchwave puts on every game
 * page, so it needs that page: one same-site request per game. To stay
 * polite (Glitchwave rate-limits automated traffic):
 *   - nothing is fetched until the mouse has rested on the link for a while
 *     (delayMs), so sweeping across a chart costs nothing;
 *   - one request at a time, never more than maxPerMinute in a minute;
 *   - every result is cached for the rest of the browser session.
 */

(async () => {
  'use strict';

  if (window.__ebgwHoverPreview) return;
  window.__ebgwHoverPreview = true;

  // No hover on touch screens.
  if (window.matchMedia?.('(hover: none)').matches) return;

  const S = await window.EBGW.start('hover-preview');
  if (!S) return;

  const GAME_PATH = /^\/game\/[^/]+\/?$/;
  const CACHE_PREFIX = 'ebgw-hp:';
  const CARD_ID = 'ebgw-hover-card';
  const MAX_PLATFORMS = 4;

  const memory = new Map();   // path -> data | null
  const inflight = new Map(); // path -> Promise
  const recent = [];          // request times, for the per-minute cap
  let queue = Promise.resolve();

  /* ---- data ---- */

  const normPath = p => (p.endsWith('/') ? p : p + '/');

  function cached(path) {
    if (memory.has(path)) return memory.get(path);
    try {
      const raw = sessionStorage.getItem(CACHE_PREFIX + path);
      if (raw != null) {
        const v = JSON.parse(raw);
        memory.set(path, v);
        return v;
      }
    } catch { /* storage full or blocked */ }
    return undefined;
  }

  function remember(path, data) {
    memory.set(path, data);
    // A page with no data may have been a block/consent page: don't keep
    // that past this page view.
    if (!data) return;
    try { sessionStorage.setItem(CACHE_PREFIX + path, JSON.stringify(data)); } catch { /* ignore */ }
  }

  function underCap() {
    const now = Date.now();
    while (recent.length && now - recent[0] > 60000) recent.shift();
    return recent.length < S.maxPerMinute;
  }

  function parse(html) {
    const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html))) {
      try {
        const d = JSON.parse(m[1]);
        if (d && d['@type'] === 'VideoGame') {
          return {
            name: String(d.name || ''),
            image: typeof d.image === 'string' ? d.image : '',
            year: String(d.datePublished || '').slice(0, 4),
            rating: Number(d.aggregateRating?.ratingValue) || 0,
            count: Number(d.aggregateRating?.ratingCount) || 0,
            genres: Array.isArray(d.genre) ? d.genre.map(String) : [],
            platforms: Array.isArray(d.gamePlatform) ? d.gamePlatform.map(String) : []
          };
        }
      } catch { /* malformed block */ }
    }
    return null;
  }

  // Resolves to data, null (page has no preview data) or throws.
  function load(path) {
    const hit = cached(path);
    if (hit !== undefined) return Promise.resolve(hit);
    if (inflight.has(path)) return inflight.get(path);
    if (!underCap()) return Promise.reject(new Error('limit'));

    recent.push(Date.now());
    const p = (queue = queue.catch(() => {}).then(async () => {
      const res = await fetch(path, { credentials: 'same-origin', headers: { Accept: 'text/html' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = parse(await res.text());
      remember(path, data);
      return data;
    }));
    inflight.set(path, p);
    p.finally(() => inflight.delete(path)).catch(() => {});
    return p;
  }

  /* ---- card ---- */

  const style = document.createElement('style');
  style.textContent = `
    #${CARD_ID} { position: fixed; z-index: 2147482000; display: none; gap: 10px;
      width: 330px; max-width: calc(100vw - 16px); box-sizing: border-box; padding: 10px;
      font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
      color: #222; background: #fff; border: 1px solid #ccc; border-radius: 6px;
      box-shadow: 0 6px 20px rgba(0,0,0,.2); pointer-events: none; }
    #${CARD_ID}.show { display: flex; }
    html.theme_night #${CARD_ID} { color: #ddd; background: #1e1e1e; border-color: #444; }
    #${CARD_ID} img { width: 84px; height: 84px; object-fit: cover; border-radius: 3px; flex: none;
      background: rgba(128,128,128,.15); }
    #${CARD_ID} .t { font-weight: 700; font-size: 14px; margin-bottom: 2px; }
    #${CARD_ID} .y { font-weight: 400; opacity: .65; }
    #${CARD_ID} .r { margin-bottom: 4px; }
    #${CARD_ID} .r b { font-size: 15px; }
    #${CARD_ID} .g, #${CARD_ID} .p { font-size: 12px; opacity: .85; }
    #${CARD_ID} .p { opacity: .6; margin-top: 3px; }
    #${CARD_ID} .msg { opacity: .7; }
  `;
  document.head.appendChild(style);

  const card = document.createElement('div');
  card.id = CARD_ID;
  card.setAttribute('role', 'tooltip');
  document.body.appendChild(card);

  const div = (cls, text) => {
    const d = document.createElement('div');
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  };

  function fill(data) {
    card.textContent = '';
    if (data.image) {
      const img = document.createElement('img');
      img.src = data.image;
      img.alt = '';
      card.appendChild(img);
    }
    const body = div('');
    const title = div('t', data.name);
    if (data.year) {
      const y = document.createElement('span');
      y.className = 'y';
      y.textContent = ` (${data.year})`;
      title.appendChild(y);
    }
    body.appendChild(title);

    const r = div('r');
    if (data.count) {
      const b = document.createElement('b');
      b.textContent = data.rating.toFixed(2);
      r.append(b, ` / 5 · ${data.count.toLocaleString()} rating${data.count === 1 ? '' : 's'}`);
    } else {
      r.textContent = 'No ratings yet';
    }
    body.appendChild(r);

    if (data.genres.length) {
      const g = data.genres.slice(0, S.maxGenres);
      body.appendChild(div('g', g.join(', ') + (data.genres.length > g.length ? ', …' : '')));
    }
    if (data.platforms.length) {
      const pl = data.platforms.slice(0, MAX_PLATFORMS);
      const more = data.platforms.length - pl.length;
      body.appendChild(div('p', pl.join(', ') + (more > 0 ? ` +${more}` : '')));
    }
    card.appendChild(body);
  }

  function message(text) {
    card.textContent = '';
    card.appendChild(div('msg', text));
  }

  function place(anchor) {
    const r = anchor.getBoundingClientRect();
    const w = card.offsetWidth, h = card.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    let left = Math.min(Math.max(8, r.left), vw - w - 8);
    let top = r.bottom + 8;
    if (top + h > vh - 8 && r.top - h - 8 >= 8) top = r.top - h - 8;
    card.style.left = `${Math.max(8, left)}px`;
    card.style.top = `${Math.max(8, top)}px`;
  }

  /* ---- hover handling ---- */

  let current = null; // the link under the mouse
  let timer = null;

  function hide() {
    clearTimeout(timer);
    timer = null;
    current = null;
    card.classList.remove('show');
  }

  function show(anchor) {
    card.classList.add('show');
    place(anchor);
  }

  function gamePathOf(a) {
    let url;
    try { url = new URL(a.href, location.href); } catch { return null; }
    if (url.host !== location.host || !GAME_PATH.test(url.pathname)) return null;
    const path = normPath(url.pathname);
    // A link to the page you're already on tells you nothing.
    return path === normPath(location.pathname) ? null : path;
  }

  function start(a, path) {
    const hit = cached(path);
    if (hit) { fill(hit); show(a); return; }
    if (hit === null) return; // known: no preview for this page

    message('Loading…');
    show(a);
    load(path).then(
      data => {
        if (current !== a) return;
        if (data) { fill(data); show(a); } else hide();
      },
      err => {
        if (current !== a) return;
        message(err.message === 'limit'
          ? 'Preview limit reached - try again in a minute.'
          : 'Preview unavailable.');
        show(a);
      }
    );
  }

  document.addEventListener('mouseover', e => {
    const a = e.target.closest?.('a[href]');
    if (!a || a === current) return;
    hide();
    const path = gamePathOf(a);
    if (!path) return;
    current = a;
    timer = setTimeout(() => {
      timer = null;
      if (current === a && a.isConnected) start(a, path);
    }, S.delayMs);
  });

  document.addEventListener('mouseout', e => {
    if (!current) return;
    const to = e.relatedTarget;
    if (to && current.contains(to)) return;
    if (e.target === current || current.contains(e.target)) hide();
  });

  window.addEventListener('scroll', hide, { passive: true, capture: true });
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
})();
