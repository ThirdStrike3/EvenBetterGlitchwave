/*
 * EvenBetterGlitchwave - Load all pages + instant sort/filter
 *
 * Glitchwave genre pages: merge every page of the game list into one list,
 * then filter and sort it instantly in the browser instead of round-tripping
 * to the server for each change.
 *
 * Ported from the userscript "Glitchwave: Load All Pages + Instant
 * Sort/Filter" 1.0.0 by Adam Whiteley. MIT licence.
 */

(async () => {
  'use strict';

  // Settings, on/off and the duplicate-copy check: see ebgw-common.js.
  const S = await window.EBGW.start('genre-load-all');
  if (!S) return;

  /* ------------------------------------------------------------------ *
   * Options (all but AUTO_LOAD_ALL are set on the extension's options page;
   * that one is the "auto" checkbox in the toolbar)
   * ------------------------------------------------------------------ */

  // Fetch every remaining page as soon as a genre page opens. Off by default:
  // a large genre is a lot of requests to fire without being asked. The
  // toolbar has a checkbox that turns this on and remembers the choice.
  const AUTO_LOAD_ALL = false;

  // Politeness gap between page fetches.
  const REQUEST_DELAY_MS = S.requestDelayMs;

  // Once every page is merged, take over Glitchwave's own Average / Ratings /
  // Reviews / Title / Release date headers so clicking one sorts in place,
  // rather than reloading the page and throwing away the merged list. Until
  // then the headers keep their normal server-side sort, which covers the
  // whole genre rather than just the page in front of you.
  const INTERCEPT_SITE_SORT = S.interceptSiteSort;

  // Once every page is merged, stop the pager arrows from navigating away -
  // there is nowhere left to go, and leaving would lose the merged list.
  const INTERCEPT_PAGE_NAV = S.interceptPageNav;

  const STORE_KEY = 'gwlist.settings.v1';

  /* ------------------------------------------------------------------ *
   * Page guard
   * ------------------------------------------------------------------ */

  // /games/genre/<slug>/        -> page 1
  // /games/genre/<slug>/<n>/    -> page n
  // The genre index (/games/genre/) has no slug and is deliberately skipped.
  const PATH = location.pathname.match(/^\/games\/genre\/([^/]+)\/(?:(\d+)\/?)?$/);
  if (!PATH) return;

  if (window.__gwListLoaded) return;
  window.__gwListLoaded = true;

  const SLUG = PATH[1];
  const CURRENT_PAGE = Number(PATH[2] || 1);
  const BASE_PATH = `/games/genre/${SLUG}`;

  const LIST = document.getElementById('page_discography_itemlist_game');
  const ITEMS = document.getElementById('page_discography_items_game');
  if (!LIST || !ITEMS) return;

  const NAVS = [...document.querySelectorAll('nav.nav_component_page_discography_nav_game')];
  const NUM_PAGES = Math.max(1, Number(NAVS[0]?.dataset.numPages) || 1);
  const NUM_ITEMS = Number(NAVS[0]?.dataset.numItems) || null;

  /* ------------------------------------------------------------------ *
   * Small helpers
   * ------------------------------------------------------------------ */

  const clean = v => String(v ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  const delay = ms => new Promise(r => setTimeout(r, ms));

  function num(v) {
    const s = clean(v).replace(/,/g, '');
    if (!s) return null;
    const n = parseFloat(s.replace(/[^\d.\-]/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  const fold = s =>
    clean(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null) continue;
        if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
      }
    }
    for (const c of [].concat(children || [])) {
      if (c == null || c === false) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function debounce(fn, ms) {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  }

  const store = {
    read() {
      try {
        return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
      } catch {
        return {};
      }
    },
    write(obj) {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(obj));
      } catch {
        /* storage blocked - the choice just won't survive a reload */
      }
    }
  };

  /* ------------------------------------------------------------------ *
   * Dates
   *
   * Glitchwave puts the full date in data-tiptip on .page_discography_date,
   * in one of three shapes: "09 jul 1981", "sep 1980", "1983".
   * ------------------------------------------------------------------ */

  const MONTHS = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };

  // -> { y, m, d, precision, ts }; precision 3 = day, 2 = month, 1 = year, 0 = none
  function parseDate(raw) {
    const text = clean(raw).toLowerCase();
    if (!text) return { y: null, m: null, d: null, precision: 0, ts: null };

    const yearMatch = text.match(/\b(\d{4})\b/);
    if (!yearMatch) return { y: null, m: null, d: null, precision: 0, ts: null };
    const y = Number(yearMatch[1]);

    const monthMatch = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
    const m = monthMatch ? MONTHS[monthMatch[1]] : null;

    const dayMatch = text.match(/^(\d{1,2})\s+[a-z]/);
    const d = dayMatch ? Number(dayMatch[1]) : null;

    const precision = d != null && m != null ? 3 : m != null ? 2 : 1;
    return { y, m, d, precision, ts: Date.UTC(y, m ?? 0, d ?? 1) };
  }

  /* ------------------------------------------------------------------ *
   * Model
   * ------------------------------------------------------------------ */

  const model = [];
  const loadedPages = new Set([CURRENT_PAGE]);
  const seenIds = new Set();

  function rowsInDom() {
    return [...LIST.querySelectorAll(':scope > li.page_discography_line')];
  }

  // Rows per page never come close to this, so page * PAGE_STRIDE + position
  // gives the order the site itself serves them in, whichever page was opened
  // first and whatever order the others were fetched in.
  const PAGE_STRIDE = 100000;

  function buildRow(li, page, pos) {
    const gameId = (li.id.match(/_(\d+)$/) || [])[1] || li.id;

    const dateNode = li.querySelector('.page_discography_date');
    const rawDate =
      clean(dateNode?.getAttribute('data-tiptip')) ||
      clean(li.querySelector('.page_discography_date_full')?.textContent) ||
      clean(li.querySelector('.page_discography_date_year')?.textContent);

    const link = li.querySelector('.page_discography_line_1 a.game') || li.querySelector('a.game');
    const title = clean(link?.textContent);
    const original = clean(li.querySelector('.object_loc_original_text')?.textContent).replace(/^\[|\]$/g, '');
    const genres = [...li.querySelectorAll('.page_discography_line_genre')].map(g => clean(g.textContent));

    const dp = parseDate(rawDate);

    return {
      li,
      page,
      gameId,
      order: page * PAGE_STRIDE + pos, // the order the site serves things in
      title,
      original,
      url: link ? new URL(link.getAttribute('href'), location.origin).href : '',
      recommended: !!li.querySelector('.page_discography_line_1.recommended'),
      rawDate,
      dp,
      avg: num(li.querySelector('.page_discography_average .rating_number')?.textContent),
      ratings: num(li.querySelector('.page_discography_ratings')?.textContent) ?? 0,
      reviews: num(li.querySelector('.page_discography_reviews')?.textContent) ?? 0,
      genres,
      haystack: fold([title, original, genres.join(' '), rawDate].join(' | '))
    };
  }

  // Rows fetched from another page never get Glitchwave's lazy background
  // loader run over them, so paint their cover straight from the attribute.
  function paintCover(li) {
    const holder = li.querySelector('.delayed_background_img[data-delayloadurl]');
    if (holder && !holder.style.backgroundImage) {
      holder.style.backgroundImage = holder.dataset.delayloadurl;
    }
  }

  function ingest(lis, page, { painted = false } = {}) {
    lis.forEach((li, pos) => {
      const id = li.id || '';
      if (id && seenIds.has(id)) return;
      if (id) seenIds.add(id);
      if (painted) paintCover(li);
      model.push(buildRow(li, page, pos));
    });
  }

  ingest(rowsInDom(), CURRENT_PAGE);
  if (!model.length) return;

  /* ------------------------------------------------------------------ *
   * Filters + sorting
   * ------------------------------------------------------------------ */

  const settings = Object.assign({ autoLoad: AUTO_LOAD_ALL, sort: 'site:asc' }, store.read());
  const saveSettings = () => store.write(settings);

  const filters = {
    q: '',
    yMin: null,
    yMax: null,
    minRatings: null,
    minAvg: null,
    recommendedOnly: false,
    sortKey: 'site',
    sortDir: 'asc'
  };

  {
    const [k, d] = String(settings.sort || 'site:asc').split(':');
    filters.sortKey = k || 'site';
    filters.sortDir = d === 'desc' ? 'desc' : 'asc';
  }

  const DEFAULT_DIR = {
    site: 'asc', date: 'asc', title: 'asc',
    avg: 'desc', ratings: 'desc', reviews: 'desc'
  };

  const TEXT_KEYS = new Set(['title']);

  function sortValue(row, key) {
    switch (key) {
      case 'date': return row.dp.ts;
      case 'title': return row.title;
      case 'avg': return row.avg;
      case 'ratings': return row.ratings;
      case 'reviews': return row.reviews;
      case 'site':
      default: return row.order;
    }
  }

  function compare(a, b) {
    const dir = filters.sortDir === 'desc' ? -1 : 1;
    const va = sortValue(a, filters.sortKey);
    const vb = sortValue(b, filters.sortKey);

    const emptyA = va == null || va === '';
    const emptyB = vb == null || vb === '';
    if (emptyA && emptyB) return a.order - b.order;
    if (emptyA) return 1;  // blanks last, whichever way the sort runs
    if (emptyB) return -1;

    const r = TEXT_KEYS.has(filters.sortKey)
      ? String(va).localeCompare(String(vb), undefined, { sensitivity: 'base' })
      : va - vb;

    return r * dir || a.order - b.order;
  }

  function matches(row) {
    if (filters.q) {
      const terms = fold(filters.q).split(/\s+/).filter(Boolean);
      if (!terms.every(t => row.haystack.includes(t))) return false;
    }
    if (filters.yMin != null && (row.dp.y == null || row.dp.y < filters.yMin)) return false;
    if (filters.yMax != null && (row.dp.y == null || row.dp.y > filters.yMax)) return false;
    if (filters.minRatings != null && row.ratings < filters.minRatings) return false;
    if (filters.minAvg != null && (row.avg == null || row.avg < filters.minAvg)) return false;
    if (filters.recommendedOnly && !row.recommended) return false;
    return true;
  }

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */

  let visible = [];
  const ui = {};

  const allMerged = () => loadedPages.size >= NUM_PAGES;

  function apply() {
    visible = model.filter(matches).sort(compare);

    // Our own reordering must not look like the site rebuilding the list.
    observer.disconnect();

    const shown = new Set(visible);
    const frag = document.createDocumentFragment();
    for (const row of visible) {
      row.li.style.display = '';
      frag.appendChild(row.li);
    }
    for (const row of model) {
      if (!shown.has(row)) row.li.style.display = 'none';
    }
    LIST.appendChild(frag);

    observer.observe(LIST, { childList: true });

    syncSortIndicators();
    if (ui.sortSelect) ui.sortSelect.value = `${filters.sortKey}:${filters.sortDir}`;
    updateStatus();
  }

  let lastError = '';

  function updateStatus() {
    if (!ui.status) return;
    const merged = allMerged();

    ui.status.textContent = '';
    ui.status.append(
      el('span', {}, [
        'Showing ',
        el('b', { text: String(visible.length) }),
        ' of ',
        el('b', { text: String(model.length) }),
        merged
          ? ` loaded · all ${NUM_PAGES} page${NUM_PAGES === 1 ? '' : 's'}`
          : ` loaded · page ${CURRENT_PAGE} of ${NUM_PAGES}${NUM_ITEMS ? ` (${NUM_ITEMS} in this genre)` : ''}`
      ])
    );

    // A local sort only sees what has been loaded, which is easy to forget
    // when it looks like a genre-wide "top rated" list.
    if (!merged && filters.sortKey !== 'site') {
      ui.status.append(el('span', {
        class: 'gwl-warn',
        text: ' · sorted within loaded pages only',
        title: 'Load all pages to sort the whole genre, or use the column headers for the site’s own sort'
      }));
    }

    if (lastError) ui.status.append(el('span', { class: 'gwl-error', text: ` — ${lastError}` }));
  }

  /* ------------------------------------------------------------------ *
   * Page fetching
   * ------------------------------------------------------------------ */

  const pageUrl = n => `${location.origin}${BASE_PATH}/${n === 1 ? '' : n + '/'}`;

  async function fetchPage(n) {
    const res = await fetch(pageUrl(n), { credentials: 'include', cache: 'no-store' });
    if (res.status === 429) throw new Error('Glitchwave is rate-limiting (429). Give it a minute and try again.');
    if (!res.ok) throw new Error(`Page ${n} failed: ${res.status} ${res.statusText}`);
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const list = doc.getElementById('page_discography_itemlist_game');
    if (!list) throw new Error(`Page ${n} had no game list - the page markup may have changed.`);
    return [...list.querySelectorAll(':scope > li.page_discography_line')];
  }

  let loading = false;

  async function loadAllPages(btn) {
    if (loading || loadedPages.size >= NUM_PAGES) return;
    loading = true;
    lastError = '';
    btn.disabled = true;

    try {
      for (let p = 1; p <= NUM_PAGES; p++) {
        if (loadedPages.has(p)) continue;
        btn.textContent = `Fetching page ${p} of ${NUM_PAGES}…`;

        const lis = (await fetchPage(p)).map(li => document.importNode(li, true));

        observer.disconnect();
        for (const li of lis) LIST.appendChild(li);
        observer.observe(LIST, { childList: true });

        ingest(lis, p, { painted: true });
        loadedPages.add(p);
        apply();

        if (loadedPages.size < NUM_PAGES) await delay(REQUEST_DELAY_MS);
      }

      btn.textContent = `All ${NUM_PAGES} pages merged`;
      markNavMerged();
    } catch (err) {
      console.error('[gw-list]', err);
      lastError = String(err.message || err);
      btn.textContent = `Load all ${NUM_PAGES} pages`;
      btn.disabled = false;
    } finally {
      loading = false;
      updateStatus();
    }
  }

  function markNavMerged() {
    for (const nav of NAVS) {
      nav.classList.add('gwl-nav-merged');
      nav.title = 'Every page is merged into the list below';
    }
  }

  /* ------------------------------------------------------------------ *
   * Taking over Glitchwave's own sort headers
   * ------------------------------------------------------------------ */

  const SORT_BY_ELEMENT_ID = {
    page_discography_sort_link_game_avg_rating: 'avg',
    page_discography_sort_link_game_num_ratings: 'ratings',
    page_discography_sort_link_game_num_reviews: 'reviews',
    page_discography_sort_link_game_title: 'title',
    page_discography_sort_link_game_release_date: 'date'
  };
  const ELEMENT_ID_BY_SORT = Object.fromEntries(
    Object.entries(SORT_BY_ELEMENT_ID).map(([id, key]) => [key, id])
  );

  function setSort(key, dir) {
    filters.sortKey = key;
    filters.sortDir = dir || DEFAULT_DIR[key] || 'asc';
    settings.sort = `${filters.sortKey}:${filters.sortDir}`;
    saveSettings();
    apply();
  }

  function toggleSort(key) {
    if (filters.sortKey === key) setSort(key, filters.sortDir === 'asc' ? 'desc' : 'asc');
    else setSort(key, DEFAULT_DIR[key] || 'asc');
  }

  // Keep the site's own caret indicators honest about what it is actually
  // sorted by, since we are the ones sorting now.
  // Before the merge the headers still belong to the site (and its own click
  // handler may read data-direction), so leave them alone until then.
  function syncSortIndicators() {
    if (!allMerged()) return;
    for (const node of document.querySelectorAll('.page_discography_sort_link_game')) {
      node.classList.remove('sorted_a', 'sorted_d');
      node.dataset.direction = '';
    }
    const id = ELEMENT_ID_BY_SORT[filters.sortKey];
    const active = id && document.getElementById(id);
    if (active) {
      active.classList.add(filters.sortDir === 'asc' ? 'sorted_a' : 'sorted_d');
      active.dataset.direction = filters.sortDir === 'asc' ? 'a' : 'd';
    }
  }

  if (INTERCEPT_SITE_SORT) {
    // Capture phase, so the event never reaches the inline onClick that would
    // navigate away.
    document.addEventListener('click', e => {
      if (!allMerged()) return; // let the site sort the whole genre itself
      const node = e.target.closest?.('.page_discography_sort_link_game');
      if (!node) return;
      const key = SORT_BY_ELEMENT_ID[node.id];
      if (!key) return;
      e.preventDefault();
      e.stopPropagation();
      toggleSort(key);
    }, true);
  }

  if (INTERCEPT_PAGE_NAV) {
    document.addEventListener('click', e => {
      if (!allMerged()) return;
      const nav = e.target.closest?.('nav.nav_component_page_discography_nav_game');
      if (!nav) return;
      e.preventDefault();
      e.stopPropagation();
      ui.status?.classList.add('gwl-flash');
      setTimeout(() => ui.status?.classList.remove('gwl-flash'), 600);
    }, true);
  }

  /* ------------------------------------------------------------------ *
   * Toolbar
   * ------------------------------------------------------------------ */

  const SORTS = [
    ['site:asc', 'Site order'],
    ['date:asc', 'Release date ↑ (oldest)'],
    ['date:desc', 'Release date ↓ (newest)'],
    ['title:asc', 'Title A–Z'],
    ['title:desc', 'Title Z–A'],
    ['avg:desc', 'Average ↓'],
    ['avg:asc', 'Average ↑'],
    ['ratings:desc', 'Ratings ↓'],
    ['ratings:asc', 'Ratings ↑'],
    ['reviews:desc', 'Reviews ↓'],
    ['reviews:asc', 'Reviews ↑']
  ];

  function buildToolbar() {
    const bar = el('div', { id: 'gwl-bar' });

    ui.search = el('input', {
      type: 'text',
      id: 'gwl-search',
      placeholder: 'Filter by title or genre…   (press / to focus)',
      oninput: debounce(e => {
        filters.q = e.target.value;
        apply();
      }, 140)
    });

    const yMin = el('input', {
      type: 'number', class: 'gwl-num', placeholder: 'from',
      oninput: debounce(e => { filters.yMin = num(e.target.value); apply(); }, 200)
    });
    const yMax = el('input', {
      type: 'number', class: 'gwl-num', placeholder: 'to',
      oninput: debounce(e => { filters.yMax = num(e.target.value); apply(); }, 200)
    });
    const minR = el('input', {
      type: 'number', class: 'gwl-num', min: '0', placeholder: '0',
      oninput: debounce(e => { filters.minRatings = num(e.target.value); apply(); }, 200)
    });
    const minA = el('input', {
      type: 'number', class: 'gwl-num', min: '0', max: '5', step: '0.05', placeholder: '0',
      oninput: debounce(e => { filters.minAvg = num(e.target.value); apply(); }, 200)
    });

    const recOnly = el('input', {
      type: 'checkbox',
      onchange: e => { filters.recommendedOnly = e.target.checked; apply(); }
    });

    ui.sortSelect = el('select', {
      onchange: e => {
        const [k, d] = e.target.value.split(':');
        setSort(k, d);
      }
    }, SORTS.map(([v, t]) => el('option', { value: v, text: t })));
    ui.sortSelect.value = `${filters.sortKey}:${filters.sortDir}`;

    const loadBtn = el('button', {
      class: 'gwl-btn gwl-primary',
      type: 'button',
      text: NUM_PAGES > 1 ? `Load all ${NUM_PAGES} pages` : 'Only one page'
    });
    if (NUM_PAGES > 1) loadBtn.addEventListener('click', () => loadAllPages(loadBtn));
    else loadBtn.disabled = true;
    ui.loadBtn = loadBtn;

    const autoBox = el('input', {
      type: 'checkbox',
      checked: settings.autoLoad ? 'checked' : null,
      onchange: e => { settings.autoLoad = e.target.checked; saveSettings(); }
    });

    const resetBtn = el('button', {
      class: 'gwl-btn',
      type: 'button',
      text: 'Reset',
      onclick: () => {
        filters.q = '';
        filters.yMin = filters.yMax = filters.minRatings = filters.minAvg = null;
        filters.recommendedOnly = false;
        ui.search.value = '';
        yMin.value = yMax.value = minR.value = minA.value = '';
        recOnly.checked = false;
        setSort('site', 'asc');
      }
    });

    ui.status = el('span', { id: 'gwl-status' });

    bar.append(
      el('div', { class: 'gwl-row' }, [
        ui.search,
        el('span', { class: 'gwl-label', text: 'Years' }), yMin, yMax,
        el('span', { class: 'gwl-label', text: 'Min ratings' }), minR,
        el('span', { class: 'gwl-label', text: 'Min avg' }), minA,
        el('label', { class: 'gwl-check' }, [recOnly, 'Recommended only']),
        resetBtn
      ]),
      el('div', { class: 'gwl-row' }, [
        el('span', { class: 'gwl-label', text: 'Sort' }), ui.sortSelect,
        el('div', { class: 'gwl-sep' }),
        loadBtn,
        el('label', { class: 'gwl-check', title: 'Fetch every page automatically whenever you open a genre' }, [
          autoBox, 'auto'
        ]),
        ui.status
      ])
    );

    const sortRow = document.getElementById('page_discography_sort_game');
    (sortRow || ITEMS).parentNode.insertBefore(bar, sortRow || ITEMS);
  }

  function addCss() {
    document.head.appendChild(el('style', {
      id: 'gwl-style',
      text: `
        #gwl-bar {
          --gwl-fg: #222;
          --gwl-dim: #666;
          --gwl-bg: rgba(0,0,0,.035);
          --gwl-bg2: rgba(0,0,0,.06);
          --gwl-line: rgba(0,0,0,.18);
          --gwl-accent: #840505;
          --gwl-accent-fg: #fff;

          font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
          color: var(--gwl-fg);
          background: var(--gwl-bg);
          border: 1px solid var(--gwl-line);
          border-radius: 6px;
          padding: 8px 10px;
          margin: 0 0 10px;
        }

        /* Glitchwave flips this class on <html> from its own theme switcher. */
        html.theme_night #gwl-bar {
          --gwl-fg: #e6e6e6;
          --gwl-dim: #9a9a9a;
          --gwl-bg: rgba(255,255,255,.06);
          --gwl-bg2: rgba(255,255,255,.10);
          --gwl-line: rgba(255,255,255,.20);
          --gwl-accent: #d22c2c;
          --gwl-accent-fg: #fff;
        }

        #gwl-bar * { box-sizing: border-box; }

        .gwl-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
        .gwl-row + .gwl-row { margin-top: 8px; }
        .gwl-sep { width: 1px; align-self: stretch; background: var(--gwl-line); margin: 0 2px; }

        .gwl-label {
          color: var(--gwl-dim);
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: .05em;
        }

        #gwl-bar input[type="text"],
        #gwl-bar input[type="number"],
        #gwl-bar select {
          font: inherit;
          color: var(--gwl-fg);
          background: var(--gwl-bg2);
          border: 1px solid var(--gwl-line);
          border-radius: 4px;
          padding: 4px 7px;
          min-width: 0;
        }
        #gwl-bar .gwl-num { width: 5.5em; }
        #gwl-search { flex: 1 1 220px; min-width: 150px; }

        .gwl-btn {
          font: inherit;
          font-weight: 600;
          color: var(--gwl-fg);
          background: var(--gwl-bg2);
          border: 1px solid var(--gwl-line);
          border-radius: 4px;
          padding: 4px 9px;
          cursor: pointer;
          white-space: nowrap;
        }
        .gwl-btn:hover:not(:disabled) { border-color: var(--gwl-accent); }
        .gwl-btn:disabled { opacity: .55; cursor: default; }
        .gwl-btn.gwl-primary:not(:disabled) {
          background: var(--gwl-accent);
          color: var(--gwl-accent-fg);
          border-color: transparent;
        }

        .gwl-check { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; white-space: nowrap; }

        #gwl-status { color: var(--gwl-dim); margin-left: auto; white-space: nowrap; }
        #gwl-status b { color: var(--gwl-fg); }
        #gwl-status.gwl-flash { color: var(--gwl-accent); font-weight: 700; }
        .gwl-error { color: var(--gwl-accent); }
        .gwl-warn { color: var(--gwl-accent); cursor: help; }

        /* The pager has nothing left to page through once everything is merged. */
        nav.gwl-nav-merged { opacity: .4; }
      `
    }));
  }

  /* ------------------------------------------------------------------ *
   * Resync
   *
   * If Glitchwave rebuilds the list itself (its own search box, or a pager
   * click we didn't intercept), start again from whatever is in the DOM.
   * ------------------------------------------------------------------ */

  const resync = debounce(() => {
    const present = rowsInDom();
    const known = new Set(model.map(r => r.li));
    if (present.every(li => known.has(li))) return;

    model.length = 0;
    seenIds.clear();
    loadedPages.clear();
    loadedPages.add(CURRENT_PAGE);
    ingest(present, CURRENT_PAGE);

    if (ui.loadBtn && NUM_PAGES > 1) {
      ui.loadBtn.disabled = false;
      ui.loadBtn.textContent = `Load all ${NUM_PAGES} pages`;
    }
    apply();
  }, 150);

  const observer = new MutationObserver(() => {
    if (!loading) resync();
  });

  /* ------------------------------------------------------------------ *
   * Keyboard
   * ------------------------------------------------------------------ */

  document.addEventListener('keydown', e => {
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

    if (e.key === 'Escape' && typing && t === ui.search) {
      ui.search.value = '';
      filters.q = '';
      ui.search.blur();
      apply();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === '/') {
      e.preventDefault();
      ui.search.focus();
      ui.search.select();
    } else if (e.key === 'L') {
      ui.loadBtn?.click();
    }
  });

  /* ------------------------------------------------------------------ *
   * Go
   * ------------------------------------------------------------------ */

  addCss();
  buildToolbar();
  observer.observe(LIST, { childList: true });
  if (loadedPages.size >= NUM_PAGES) markNavMerged();
  apply();

  if (settings.autoLoad && NUM_PAGES > 1) loadAllPages(ui.loadBtn);

  // A small handle for poking at things in the console.
  window.GWLIST = { model, filters, settings, apply, get visible() { return visible; } };
})();
