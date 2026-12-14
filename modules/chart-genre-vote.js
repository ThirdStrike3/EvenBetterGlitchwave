/*
 * EvenBetterGlitchwave - Genre vote buttons on charts
 *
 * Adds a "Vote on genres" button to every game on Glitchwave chart pages.
 * Click it to open Glitchwave's genre voting dialog in place, without
 * leaving the chart.
 *
 * Runs in the page's MAIN world (see manifest.json) so it can call the
 * site's own RYMcollectiveVoting code.
 *
 * Ported from the userscript "Glitchwave: Genre Vote Buttons on Charts" 1.0.0
 * by Adam Whiteley. MIT licence.
 */

(async () => {
  'use strict';

  // On/off and the duplicate-copy check: see ebgw-common.js.
  if (!(await window.EBGW.start('chart-genre-vote'))) return;

  /* ------------------------------------------------------------------ *
   * How it works
   *
   * Each chart card has an id like "chart_card_game_12050". The game page's
   * own "Vote on genres" button calls
   *   RYMcollectiveVoting.open('game', 12050, 'primary_genre,secondary_genre')
   * and chart pages load that same code, so we call it straight from the chart.
   *
   * If the voting code isn't available for some reason, the button is also a
   * real link to the game page with #gw-vote-genres on the end. This script
   * opens the dialog automatically when it sees that on a game page. The same
   * link is used for middle-click / ctrl-click, so you can queue up several
   * games in background tabs.
   * ------------------------------------------------------------------ */

  const HASH = '#gw-vote-genres';
  const FIELDS = 'primary_genre,secondary_genre';

  function voting() {
    const v = window.RYMcollectiveVoting;
    return v && typeof v.open === 'function' ? v : null;
  }

  function openVote(object, id) {
    const v = voting();
    if (!v) return false;
    try {
      v.open(object, Number(id), FIELDS);
      return true;
    } catch (err) {
      console.error('[gw-vote]', err);
      return false;
    }
  }

  // The site's min.js loads async, so wait until the voting code exists.
  function whenVotingReady(cb, timeoutMs = 15000) {
    const start = Date.now();
    (function tick() {
      if (voting()) return cb();
      if (Date.now() - start > timeoutMs) {
        console.warn('[gw-vote] RYMcollectiveVoting never appeared');
        return;
      }
      setTimeout(tick, 200);
    })();
  }

  /* ------------------------------------------------------------------ *
   * Game page: open the dialog when we arrived via the fallback link
   * ------------------------------------------------------------------ */

  if (/^\/game\//.test(location.pathname)) {
    if (location.hash !== HASH) return;

    let object = null;
    let id = null;

    // Preferred: the page's own "Vote on genres" link.
    const own = document.querySelector('a[href*="RYMcollectiveVoting.open"]');
    const m = own && own.getAttribute('href').match(/open\(\s*['"](\w+)['"]\s*,\s*(\d+)/);
    if (m) {
      object = m[1];
      id = m[2];
    } else {
      // Backup: the "[Game12050]" shortcut box in the header.
      const sc = document.querySelector('.page_object_shortcut input');
      const s = sc && sc.value.match(/^\[(\w+?)(\d+)\]$/);
      if (s) {
        object = s[1].toLowerCase();
        id = s[2];
      }
    }
    if (!object || !id) return;

    whenVotingReady(() => {
      if (openVote(object, id)) {
        // Remove the hash so a reload doesn't open the dialog again.
        history.replaceState(null, '', location.pathname + location.search);
      }
    });
    return;
  }

  /* ------------------------------------------------------------------ *
   * Chart page: add a button to every card
   * ------------------------------------------------------------------ */

  const CARD_RE = /^chart_card_([a-z_]+?)_(\d+)$/;

  function decorate(card) {
    if (card.dataset.gwvDone) return;
    const m = card.id.match(CARD_RE);
    if (!m) return;
    card.dataset.gwvDone = '1';

    const [, object, id] = m;
    const titleLink = card.querySelector('.chart_title a[href]');
    const title = titleLink ? titleLink.textContent.trim() : '';
    const href = titleLink
      ? new URL(titleLink.getAttribute('href'), location.origin).pathname + HASH
      : `javascript:void(0)`;

    const btn = document.createElement('a');
    btn.className = 'gwv-btn';
    btn.href = href;
    btn.title = title ? `Vote on genres for ${title}` : 'Vote on genres';
    btn.textContent = 'Vote on genres';

    btn.addEventListener('click', e => {
      // Leave modified clicks to the browser (new tab / window).
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (openVote(object, id)) e.preventDefault();
      // Otherwise follow the link; the game page opens the dialog itself.
    });

    const row = document.createElement('div');
    row.className = 'gwv-row';
    row.appendChild(btn);

    // Add it as its own line under the genre list. Putting it inside the list
    // would make it the last child and could leave a stray comma after the
    // final genre.
    const genres = card.querySelector('.chart_genres');
    const top = card.querySelector('.chart_card_top');
    if (genres && genres.parentNode) genres.parentNode.insertBefore(row, genres.nextSibling);
    else if (top) top.appendChild(row);
    else card.appendChild(row);
  }

  function decorateAll(root = document) {
    root.querySelectorAll('.chart_card[id^="chart_card_"]').forEach(decorate);
  }

  function addCss() {
    if (document.getElementById('gwv-style')) return;
    const style = document.createElement('style');
    style.id = 'gwv-style';
    style.textContent = `
      .gwv-row { margin-top: 4px; }

      .gwv-btn,
      .gwv-btn:link,
      .gwv-btn:visited {
        --gwv-accent: #840505;
        display: inline-block;
        font-size: 0.8em;
        line-height: 1.6;
        padding: 0 7px;
        border: 1px solid var(--gwv-accent);
        border-radius: 3px;
        color: var(--gwv-accent);
        text-decoration: none;
        white-space: nowrap;
        opacity: 0.75;
      }
      .gwv-btn:hover,
      .gwv-btn:focus-visible {
        opacity: 1;
        background: var(--gwv-accent);
        color: #fff;
      }

      /* Glitchwave sets this class on <html> from its own theme switcher. */
      html.theme_night .gwv-btn { --gwv-accent: #d22c2c; }
    `;
    document.head.appendChild(style);
  }

  addCss();
  decorateAll();

  // Catch cards added later (e.g. if the chart re-renders without a reload).
  const root = document.getElementById('page_chart_main') || document.body;
  // One pass per frame at most, however many nodes change (including the
  // buttons this script adds).
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      decorateAll(root);
    });
  }).observe(root, { childList: true, subtree: true });
})();
