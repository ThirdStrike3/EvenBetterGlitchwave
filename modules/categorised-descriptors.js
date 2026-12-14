/*
 * EvenBetterGlitchwave - Separate primary/influence genres and categorised
 * descriptors
 *
 * Glitchwave game pages: one GENRES block (primaries bold, influences
 * underneath) and a DESCRIPTORS block broken into categories - with a
 * switcher back to the simpler primary/secondary layout, and a "Vote" button
 * beside the genres heading. Descriptors are read live from the site's own
 * Descriptors page, so the split never goes out of date.
 *
 * Ported from the userscript "Glitchwave: Separate Primary/Influence Genres
 * and Categorised Descriptors" 2.0 by Adam Whiteley. MIT licence.
 */

(async () => {
  'use strict';

  // Settings, on/off and the duplicate-copy check: see ebgw-common.js.
  const S = await window.EBGW.start('categorised-descriptors');
  if (!S) return;

  /* ------------------------------------------------------------------ *
   * Options (the true/false ones are set on the extension's options page)
   * ------------------------------------------------------------------ */

  // Which layout new readers get the first time they land on a game page.
  // 'detailed' = GENRES + DESCRIPTORS split into categories
  // 'simple'   = the older Primary/Secondary Genres + Descriptors layout
  const DEFAULT_VIEW = 'detailed';

  // Show the little "View: Detailed / Simple" switcher above the tags.
  const SHOW_VIEW_SWITCHER = S.showViewSwitcher;

  // Headings shown above the two blocks in the detailed view.
  const GENRES_HEADING = 'GENRES';
  const DESCRIPTORS_HEADING = 'DESCRIPTORS';

  // Show every descriptor category, even the ones this game has no tags for.
  const SHOW_EMPTY_CATEGORIES = S.showEmptyCategories;

  // Placeholder text used in an empty category (set to '' for a blank line).
  const EMPTY_PLACEHOLDER = '—';

  // Include descriptors from the "Influences" field.
  const SHOW_INFLUENCE_DESCRIPTORS = S.showInfluenceDescriptors;

  // Move the "Vote on genres" button from the "Contribute to this page" box
  // at the bottom up beside the genres heading.
  const MOVE_GENRE_VOTE_BUTTON = S.moveGenreVoteButton;

  // Text shown on the moved button (hovering shows "Vote on genres").
  const GENRE_VOTE_LABEL = 'Vote';

  // How long the descriptor list is trusted before it's read again from
  // glitchwave.com/games/genre/descriptors/ (one request, in the background).
  // Run window.gwSplitRefreshLists() in the console to force a refresh.
  const LIST_TTL_MS = 24 * 60 * 60 * 1000;

  // Shared with genre-index.js, so a genre page fetched by either module
  // serves both. Same shape: { slug: { t, d, tree } }.
  const PAGE_CACHE_KEY = 'gwi.page.v1';

  const SCRIPT_MARK = 'gwSplitPrimaryInfluenceDone';

  if (window.__gwSplitLoaded) return;
  window.__gwSplitLoaded = true;

  /* ------------------------------------------------------------------ *
   * Descriptor categories: the sections the DESCRIPTORS block is split
   * into, in display order. Which descriptor goes where comes from the
   * site: each top-level branch of the Descriptors tree whose name matches
   * a category here fills that category; any other branch (Discrete logic,
   * Extended reality, Open world...) goes into "Other".
   *
   * Any tag that isn't in the Descriptors tree is a genre.
   * ------------------------------------------------------------------ */

  const CATEGORIES = [
    { id: 'art', label: 'Art style and graphics' },
    { id: 'controls', label: 'Controls and interface' },
    { id: 'mechanics', label: 'Game mechanics' },
    { id: 'modes', label: 'Game modes' },
    { id: 'perspective', label: 'Perspective and camera' },
    { id: 'themes', label: 'Themes' },
    { id: 'timekeeping', label: 'Timekeeping' },
    { id: 'other', label: 'Other' }
  ];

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

  const CATEGORY_ORDER = CATEGORIES.map(c => c.id);
  const CATEGORY_LABELS = new Map(CATEGORIES.map(c => [c.id, c.label]));
  const CATEGORY_ID_BY_LABEL = new Map(CATEGORIES.map(c => [normalizeTerm(c.label), c.id]));
  const OTHER_CATEGORY = 'other';

  /* ------------------------------------------------------------------ *
   * The descriptor list, from the site
   *
   * The Descriptors page lists every descriptor as a nested tree:
   *   .page_object_section_subgenres > ul.subgenre_list
   *     > li > div.subgenre_list_item > a   (+ ul.subgenre_list for children)
   * Matching is by exact URL slug (martial-arts.f1 and all).
   * ------------------------------------------------------------------ */

  // exact slug (lower-case) -> category id
  const DESCRIPTOR_BY_SLUG = new Map();
  let listsLoaded = false;

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage blocked or full - the list just won't be remembered */
    }
  }

  const isFresh = entry => !!entry && Date.now() - entry.t < LIST_TTL_MS;
  const clean = v => String(v ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  function hrefSlug(href) {
    const match = String(href || '').match(/\/games\/genre\/([^/?#'"]+)\/?/i);
    if (!match) return '';
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }

  function walkTree(tree, fn) {
    for (const node of tree || []) {
      fn(node);
      walkTree(node.children, fn);
    }
  }

  function parseTree(doc) {
    const root = doc.querySelector('.page_object_section_subgenres > ul.subgenre_list');
    const walk = ul => [...ul.children]
      .filter(li => li.tagName === 'LI')
      .map(li => {
        const a = li.querySelector(':scope > .subgenre_list_item > a[href]');
        if (!a) return null;
        const sub = li.querySelector(':scope > ul.subgenre_list');
        return {
          label: clean(a.textContent),
          slug: hrefSlug(a.getAttribute('href')) || normalizeTerm(a.textContent),
          children: sub ? walk(sub) : []
        };
      })
      .filter(Boolean);
    return root ? walk(root) : [];
  }

  // First paragraph of the write-up - stored for the genre index module.
  function extractDescription(doc) {
    const bio = doc.querySelector('.page_section_biography_body');
    if (!bio) return '';
    const first = bio.innerHTML.split(/<br\s*\/?>\s*<br\s*\/?>/i)[0];
    return clean(new DOMParser().parseFromString(first, 'text/html').body.textContent);
  }

  function applyDescriptorTree(tree) {
    DESCRIPTOR_BY_SLUG.clear();
    for (const branch of tree || []) {
      const category = CATEGORY_ID_BY_LABEL.get(normalizeTerm(branch.label)) || OTHER_CATEGORY;
      const file = node => {
        if (node.slug) DESCRIPTOR_BY_SLUG.set(node.slug.toLowerCase(), category);
      };
      file(branch);
      walkTree(branch.children, file);
    }
    listsLoaded = DESCRIPTOR_BY_SLUG.size > 0;
  }

  const listSignature = () => [...DESCRIPTOR_BY_SLUG].join('|');

  function loadCachedList() {
    const entry = (readJson(PAGE_CACHE_KEY, {}) || {}).descriptors;
    if (entry?.tree?.length) applyDescriptorTree(entry.tree);
    return entry;
  }

  let refreshing = false;

  async function refreshLists() {
    if (refreshing) return;
    refreshing = true;

    try {
      const res = await fetch('/games/genre/descriptors/', { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');

      const tree = parseTree(doc);
      // A tiny tree means the page didn't come through (security check,
      // markup change) - keep the list we have rather than lose it.
      if (tree.length < 3) throw new Error("the Descriptors page didn't contain the descriptor list");

      const pages = readJson(PAGE_CACHE_KEY, {}) || {};
      pages.descriptors = { t: Date.now(), d: extractDescription(doc), tree };
      writeJson(PAGE_CACHE_KEY, pages);

      const before = listSignature();
      applyDescriptorTree(tree);
      if (listSignature() !== before) {
        splitGenres(); // blocks waiting for a first list
        regroupAll();  // blocks sorted with an older one
      }
    } catch (err) {
      console.warn('[gw-split] descriptor list update failed:', err);
    } finally {
      refreshing = false;
    }
  }

  window.gwSplitRefreshLists = refreshLists;

  /* ------------------------------------------------------------------ *
   * Classification
   * ------------------------------------------------------------------ */

  function genreLink(item) {
    return item.querySelector('a.genres, a.sec_genres, a[href*="/games/genre/"]');
  }

  // -> { kind: 'genre' } | { kind: 'descriptor', category }
  function classifyItem(item) {
    const slug = hrefSlug(genreLink(item)?.getAttribute('href')).toLowerCase();
    const category = DESCRIPTOR_BY_SLUG.get(slug);
    return category ? { kind: 'descriptor', category } : { kind: 'genre' };
  }

  function getItems(field) {
    if (!field) return [];
    return [...field.querySelectorAll('.page_object_main_info_link')]
      .filter(el => genreLink(el))
      .map(el => el.cloneNode(true));
  }

  function emptyGroups() {
    const descriptors = new Map();
    for (const id of CATEGORY_ORDER) descriptors.set(id, []);
    // descriptorsFlat keeps every descriptor in page order for the simple view.
    return { genre: [], descriptors, descriptorsFlat: [] };
  }

  function groupItems(items, weight) {
    const groups = emptyGroups();

    for (const item of items) {
      item.classList.remove('comma_separated');
      item.classList.add(weight === 'primary' ? 'gw-primary-item' : 'gw-influence-item');

      const result = classifyItem(item);

      if (result.kind === 'descriptor') {
        groups.descriptors.get(result.category).push(item);
        groups.descriptorsFlat.push(item);
      } else {
        groups.genre.push(item);
      }
    }

    return groups;
  }

  /* ------------------------------------------------------------------ *
   * View mode (remembered per reader, in localStorage)
   * ------------------------------------------------------------------ */

  const VIEW_STORE_KEY = 'gwSplitViewMode';
  const VIEW_MODES = [
    { id: 'detailed', label: 'Detailed', title: 'Genres and descriptors, descriptors split into categories' },
    { id: 'simple', label: 'Simple', title: 'Primary/secondary genres and descriptors only' }
  ];

  function readViewMode() {
    try {
      const stored = localStorage.getItem(VIEW_STORE_KEY);
      if (VIEW_MODES.some(m => m.id === stored)) return stored;
    } catch {
      /* storage blocked - fall through to the default */
    }
    return DEFAULT_VIEW;
  }

  function writeViewMode(mode) {
    try {
      localStorage.setItem(VIEW_STORE_KEY, mode);
    } catch {
      /* storage blocked - the choice just won't survive a reload */
    }
  }

  let viewMode = readViewMode();

  // Every tag block the script has taken over, so a switch re-renders them all.
  const blocks = [];

  function setViewMode(mode) {
    if (mode === viewMode) return;
    viewMode = mode;
    writeViewMode(mode);
    for (const block of blocks) renderBlock(block);
  }

  // Re-sort every block from the (hidden) original fields after the list changes.
  function regroupAll() {
    for (const block of blocks) {
      block.primaryGroups = groupItems(getItems(block.primaryField), 'primary');
      block.influenceGroups = groupItems(getItems(block.influenceField), 'influence');
      renderBlock(block);
    }
  }

  /* ------------------------------------------------------------------ *
   * "Vote on genres" button
   *
   * The site's own button is moved (not copied), so it keeps its
   * javascript:RYMcollectiveVoting.open(...) handler. A reference is kept
   * so it can be re-attached each time the tags are re-rendered.
   * ------------------------------------------------------------------ */

  let voteButton = null;

  function getVoteButton() {
    if (!MOVE_GENRE_VOTE_BUTTON) return null;
    if (voteButton) return voteButton;

    const found = [...document.querySelectorAll('.page_object_contributions_contribute_links a')]
      .find(a => (a.getAttribute('href') || '').includes('RYMcollectiveVoting.open') ||
                 /vote on genres/i.test(a.textContent));
    if (!found) return null;

    found.classList.remove('btn', 'flat_btn');
    found.classList.add('gw-genre-vote-btn');
    found.textContent = GENRE_VOTE_LABEL;
    found.title = 'Vote on genres';
    voteButton = found;
    return voteButton;
  }

  // Put the button beside whichever heading introduces the genres in the
  // current view; fall back to the view switcher, then to the first heading.
  function placeVoteButton(parts) {
    const button = getVoteButton();
    if (!button) return;

    const find = selector => {
      for (const part of parts) {
        if (part.matches(selector)) return part;
        const hit = part.querySelector(selector);
        if (hit) return hit;
      }
      return null;
    };

    const target =
      find('.gw-group-genres > .gw-group-header') ||
      find('.gw-primary-genres > .gw-split-header') ||
      find('.gw-influence-genres > .gw-split-header') ||
      find('.gw-view-switch') ||
      find('.page_object_main_info_hdr');

    if (target) target.appendChild(button);
  }

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */

  function makeHeader(text, className) {
    const header = document.createElement('div');
    header.className = `page_object_main_info_hdr ${className}`;
    header.textContent = text;
    return header;
  }

  function makeLine(items, lineClass) {
    const line = document.createElement('div');
    line.className = `page_object_main_info_field gw-split-field ${lineClass}`;

    if (!items.length) {
      const placeholder = document.createElement('span');
      placeholder.className = 'gw-empty';
      placeholder.textContent = EMPTY_PLACEHOLDER;
      line.appendChild(placeholder);
      return line;
    }

    for (const item of items) {
      line.appendChild(item);
      line.appendChild(document.createTextNode(' '));
    }

    return line;
  }

  // A section: optional sub-heading, the bold primary line, and - when there
  // are any - the influence tags on their own line underneath.
  function makeSection(label, primaryItems, influenceItems, className) {
    const wrapper = document.createElement('div');
    wrapper.className = `gw-split-section ${className}`;

    if (label) wrapper.appendChild(makeHeader(label, 'gw-split-header'));

    // Keep the primary line whenever there is nothing below it to stand in
    // for it, so an empty section still shows its placeholder.
    if (primaryItems.length || !influenceItems.length) {
      wrapper.appendChild(makeLine(primaryItems, 'gw-line-primary'));
    }

    if (influenceItems.length) {
      wrapper.appendChild(makeLine(influenceItems, 'gw-line-influence'));
    }

    return wrapper;
  }

  function makeGroup(title, className, sections) {
    const group = document.createElement('div');
    group.className = `gw-split-group ${className}`;
    group.appendChild(makeHeader(title, 'gw-group-header'));
    for (const section of sections) group.appendChild(section);
    return group;
  }

  function makeViewSwitcher() {
    const bar = document.createElement('div');
    bar.className = 'gw-view-switch';

    const caption = document.createElement('span');
    caption.className = 'gw-view-caption';
    caption.textContent = 'View:';
    bar.appendChild(caption);

    VIEW_MODES.forEach((mode, index) => {
      if (index) {
        const divider = document.createElement('span');
        divider.className = 'gw-view-divider';
        divider.textContent = '/';
        bar.appendChild(divider);
      }

      const option = document.createElement('a');
      option.className = 'gw-view-option' + (mode.id === viewMode ? ' gw-view-active' : '');
      option.href = '#';
      option.textContent = mode.label;
      option.title = mode.title;
      option.addEventListener('click', event => {
        event.preventDefault();
        setViewMode(mode.id);
      });
      bar.appendChild(option);
    });

    return bar;
  }

  /* ---- the two layouts ---- */

  function buildDetailedView(primaryGroups, influenceGroups) {
    const genresGroup = makeGroup(GENRES_HEADING, 'gw-group-genres', [
      makeSection(null, primaryGroups.genre, influenceGroups.genre, 'gw-genres')
    ]);

    const descriptorSections = [];

    for (const categoryId of CATEGORY_ORDER) {
      const primaryItems = primaryGroups.descriptors.get(categoryId) || [];
      const influenceItems = SHOW_INFLUENCE_DESCRIPTORS
        ? (influenceGroups.descriptors.get(categoryId) || [])
        : [];

      if (!SHOW_EMPTY_CATEGORIES && !primaryItems.length && !influenceItems.length) continue;

      descriptorSections.push(makeSection(
        CATEGORY_LABELS.get(categoryId).toUpperCase(),
        primaryItems,
        influenceItems,
        `gw-descriptor-category gw-descriptors-${categoryId}`
      ));
    }

    const descriptorsGroup = makeGroup(
      DESCRIPTORS_HEADING,
      'gw-group-descriptors',
      descriptorSections
    );

    return [genresGroup, descriptorsGroup];
  }

  // The layout this script used before descriptors were split into categories.
  function buildSimpleView(primaryGroups, influenceGroups) {
    const sections = [];

    if (primaryGroups.genre.length) {
      sections.push(makeSection('PRIMARY GENRES', primaryGroups.genre, [], 'gw-primary-genres'));
    }

    if (influenceGroups.genre.length) {
      sections.push(makeSection('SECONDARY GENRES', [], influenceGroups.genre, 'gw-influence-genres'));
    }

    if (primaryGroups.descriptorsFlat.length) {
      sections.push(makeSection(
        'PRIMARY DESCRIPTORS',
        primaryGroups.descriptorsFlat,
        [],
        'gw-primary-descriptors'
      ));
    }

    if (SHOW_INFLUENCE_DESCRIPTORS && influenceGroups.descriptorsFlat.length) {
      sections.push(makeSection(
        'SECONDARY DESCRIPTORS',
        [],
        influenceGroups.descriptorsFlat,
        'gw-influence-descriptors'
      ));
    }

    return sections;
  }

  /* ---- (re)painting one tag block ---- */

  function renderBlock(block) {
    for (const node of block.rendered) node.remove();
    block.rendered = [];

    const parts = viewMode === 'simple'
      ? buildSimpleView(block.primaryGroups, block.influenceGroups)
      : buildDetailedView(block.primaryGroups, block.influenceGroups);

    if (SHOW_VIEW_SWITCHER) parts.unshift(makeViewSwitcher());
    if (!parts.length) return;

    // Only the first tag block on the page gets the vote button.
    if (block === blocks[0]) placeVoteButton(parts);

    block.anchor.before(...parts);
    block.rendered = parts;
  }

  function previousHeader(field, label) {
    const prev = field?.previousElementSibling;
    if (!prev?.classList.contains('page_object_main_info_hdr')) return null;
    if (label && prev.textContent.trim().toLowerCase() !== label.toLowerCase()) return null;
    return prev;
  }

  // Every block, by the container it lives in, so a container the site
  // redraws (after a genre vote, say) can be found and rebuilt.
  const blockByContainer = new Map();

  // Prefer a field the site has just put in, then the one this block already
  // tracks (so a stale hidden copy left beside it is never picked up and
  // mistaken for a change), then whatever is there.
  function findField(container, cls, known) {
    return (
      container.querySelector(`:scope > .${cls}:not(.gw-original-hidden)`) ||
      (known && known.parentNode === container ? known : null) ||
      container.querySelector(`:scope > .${cls}`)
    );
  }

  function fieldSignature(...fields) {
    return fields
      .map(f => (f ? f.textContent.replace(/\s+/g, ' ').trim() : ''))
      .join('\u0000');
  }

  function splitInfoContainer(container) {
    // Until the descriptor list has loaded once, the site's own layout stays.
    if (!listsLoaded) return;
    if (!container) return;

    const existing = blockByContainer.get(container);

    // Marked, but not by this copy: another copy of the script (the
    // userscript in Tampermonkey, which can't see window.__gwSplitLoaded
    // from its sandbox) already owns this container. Leave it alone, as
    // every version before 1.2.1 did.
    if (!existing && container.dataset[SCRIPT_MARK]) return;

    const primaryField = findField(container, 'main_info_field_genres', existing?.primaryField);
    const influenceField = findField(container, 'main_info_field_sec_genres', existing?.influenceField);
    if (!primaryField && !influenceField) return;

    const signature = fieldSignature(primaryField, influenceField);
    let slot = blocks.length;

    if (existing) {
      const unchanged =
        existing.signature === signature &&
        existing.rendered.every(node => node.isConnected) &&
        [primaryField, influenceField].every(f => !f || f.classList.contains('gw-original-hidden'));
      if (unchanged) return;

      // The site has redrawn or replaced the tags: drop what was built from
      // the old ones and rebuild in the same slot (blocks[0] owns the vote
      // button, which renderBlock re-attaches).
      for (const node of existing.rendered) node.remove();
      slot = blocks.indexOf(existing);
    }

    const primaryHeader = previousHeader(primaryField, 'Genres');
    const influenceHeader = previousHeader(influenceField, 'Influences');

    const block = {
      container,
      primaryField,
      influenceField,
      anchor: primaryHeader || primaryField || influenceHeader || influenceField,
      primaryGroups: groupItems(getItems(primaryField), 'primary'),
      influenceGroups: groupItems(getItems(influenceField), 'influence'),
      signature,
      rendered: []
    };

    // The originals are hidden rather than removed: the tags are cloned out of
    // them (again, if the list updates), and keeping them in the DOM leaves the
    // page intact for anything else that reads those fields.
    for (const node of [primaryHeader, primaryField, influenceHeader, influenceField]) {
      node?.classList.add('gw-original-hidden');
    }

    container.dataset[SCRIPT_MARK] = '1';
    blocks[slot] = block;
    blockByContainer.set(container, block);
    renderBlock(block);
  }

  function splitGenres() {
    // Forget blocks whose container the site has thrown away, so a stale one
    // can't sit in blocks[0] and take the vote button with it.
    for (let i = blocks.length - 1; i >= 0; i--) {
      if (!blocks[i].container.isConnected) {
        blockByContainer.delete(blocks[i].container);
        blocks.splice(i, 1);
      }
    }

    document
      .querySelectorAll('.page_object_main_info_items')
      .forEach(splitInfoContainer);
  }

  function addCss() {
    if (document.getElementById('gw-split-genres-css')) return;

    const style = document.createElement('style');
    style.id = 'gw-split-genres-css';
    style.textContent = `
      /* Primary tags stay bold wherever they appear; influence tags do not. */
      .gw-split-field .gw-primary-item {
        font-weight: bold;
      }

      /* Influence tags read as secondary: lighter weight, slightly smaller. */
      .gw-split-field .gw-influence-item {
        font-weight: normal;
        font-size: 0.9em;
      }

      /* GENRES / DESCRIPTORS block headings. */
      .gw-group-header {
        text-transform: uppercase;
        letter-spacing: 0.06em;
        font-weight: bold;
        opacity: 1;
        margin-top: 1.1em;
        margin-bottom: 0.25em;
      }

      /* The first block (GENRES) needs no gap above it. :first-of-type can't
         be used: the view switcher before it is a div too. */
      .gw-view-switch + .gw-split-group > .gw-group-header {
        margin-top: 0;
      }

      /* Per-category sub-headings sit a step below the block headings. */
      .gw-split-header {
        text-transform: uppercase;
        letter-spacing: 0.02em;
        font-size: 0.92em;
        opacity: 0.75;
        margin-top: 0.45em;
      }

      .gw-split-section {
        margin-bottom: 0.35em;
      }

      .gw-split-field {
        line-height: 1.35;
      }

      .gw-split-field .page_object_main_info_link {
        display: inline;
        margin-right: 0.35em;
      }

      /* The secondary line under the genres. */
      .gw-line-influence {
        margin-top: 0.1em;
      }

      .gw-empty {
        opacity: 0.4;
      }

      /* The original Glitchwave fields stay in the DOM, just out of sight. */
      .gw-original-hidden {
        display: none !important;
      }

      /* View switcher */
      .gw-view-switch {
        font-size: 0.8em;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        opacity: 0.65;
        margin-bottom: 0.5em;
      }

      .gw-view-switch .gw-view-caption {
        margin-right: 0.35em;
      }

      .gw-view-switch .gw-view-divider {
        margin: 0 0.3em;
        opacity: 0.5;
      }

      .gw-view-switch .gw-view-option {
        cursor: pointer;
        text-decoration: none;
      }

      .gw-view-switch .gw-view-option:hover {
        text-decoration: underline;
      }

      .gw-view-switch .gw-view-active {
        font-weight: bold;
        text-decoration: none;
        cursor: default;
        color: inherit;
      }

      /* "Vote on genres" button, moved up beside the genres heading. */
      .gw-genre-vote-btn {
        display: inline-block;
        margin-left: 0.6em;
        padding: 0.05em 0.55em;
        font-size: 0.8rem;
        font-weight: normal;
        letter-spacing: normal;
        text-transform: none;
        line-height: 1.5;
        border-radius: 3px;
        background: rgba(0, 0, 0, 0.07);
        text-decoration: none !important;
        vertical-align: middle;
        cursor: pointer;
      }

      .gw-genre-vote-btn:hover {
        background: rgba(0, 0, 0, 0.14);
      }

      html.theme_night .gw-genre-vote-btn {
        background: rgba(255, 255, 255, 0.08);
      }

      html.theme_night .gw-genre-vote-btn:hover {
        background: rgba(255, 255, 255, 0.16);
      }
    `;
    document.head.appendChild(style);
  }

  addCss();
  const cached = loadCachedList();
  splitGenres();

  // Batch bursts of DOM changes (this script's own renders, the voting
  // dialog) into at most one check per frame.
  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      splitGenres();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Only bother the site from pages that actually have tags to sort.
  if (!isFresh(cached) && document.querySelector('.main_info_field_genres, .main_info_field_sec_genres')) {
    refreshLists();
  }
})();
