/*
 * EvenBetterGlitchwave - Quick links
 *
 * Game pages: a row of search links to other game sites (HowLongToBeat,
 * PCGamingWiki, ProtonDB, IsThereAnyDeal, Backloggd, MobyGames, Wikipedia),
 * built from the game's title. Nothing is fetched; the links are plain
 * searches on those sites, opened in a new tab.
 *
 * Title and platforms come from the page's own JSON-LD block (the
 * <script type="application/ld+json"> Glitchwave puts on every game page),
 * falling back to the <h1> on pages that have none.
 */

(async () => {
  'use strict';

  // Main game pages only, not /game/<slug>/release/... or /reviews/.
  if (!/^\/game\/[^/]+\/?$/.test(location.pathname)) return;

  const S = await window.EBGW.start('quick-links');
  if (!S) return;

  const ROW_ID = 'ebgw-quick-links';
  if (document.getElementById(ROW_ID)) return;

  // Platforms that count as "PC" for the PC-only sites.
  const PC_PLATFORMS = /^(Windows|Linux|Linux\/Unix|Macintosh|macOS|SteamOS|DOS|MS-DOS|PC)\b/i;

  const SITES = [
    { key: 'hltb', label: 'HowLongToBeat', url: q => `https://howlongtobeat.com/?q=${q}` },
    { key: 'pcgw', label: 'PCGamingWiki', pc: true, url: q => `https://www.pcgamingwiki.com/w/index.php?search=${q}` },
    { key: 'protondb', label: 'ProtonDB', pc: true, url: q => `https://www.protondb.com/search?q=${q}` },
    { key: 'itad', label: 'IsThereAnyDeal', url: q => `https://isthereanydeal.com/search/?q=${q}` },
    { key: 'backloggd', label: 'Backloggd', url: q => `https://www.backloggd.com/search/games/${q}/` },
    { key: 'mobygames', label: 'MobyGames', url: q => `https://www.mobygames.com/search/?q=${q}` },
    { key: 'wikipedia', label: 'Wikipedia', url: q => `https://en.wikipedia.org/w/index.php?search=${q}` }
  ];

  function pageData() {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const d = JSON.parse(s.textContent);
        if (d && d['@type'] === 'VideoGame' && d.name) return d;
      } catch { /* not ours */ }
    }
    return null;
  }

  const data = pageData();
  const h1 = document.querySelector('.page_object_header_title');
  const title = (data?.name || h1?.firstChild?.textContent || h1?.textContent || '').trim();
  if (!title) return;

  const platforms = Array.isArray(data?.gamePlatform) ? data.gamePlatform : [];
  // No platform list (no JSON-LD) - don't guess, show everything.
  const isPc = !platforms.length || platforms.some(p => PC_PLATFORMS.test(p));

  const q = encodeURIComponent(title);
  const shown = SITES.filter(site => S[site.key] && !(site.pc && S.pcLinksOnlyForPc && !isPc));
  if (!shown.length) return;

  const style = document.createElement('style');
  style.textContent = `
    #${ROW_ID} { margin: .9em 0 .4em; font-size: .9em; line-height: 1.9; }
    #${ROW_ID} .ebgw-ql-hdr { display: block; font-weight: bold; text-transform: uppercase;
      letter-spacing: .03em; font-size: .85em; opacity: .75; margin-bottom: .15em; }
    #${ROW_ID} a { display: inline-block; margin: 0 .35em .3em 0; padding: .05em .55em;
      border: 1px solid rgba(128,128,128,.4); border-radius: 3px; text-decoration: none; white-space: nowrap; }
    #${ROW_ID} a:hover { border-color: currentColor; }
  `;
  document.head.appendChild(style);

  const row = document.createElement('div');
  row.id = ROW_ID;
  const hdr = document.createElement('span');
  hdr.className = 'ebgw-ql-hdr';
  hdr.textContent = 'Elsewhere';
  row.appendChild(hdr);

  for (const site of shown) {
    const a = document.createElement('a');
    a.href = site.url(q);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = site.label;
    a.title = `Search ${site.label} for “${title}”`;
    row.appendChild(a);
  }

  // Under the genres/influences block; else under the header.
  const items = document.querySelector('.page_object_main_info_items');
  if (items) items.after(row);
  else (document.querySelector('.page_object_main_info') || document.querySelector('#page_object_header'))
    ?.after(row);
})();
