/*
 * EvenBetterGlitchwave - settings schema
 *
 * The one list of modules and their user-facing options. Read by the
 * options page (options.html) to build its form, and by ebgw-common.js on
 * Glitchwave pages to hand each module its settings. Adding an option:
 * add it here, then read it in the module from the object EBGW.start()
 * returns (S.<key>).
 *
 * fingerprint: a selector for an element each copy of the module puts on
 * the page exactly once. Two of them (or one already there before the
 * module starts) means another copy - usually the old userscript - is
 * running as well. Modules that never existed as a userscript leave both
 * userscript and fingerprint out.
 *
 * defaultEnabled: false makes a module opt-in (off until switched on).
 *
 * Loaded into several content-script entries on the same page, so it must
 * be safe to run more than once.
 */

(() => {
  'use strict';
  if (globalThis.EBGW_SCHEMA) return;

  const bool = (key, label, def, help) => ({ key, label, type: 'bool', default: def, help });
  const number = (key, label, def, min, max, help) => ({ key, label, type: 'number', default: def, min, max, help });
  const text = (key, label, def, pattern, help) => ({ key, label, type: 'text', default: def, pattern, help });

  const modules = [
    {
      id: 'theme-toggle',
      label: 'Header theme toggle',
      description: 'Sun/moon button in the header that switches between the light and night themes.',
      userscript: 'Glitchwave: Header Theme Toggle',
      fingerprint: '.gwt-toggle',
      options: [
        bool('hideFloatingCircle', "Hide the site's floating theme circle", true,
          'It comes back on layouts where the header button is hidden, so there is always a toggle.')
      ]
    },
    {
      id: 'chart-genre-vote',
      label: 'Vote buttons on charts',
      description: '"Vote on genres" button on every chart card, opening the voting dialog in place.',
      userscript: 'Glitchwave: Genre Vote Buttons on Charts',
      fingerprint: '#gwv-style',
      options: []
    },
    {
      id: 'categorised-descriptors',
      label: 'Categorised descriptors',
      description: 'Game pages: one GENRES block and a DESCRIPTORS block split into categories.',
      userscript: 'Glitchwave: Separate Primary/Influence Genres and Categorised Descriptors',
      fingerprint: '#gw-split-genres-css',
      options: [
        bool('showViewSwitcher', 'Show the Detailed / Simple switcher', true),
        bool('showEmptyCategories', 'Show descriptor categories the game has no tags in', true),
        bool('showInfluenceDescriptors', 'Include descriptors from Influences', true),
        bool('moveGenreVoteButton', 'Move "Vote on genres" up beside the genres heading', true)
      ]
    },
    {
      id: 'quick-links',
      label: 'Quick links',
      description: 'Game pages: search links to the game on other sites. Nothing is fetched.',
      options: [
        bool('hltb', 'HowLongToBeat', true),
        bool('pcgw', 'PCGamingWiki', true),
        bool('protondb', 'ProtonDB', true),
        bool('itad', 'IsThereAnyDeal', true),
        bool('backloggd', 'Backloggd', true),
        bool('mobygames', 'MobyGames', true),
        bool('wikipedia', 'Wikipedia', false),
        bool('pcLinksOnlyForPc', 'PCGamingWiki and ProtonDB only for games on PC', true)
      ]
    },
    {
      id: 'hover-preview',
      label: 'Hover preview',
      description: 'Rest the mouse on any game link to see its cover, rating, genres and platforms.',
      defaultEnabled: false,
      options: [
        number('delayMs', 'Wait before loading a preview (ms)', 600, 250, 3000,
          'Each preview loads the game’s page once; this keeps a quick sweep across a chart from loading anything.'),
        number('maxPerMinute', 'Previews loaded per minute at most', 15, 1, 60,
          'Previews already seen come from a cache and don’t count.'),
        number('maxGenres', 'Genres shown', 6, 1, 20)
      ]
    },
    {
      id: 'genre-index',
      label: 'Searchable genre index',
      description: 'The genre list as searchable rows with each genre’s real subgenre tree.',
      userscript: 'Glitchwave: Searchable Genre Index',
      fingerprint: '#gwi-style',
      options: [
        bool('fetchPages', "Load a genre's own page when its row is opened", true,
          'Gives the real nested subgenre tree. One request per genre, cached for a week.'),
        number('maxResults', 'Search results shown at most', 40, 5, 200)
      ]
    },
    {
      id: 'genre-load-all',
      label: 'Load all pages + instant filter',
      description: 'Genre pages: merge every page of the game list, then filter and sort it instantly.',
      userscript: 'Glitchwave: Load All Pages + Instant Sort/Filter',
      fingerprint: '#gwl-style',
      options: [
        bool('interceptSiteSort', 'Column headers sort the merged list in place', true,
          'Only once every page is merged; before that they keep the site’s own sort.'),
        bool('interceptPageNav', 'Stop the pager leaving once every page is merged', true),
        number('requestDelayMs', 'Pause between page requests (ms)', 700, 300, 5000,
          'Raise this if Glitchwave starts rate-limiting you.')
      ]
    },
    {
      id: 'releases-by-year',
      label: 'Releases by year chart',
      description: 'On-demand bar chart of releases per year on genre, platform and company pages.',
      userscript: 'Glitchwave: Releases by Year (Genres, Platforms & Companies)',
      fingerprint: '#gwyg',
      options: [
        number('concurrency', 'Pages fetched at once', 3, 1, 5, 'Keep this modest.')
      ]
    },
    {
      id: 'profile-enhancer',
      label: 'Profile enhancer',
      description: 'User profiles: rating stats, a collage without repeats, linked genres and tags.',
      userscript: 'Glitchwave: Profile Enhancer',
      fingerprint: '.gwp-stats-wrap',
      options: [
        bool('showRatingStats', 'Rating stats under the rating chart', true),
        bool('dedupeCollage', 'Replace repeated games in the cover collage', true),
        bool('fetchExtraCovers', 'Fetch more covers for the collage when needed', true,
          'One request per profile visit.'),
        bool('linkGenres', 'Link collection genres to their genre pages', true),
        bool('linkTags', 'Link collection tags to the filtered collection', true)
      ]
    },
    {
      id: 'store-autofill',
      label: 'New game autofill',
      description: 'Paste a SteamDB, Steam, App Store, Google Play, itch.io or GOG link into the New game form.',
      userscript: 'Glitchwave: Autofill New Game from SteamDB',
      fingerprint: '#gwsf',
      options: [
        bool('splitEdition', 'Move "… Edition" into the Edition name field', true),
        bool('stripDescriptive', 'Drop descriptive subtitles and add the full name as an AKA', true),
        bool('fixCaps', 'Turn SHOUTING titles into regular capitalisation', true),
        bool('stripTrademarks', 'Drop ™ / ® / © from titles', true),
        text('appleDefaultCountry', 'App Store region when the link has none', 'us', '^[a-z]{2}$',
          'Two-letter code, e.g. us, gb, jp.'),
        bool('appleCompatiblePlatforms', 'Count every compatible Apple device as a platform', true,
          'An iPhone game that also runs on Apple-silicon Macs and Vision Pro gets iOS + Mac + visionOS.')
      ]
    }
  ];

  const global = [
    bool('warnDuplicates', 'Warn when a module is also running as a userscript', true,
      'The extension then steps aside for that module on that page, so nothing is drawn twice.')
  ];

  globalThis.EBGW_SCHEMA = Object.freeze({ storageKey: 'ebgw', modules, global });
})();
