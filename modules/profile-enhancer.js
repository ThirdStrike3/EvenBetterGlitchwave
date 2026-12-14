/*
 * EvenBetterGlitchwave - Profile enhancer
 *
 * Glitchwave user profiles: rating stats (average, median, spread, share of
 * high ratings) under the rating chart with one-click links to every game at
 * a given rating, a cover collage without repeated games, collection genres
 * linked to their genre pages and tags linked to the collection filtered by
 * that tag.
 *
 * Ported from the userscript "Glitchwave: Profile Enhancer" 0.3.1
 * by Adam Whiteley. MIT licence.
 */

(async () => {
  'use strict';

  // Settings, on/off and the duplicate-copy check: see ebgw-common.js.
  const S = await window.EBGW.start('profile-enhancer');
  if (!S) return;

  /* ------------------------------------------------------------------ *
   * Options (set on the extension's options page)
   * ------------------------------------------------------------------ */

  // Show the stats panel under the rating distribution chart.
  const SHOW_RATING_STATS = S.showRatingStats;

  // Replace repeated games in the cover collage (one game can show up
  // several times, once per edition) with other games from the collection.
  const DEDUPE_COLLAGE = S.dedupeCollage;

  // If the "Recently added" list doesn't have enough spare covers, fetch the
  // first page of the collection for more. One request per profile visit.
  const FETCH_EXTRA_COVERS = S.fetchExtraCovers;

  // Turn the collection genres into links to their genre pages.
  const LINK_GENRES = S.linkGenres;

  // Turn the collection tags into links to the collection filtered by tag.
  const LINK_TAGS = S.linkTags;

  // Terms whose URL slug isn't simply the name lower-cased and hyphenated.
  // Same table as genre-index.js - keep the two in sync.
  const SLUG_OVERRIDES = {
    'martial arts': 'martial-arts.f1'
  };

  /* ------------------------------------------------------------------ *
   * Page guard
   * ------------------------------------------------------------------ */

  // /user/<name>/ only - not /user/<name>/collective_votes/... and so on.
  const PATH = location.pathname.match(/^\/user\/([^/]+)\/?$/);
  if (!PATH) return;
  if (!document.documentElement.classList.contains('page_user')) return;

  if (window.__gwProfileLoaded) return;
  window.__gwProfileLoaded = true;

  const USERNAME = decodeURIComponent(PATH[1]);

  /* ------------------------------------------------------------------ *
   * Small helpers
   * ------------------------------------------------------------------ */

  const clean = v => String(v ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  function normalizeTerm(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  const slugFor = term => SLUG_OVERRIDES[clean(term).toLowerCase()] || normalizeTerm(term);
  const genreUrl = slug => `/games/genre/${slug}/`;

  // The collection filtered to one tag, newest first - same URL the site's
  // own tag search lands on.
  // e.g. /collection/ThirdStrike/game/ss.dd.a,f.tg.s:fix%20ownership/
  const tagUrl = tag =>
    `/collection/${encodeURIComponent(USERNAME)}/game/ss.dd.a,f.tg.s:${encodeURIComponent(tag)}/`;

  // The collection filtered to one rating. `value` is 0.5..5.0; the URL
  // takes the site's internal 1..10 half-star number.
  // e.g. /collection/ThirdStrike/game/ratings,f.r.i:9/ -> every 4.5
  const ratingUrl = value =>
    `/collection/${encodeURIComponent(USERNAME)}/game/ratings,f.r.i:${Math.round(value * 2)}/`;

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null) continue;
        if (k === 'class') node.className = v;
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

  // "/game/pac-man/" from any game link, absolute or relative.
  function gamePath(href) {
    try {
      const m = new URL(href, location.origin).pathname.match(/^\/game\/[^/]+\/?/);
      return m ? m[0].replace(/\/?$/, '/') : null;
    } catch {
      return null;
    }
  }

  /* ------------------------------------------------------------------ *
   * Styles
   * ------------------------------------------------------------------ */

  document.head.appendChild(el('style', {
    text: `
      /* The site's rating chart floats its bars; without clear the panel
         gets squeezed into the gap beside them. */
      .gwp-stats-wrap {
        clear: both;
        width: 100%;
        box-sizing: border-box;
        padding-top: .75em;
      }
      .gwp-stats {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: .4em;
        margin: 0 0 .5em;
      }
      .gwp-stat {
        display: block;
        min-width: 0;
        padding: .45em .3em;
        border-radius: 6px;
        background: rgba(127, 127, 127, .12);
        text-align: center;
        line-height: 1.2;
        overflow: hidden;
      }
      .gwp-stat-value {
        display: block;
        font-size: 1.15em;
        font-weight: 600;
        white-space: nowrap;
      }
      .gwp-stat-label {
        display: block;
        margin-top: .15em;
        font-size: .75em;
        opacity: .7;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .gwp-stat-note {
        grid-column: 1 / -1;
        font-size: .8em;
        opacity: .8;
      }
      a.gwp-stat,
      a.gwp-stat:link,
      a.gwp-stat:visited {
        color: inherit;
        text-decoration: none;
      }
      a.gwp-stat:hover { background: rgba(127, 127, 127, .22); }
      .gwp-chips {
        display: flex;
        flex-wrap: wrap;
        gap: .3em;
        margin: .25em 0 1em;
        font-size: .85em;
      }
      .gwp-chips-label {
        width: 100%;
        opacity: .7;
      }
      .gwp-chip,
      .gwp-chip:link,
      .gwp-chip:visited {
        padding: .15em .5em;
        border-radius: 999px;
        background: rgba(127, 127, 127, .12);
        color: inherit;
        text-decoration: none;
        white-space: nowrap;
      }
      .gwp-chip:hover { background: rgba(127, 127, 127, .25); }
      .gwp-chip b { font-weight: 600; }
      .gwp-chip span { opacity: .65; }
      .gwp-genre-link,
      .gwp-genre-link:link,
      .gwp-genre-link:visited {
        color: inherit;
        text-decoration: none;
        border-bottom: 1px dotted currentColor;
      }
      .gwp-genre-link:hover {
        color: #d22c2c;
        border-bottom-style: solid;
      }
      @media (max-width: 640px) {
        .gwp-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    `
  }));

  /* ------------------------------------------------------------------ *
   * 1. Rating stats
   * ------------------------------------------------------------------ */

  // The page defines `var rating_dist = {...}` in an inline script. Read the
  // global if we can see it, otherwise pull the JSON out of the script text.
  function readRatingDist() {
    if (window.rating_dist && Array.isArray(window.rating_dist.items)) return window.rating_dist;
    for (const s of document.querySelectorAll('script:not([src])')) {
      const m = s.textContent.match(/var\s+rating_dist\s*=\s*(\{[\s\S]*?\});\s*\n/);
      if (!m) continue;
      try {
        return JSON.parse(m[1]);
      } catch {
        /* keep looking */
      }
    }
    return null;
  }

  function ratingStats(dist) {
    // rating is 1..10 half-stars; show it on the site's 0.5..5.0 scale.
    const buckets = dist.items
      .map(i => ({ value: Number(i.rating) / 2, count: Number(i.count) || 0 }))
      .filter(b => Number.isFinite(b.value) && b.count > 0)
      .sort((a, b) => a.value - b.value);

    const total = buckets.reduce((n, b) => n + b.count, 0);
    if (!total) return null;

    const sum = buckets.reduce((n, b) => n + b.value * b.count, 0);
    const mean = sum / total;
    const variance = buckets.reduce((n, b) => n + b.count * (b.value - mean) ** 2, 0) / total;

    // Median of a weighted list: the value at the middle position(s).
    const valueAt = pos => {
      let seen = 0;
      for (const b of buckets) {
        seen += b.count;
        if (seen > pos) return b.value;
      }
      return buckets[buckets.length - 1].value;
    };
    const median = total % 2
      ? valueAt((total - 1) / 2)
      : (valueAt(total / 2 - 1) + valueAt(total / 2)) / 2;

    const mode = buckets.reduce((best, b) => (b.count > best.count ? b : best), buckets[0]);
    const high = buckets.filter(b => b.value >= 4).reduce((n, b) => n + b.count, 0);
    const low = buckets.filter(b => b.value <= 2).reduce((n, b) => n + b.count, 0);

    return {
      buckets,
      total,
      mean,
      median,
      sd: Math.sqrt(variance),
      mode: mode.value,
      modeCount: mode.count,
      highPct: (100 * high) / total,
      lowPct: (100 * low) / total,
      unrated: Number(dist.unrated) || 0
    };
  }

  function addRatingStats() {
    const chart = document.getElementById('page_user_rating_stats');
    const dist = readRatingDist();
    if (!chart || !dist) return;

    const s = ratingStats(dist);
    if (!s) return;

    const stat = (value, label, title, href) =>
      el(href ? 'a' : 'div', { class: 'gwp-stat', title, href }, [
        el('span', { class: 'gwp-stat-value', text: value }),
        el('span', { class: 'gwp-stat-label', text: label })
      ]);

    // Median of an even count can fall between two ratings (e.g. 3.75) -
    // only link it when it lands on a real rating.
    const medianHref = Number.isInteger(s.median * 2) ? ratingUrl(s.median) : null;

    const panel = el('div', { class: 'gwp-stats' }, [
      stat(s.mean.toFixed(2), 'Average', `Mean of ${s.total} ratings`),
      stat(s.median.toFixed(1), 'Median', 'Half the ratings are at or above this', medianHref),
      stat(`±${s.sd.toFixed(2)}`, 'Spread', 'Standard deviation'),
      stat(s.mode.toFixed(1), 'Most used', `${s.modeCount} ratings - click to list them`, ratingUrl(s.mode)),
      stat(`${Math.round(s.highPct)}%`, '4.0+', 'Share of ratings at 4.0 or higher'),
      stat(`${Math.round(s.lowPct)}%`, '2.0 or less', 'Share of ratings at 2.0 or lower')
    ]);

    if (s.unrated) {
      panel.appendChild(el('div', {
        class: 'gwp-stat gwp-stat-note',
        text: `${s.unrated} unrated game${s.unrated === 1 ? '' : 's'} in the collection`
      }));
    }

    // One chip per rating, highest first, each opening the collection
    // filtered to that rating.
    const chips = el('div', { class: 'gwp-chips' }, [
      el('span', { class: 'gwp-chips-label', text: 'Browse by rating' }),
      ...[...s.buckets].reverse().map(b =>
        el('a', {
          class: 'gwp-chip',
          href: ratingUrl(b.value),
          title: `${b.count} game${b.count === 1 ? '' : 's'} rated ${b.value.toFixed(1)}`
        }, [el('b', { text: b.value.toFixed(1) }), ' ', el('span', { text: `(${b.count})` })])
      )
    ]);

    chart.after(el('div', { class: 'gwp-stats-wrap' }, [panel, chips]));
  }

  /* ------------------------------------------------------------------ *
   * 2. Cover collage without repeats
   * ------------------------------------------------------------------ */

  function coverFrom(node) {
    const link = node.closest('a[href]') || node.querySelector('a[href]');
    const path = gamePath(link?.getAttribute('href') || node.getAttribute('href'));
    if (!path) return null;

    let url = node.getAttribute('data-delayloadurl');
    let url2x = node.getAttribute('data-delayloadurl2x');
    if (!url) {
      const img = node.matches('img') ? node : node.querySelector('img');
      const src = img?.getAttribute('src');
      if (src) url = `url('${src}')`;
    }
    if (!url) return null;
    return { path, url, url2x: url2x || url };
  }

  function sparesFromPage(used) {
    const out = [];
    const cards = document.querySelectorAll(
      '.page_user_section_collection_recent_items a.collection_card_img[data-delayloadurl]'
    );
    for (const a of cards) {
      const c = coverFrom(a);
      if (c && !used.has(c.path)) {
        used.add(c.path);
        out.push(c);
      }
    }
    return out;
  }

  async function sparesFromCollection(used, needed) {
    const out = [];
    try {
      const res = await fetch(`/collection/${encodeURIComponent(USERNAME)}/game/`, { credentials: 'same-origin' });
      if (!res.ok) return out;
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      // Collection cards: <a href="/game/<slug>/[release/...]" class="collection_card_img"
      // data-delayloadurl="url('...')">. Release links are folded back to the
      // game by gamePath(). Cards without art (has_no_image) are skipped.
      const nodes = doc.querySelectorAll('#collection_list a.collection_card_img[data-delayloadurl]');
      for (const n of nodes) {
        const c = coverFrom(n);
        if (c && !used.has(c.path)) {
          used.add(c.path);
          out.push(c);
          if (out.length >= needed) break;
        }
      }
    } catch {
      /* network trouble - keep the repeats rather than leave gaps */
    }
    return out;
  }

  function applyCover(tile, cover) {
    tile.setAttribute('href', cover.path);
    tile.setAttribute('data-delayloadurl', cover.url);
    tile.setAttribute('data-delayloadurl2x', cover.url2x);
    const hiDpi = window.devicePixelRatio > 1;
    tile.style.backgroundImage = hiDpi ? cover.url2x : cover.url;
  }

  async function dedupeCollage() {
    const root = document.querySelector('.page_user_section_collection_inner');
    if (!root) return;

    const tiles = [...root.querySelectorAll('a.collection_card_img[href]')];
    const used = new Set();
    const repeats = [];
    for (const tile of tiles) {
      const path = gamePath(tile.getAttribute('href'));
      if (!path) continue;
      if (used.has(path)) repeats.push(tile);
      else used.add(path);
    }
    if (!repeats.length) return;

    let spares = sparesFromPage(used);
    if (spares.length < repeats.length && FETCH_EXTRA_COVERS) {
      spares = spares.concat(await sparesFromCollection(used, repeats.length - spares.length));
    }

    // Any repeat we can't replace stays as it is - better than a hole.
    repeats.forEach((tile, i) => {
      if (spares[i]) applyCover(tile, spares[i]);
    });
  }

  /* ------------------------------------------------------------------ *
   * 3. Genre links
   * ------------------------------------------------------------------ */

  function statListUnder(heading) {
    for (const h of document.querySelectorAll('.page_user_section_collection_stats_bottom h4')) {
      if (clean(h.textContent).toLowerCase() === heading) {
        return h.parentElement.querySelector('.page_user_section_collection_statlist');
      }
    }
    return null;
  }

  function linkList(heading, hrefFor, titleFor) {
    const list = statListUnder(heading);
    if (!list) return;
    for (const span of list.querySelectorAll('span.comma_separated')) {
      if (span.querySelector('a')) continue;
      const name = clean(span.textContent);
      const href = name && hrefFor(name);
      if (!href) continue;
      span.textContent = '';
      span.appendChild(el('a', { class: 'gwp-genre-link', href, title: titleFor(name), text: name }));
    }
  }

  function linkGenres() {
    linkList('genres', name => {
      const slug = slugFor(name);
      return slug ? genreUrl(slug) : null;
    }, name => `${name} genre page`);
  }

  function linkTags() {
    linkList('tags', tagUrl, name => `Games in this collection tagged "${name}"`);
  }

  /* ------------------------------------------------------------------ *
   * Run
   * ------------------------------------------------------------------ */

  const run = (name, fn) => {
    try {
      const p = fn();
      if (p && p.catch) p.catch(e => console.warn(`[gw-profile] ${name}:`, e));
    } catch (e) {
      console.warn(`[gw-profile] ${name}:`, e);
    }
  };

  if (SHOW_RATING_STATS) run('rating stats', addRatingStats);
  if (LINK_GENRES) run('genre links', linkGenres);
  if (LINK_TAGS) run('tag links', linkTags);
  if (DEDUPE_COLLAGE) run('collage', dedupeCollage);
})();
