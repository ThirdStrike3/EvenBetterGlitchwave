/*
 * EvenBetterGlitchwave - Autofill a new game from a store link
 *
 * Adds a box to the top of Glitchwave's "New game" form: paste a store link
 * (SteamDB, Steam, Apple App Store, Google Play, itch.io or GOG) and it
 * fills the title (with regular capitalisation and sort word), platforms,
 * release date, media, multiplayer attributes and meta-comments, and gives
 * one-click searches for the developer and publisher.
 *
 * Ported from the userscript "Glitchwave: Autofill New Game from SteamDB"
 * 2.7.0 by Adam Whiteley. MIT licence.
 *
 * The userscript used GM_xmlhttpRequest to read the store sites. In the
 * extension those requests go through store-autofill-bridge.js (isolated
 * world) to background.js, which may only fetch the store hosts listed in
 * manifest.json. Everything else is unchanged.
 */

(async () => {
  'use strict';

  // Settings, on/off and the duplicate-copy check: see ebgw-common.js.
  const S = await window.EBGW.start('store-autofill');
  if (!S) return;

  /* ------------------------------------------------------------------ *
   * Options (the true/false ones and the App Store region are set on the
   * extension's options page)
   * ------------------------------------------------------------------ */

  // Leading articles skipped when choosing the sort word
  // ("The Legend of Zelda" sorts under "Legend", "Das Boot" under "Boot").
  // Names are never skipped: "Sid Meier's ..." sorts under "Sid".
  const SORT_ARTICLES = ['the', 'a', 'an', 'das', 'der', 'le', 'la', 'les', 'el', 'los', 'las'];

  // Move "... Definitive Edition" / "GOTY Edition" etc. from the store
  // title into the Edition name field.
  const SPLIT_EDITION = S.splitEdition;

  // Drop descriptive titles ("Game Name: A Tactical RPG") from the title and
  // add the full store name as an AKA, as the standards ask.
  const STRIP_DESCRIPTIVE = S.stripDescriptive;

  // Turn SHOUTING titles into regular capitalisation
  // ("DANGANRONPA" -> "Danganronpa").
  const FIX_CAPS = S.fixCaps;

  // All-caps words that are real acronyms and must stay as they are.
  // Roman numerals and words containing digits are always kept too.
  const KEEP_CAPS = [
    'NBA', 'NFL', 'NHL', 'MLB', 'PGA', 'WWE', 'WWF', 'UFC', 'FIFA', 'UEFA', 'WRC', 'MXGP', 'F1',
    'XCOM', 'RPG', 'JRPG', 'MMO', 'MMORPG', 'FPS', 'RTS', 'VR', 'AR', 'HD', 'DX', 'EX', 'GT', 'GTA',
    'TV', 'USA', 'UK', 'EU', 'UN', 'NATO', 'FBI', 'CIA', 'SWAT', 'DLC', 'AI', 'OK', 'DJ', 'PC',
    'BMX', 'ATV', 'MX', 'SNK', 'SEGA', 'NEC', 'TT', 'DOA', 'KOF', 'RC', 'CSI', 'NCIS', 'WW', 'WWII', 'WWI'
  ];

  // Drop ™ / ® / © from store titles (Glitchwave standards don't use them).
  const STRIP_TRADEMARKS = S.stripTrademarks;

  // Try to auto-pick "English" in the title-language picker.
  const AUTO_TITLE_LANGUAGE = 'English';

  // App Store region used when the link doesn't include one (/gb/, /jp/ ...).
  const APPLE_DEFAULT_COUNTRY = S.appleDefaultCountry;

  // Count every device in the App Store page's "Compatibility" list, so an
  // iPhone/iPad game that also runs on Apple-silicon Macs and Vision Pro gets
  // iOS + Mac + visionOS (what Glitchwave moderators ask for). Set to false
  // to only count natively built versions.
  const APPLE_COMPATIBLE_PLATFORMS = S.appleCompatiblePlatforms;

  /* ------------------------------------------------------------------ *
   * Page guard
   * ------------------------------------------------------------------ */

  const FORM = document.getElementById('game_ac');
  const CONTAINER = document.getElementById('submit_form_container');
  if (!FORM || !CONTAINER || window.__gwSteamFill) return;
  window.__gwSteamFill = true;

  const W = window;

  /* ------------------------------------------------------------------ *
   * Cross-site requests (stands in for the userscript's GM_xmlhttpRequest)
   *
   * This module runs in the page's main world, which can't read other
   * sites. It posts each request to store-autofill-bridge.js, which hands
   * it to the extension's background worker and posts the answer back.
   * ------------------------------------------------------------------ */

  const BRIDGE_REQUEST = 'ebgw:store-fetch';
  const BRIDGE_RESPONSE = 'ebgw:store-fetch-result';
  const pending = new Map();
  let nextRequestId = 1;

  window.addEventListener('message', e => {
    if (e.source !== window || e.data?.type !== BRIDGE_RESPONSE) return;
    const opts = pending.get(e.data.id);
    if (!opts) return;
    pending.delete(e.data.id);

    const { status, text, finalUrl, error } = e.data;
    if (error === 'timeout') return opts.ontimeout?.();
    if (error) return opts.onerror?.({ error });

    let response = text;
    if (opts.responseType === 'json') {
      try {
        response = JSON.parse(text);
      } catch {
        response = null;
      }
    }
    opts.onload?.({ status, responseText: text, response, finalUrl });
  });

  function GM_xmlhttpRequest(opts) {
    const id = `${Date.now()}-${nextRequestId++}`;
    pending.set(id, opts);
    window.postMessage({
      type: BRIDGE_REQUEST,
      id,
      url: opts.url,
      timeout: opts.timeout || 20000
    }, location.origin);
  }

  /* ------------------------------------------------------------------ *
   * Glitchwave form values
   * ------------------------------------------------------------------ */

  // Keys used by sources -> Glitchwave platform <option> values.
  // Add more from the platform dropdown as new sources need them.
  const PLATFORM = {
    windows:  { id: '116', label: 'Windows' },
    mac:      { id: '51',  label: 'Mac' },
    linux:    { id: '50',  label: 'Linux' },
    ios:      { id: '47',  label: 'iOS' },
    tvos:     { id: '110', label: 'tvOS' },
    visionos: { id: '162', label: 'visionOS' },
    watchos:  { id: '114', label: 'watchOS' },
    android:  { id: '9',   label: 'Android' },
    browser:  { id: '25',  label: 'Browser' }
  };

  const MEDIA = { download: '8' };

  // Keys used by sources -> release attribute checkboxes.
  const ATTRIBUTE = {
    lan:     { name: 'attribgame_release4', label: 'LAN' },
    local:   { name: 'attribgame_release2', label: 'Local' },
    hotseat: { name: 'attribgame_release3', label: 'Hotseat' },
    online:  { name: 'attribgame_release5', label: 'Online' },
    coop:    { name: 'attribgame_release9', label: 'Cooperative' },
    ffa:     { name: 'attribgame_release7', label: 'Deathmatch / FFA' },
    team:    { name: 'attribgame_release8', label: 'Team play' }
  };

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */

  const $id = id => document.getElementById(id);
  const clean = v => String(v ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  const delay = ms => new Promise(r => setTimeout(r, ms));
  const uniq = arr => [...new Set(arr.filter(Boolean))];

  function el(tag, props, children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of [].concat(children || [])) {
      if (c == null || c === false) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  // Native events reach inline handlers (onChange="uiObj(this)...") and
  // jQuery handlers alike.
  function fire(node, ...types) {
    for (const t of types) {
      const ev = t.startsWith('key')
        ? new KeyboardEvent(t, { bubbles: true, key: 'a', keyCode: 65 })
        : new Event(t, { bubbles: true });
      node.dispatchEvent(ev);
    }
  }

  function setValue(node, value, events = ['input', 'change']) {
    if (!node) return false;
    node.value = value;
    fire(node, ...events);
    return true;
  }

  function selectOption(select, value) {
    if (!select) return false;
    const opt = [...select.options].find(o => o.value === String(value));
    if (!opt) return false;
    select.value = opt.value;
    fire(select, 'change');
    return true;
  }

  function gmGet(url, type = 'text') {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: type === 'json' ? 'json' : undefined,
        timeout: 20000,
        onload: r => {
          if (r.status < 200 || r.status >= 300) return reject(new Error(`${r.status} from ${new URL(url).host}`));
          if (type === 'json') {
            try {
              resolve(r.response && typeof r.response === 'object' ? r.response : JSON.parse(r.responseText));
            } catch (e) {
              reject(e);
            }
          } else resolve(r.responseText);
        },
        onerror: () => reject(new Error(`Network error reaching ${new URL(url).host}`)),
        ontimeout: () => reject(new Error(`Timed out reaching ${new URL(url).host}`))
      });
    });
  }

  // "Snowman Games Ltd." -> "Snowman Games" (for company searches).
  function stripLegal(name) {
    let s = clean(name);
    const re = /[,\s]+(inc\.?|incorporated|llc|l\.l\.c\.|ltd\.?|limited|gmbh|s\.a\.s\.?|sas|s\.a\.|s\.l\.|s\.r\.l\.|srl|b\.v\.|bv|pty\.?|co\.?|corp\.?|corporation|k\.k\.|oy|ab|ug|plc)$/i;
    for (let prev = ''; prev !== s;) {
      prev = s;
      s = s.replace(re, '').trim();
    }
    return s || clean(name);
  }

  /* ------------------------------------------------------------------ *
   * Dates
   * ------------------------------------------------------------------ */

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // "3 July 2020 – 17:40:36 UTC", "3 Jul, 2020", "Jul 3, 2020" -> "3 Jul 2020"
  // "2020-07-03T07:00:00Z" -> "3 Jul 2020"
  // "March 2027" -> "Mar 2027"
  // "Q1 2027", "Spring 2027", "2027" -> "2027"
  // "Coming soon", "To be announced" -> '' (no date)
  function normaliseDate(raw) {
    const iso = clean(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${Number(iso[3])} ${MONTHS[Number(iso[2]) - 1]} ${iso[1]}`;

    const s = clean(raw).split(/\s[–-]\s/)[0].toLowerCase();
    const year = (s.match(/\b(\d{4})\b/) || [])[1];
    if (!year) return '';
    // Quarters, seasons and halves only pin down the year.
    if (/\b(q[1-4]|h[12]|spring|summer|autumn|fall|winter|quarter|half)\b/.test(s)) return year;
    const mon = (s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\b/) || [])[1];
    if (!mon) return year;
    const day = (s.replace(year, '').match(/\b(\d{1,2})\b/) || [])[1];
    const M = mon[0].toUpperCase() + mon.slice(1);
    return day ? `${Number(day)} ${M} ${year}` : `${M} ${year}`;
  }

  /* ================================================================== *
   * SOURCES
   *
   * Each source turns a pasted link into one common "info" object, and
   * fill() below writes that object into the form. To add a store:
   *   1. add its host(s) to host_permissions in manifest.json and to
   *      ALLOWED_HOSTS in background.js,
   *   2. add any new platform ids to PLATFORM above,
   *   3. add an entry to SOURCES with match() and load().
   *
   * match(text)  -> a key object if the link belongs to this source, else null
   * load(key)    -> Promise<info>, where info is:
   * {
   *   source:      'App Store',               shown in the status line
   *   name:        'Stardew Valley',
   *   type:        'game' | 'dlc',
   *   baseGame:    'Name (where to find it)' | null   (for DLC)
   *   developers:  ['ConcernedApe'],
   *   publishers:  ['ConcernedApe'],
   *   releaseDate: '24 Oct 2018' | 'Oct 2018' | '2018' | '',
   *   eaDate:      Early Access start, for games that have since launched,
   *   dateNote:    'where the date came from' (added to meta-comments),
   *   noDateHint:  'where to look' when the source has no date,
   *   earlyAccess: false,
   *   platforms:   ['ios', 'tvos'],            keys of PLATFORM
   *   media:       'download',                 key of MEDIA (or null)
   *   players:     { min: 1, max: 1 } | null,
   *   attributes:  ['online', 'coop'],         keys of ATTRIBUTE
   *   meta:        ['https://...', 'Apple Arcade'],  lines for meta-comments
   *   notes:       ['Apple Arcade'],           extra "Filled" lines
   *   todo:        ['...'],                    extra "Check / do by hand" lines
   *   features:    ['Game Center', ...],       shown greyed out under the result
   *   warnings:    ['...']                     shown greyed out (fetch problems)
   *   related:     [{ label, url }]            links shown under the result ("Also on")
   * }
   * ================================================================== */

  /* ---------------------------- Steam ------------------------------- */

  const STEAM_CAT = {
    multiplayer: 1, singleplayer: 2, coop: 9, mmo: 20, sharedScreen: 24, crossPlatform: 27,
    onlinePvp: 36, sharedPvp: 37, onlineCoop: 38, sharedCoop: 39, lanPvp: 47, lanCoop: 48, pvp: 49
  };
  const STEAM_ATTRIBUTES = {
    online: [STEAM_CAT.mmo, STEAM_CAT.onlinePvp, STEAM_CAT.onlineCoop],
    local: [STEAM_CAT.sharedScreen, STEAM_CAT.sharedPvp, STEAM_CAT.sharedCoop],
    lan: [STEAM_CAT.lanPvp, STEAM_CAT.lanCoop],
    coop: [STEAM_CAT.coop, STEAM_CAT.onlineCoop, STEAM_CAT.sharedCoop, STEAM_CAT.lanCoop]
  };
  const STEAM_MULTI = [1, 9, 20, 24, 27, 36, 37, 38, 39, 47, 48, 49];
  const STEAM_PVP = [STEAM_CAT.pvp, STEAM_CAT.onlinePvp, STEAM_CAT.sharedPvp, STEAM_CAT.lanPvp];

  // SteamDB sits behind Cloudflare, so this can fail; the Steam store API
  // then covers everything except the exact-to-the-second release time.
  async function fetchSteamDb(appId) {
    const html = await gmGet(`https://steamdb.info/app/${appId}/info/`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const name = clean(doc.querySelector('h1[itemprop="name"]')?.textContent);
    if (!name) throw new Error('SteamDB returned a challenge page instead of app data');

    const rows = {};
    for (const tr of doc.querySelectorAll('.header-wrapper table tr')) {
      const tds = tr.querySelectorAll(':scope > td');
      if (tds.length >= 2) rows[clean(tds[0].textContent).replace(/\s*\?$/, '')] = tds[1];
    }
    const listFrom = td => td ? [...td.querySelectorAll('a')].map(a => clean(a.textContent)).filter(Boolean) : [];
    const systems = clean(rows['Supported Systems']?.textContent);

    return {
      name,
      type: clean(rows['App Type']?.textContent).toLowerCase(),
      developers: listFrom(rows['Developer']),
      publishers: listFrom(rows['Publisher']),
      releaseDate: normaliseDate(rows['Release Date']?.textContent),
      platforms: {
        windows: /windows/i.test(systems),
        mac: /macos/i.test(systems),
        linux: /linux|steamos/i.test(systems)
      }
    };
  }

  async function fetchSteamStore(appId) {
    const json = await gmGet(
      `https://store.steampowered.com/api/appdetails?appids=${appId}&cc=us&l=english`,
      'json'
    );
    const entry = json?.[appId];
    if (!entry?.success) throw new Error('Steam store has no public data for this app (delisted or region-locked?)');
    return entry.data;
  }

  // The store page's details block has both "Release Date:" and, for games
  // that left Early Access, "Early Access Release Date:". It's shown in the
  // viewer's own time zone, like the page you see.
  async function fetchSteamPage(appId) {
    const html = await gmGet(`https://store.steampowered.com/app/${appId}/?l=english`);
    const grab = label => clean((html.match(new RegExp(`<b>${label}:</b>\\s*([^<]+)`, 'i')) || [])[1]);
    return { release: grab('Release Date'), earlyAccess: grab('Early Access Release Date') };
  }

  async function loadSteam({ appId }) {
    const [db, store, pg] = await Promise.allSettled([fetchSteamDb(appId), fetchSteamStore(appId), fetchSteamPage(appId)]);
    const d = db.status === 'fulfilled' ? db.value : null;
    const s = store.status === 'fulfilled' ? store.value : null;
    const page = pg.status === 'fulfilled' ? pg.value : {};
    if (!d && !s) throw new Error(`Couldn't read Steam app ${appId}: ${db.reason?.message}; ${store.reason?.message}`);

    const cats = new Set((s?.categories || []).map(c => Number(c.id)));
    const genres = (s?.genres || []).map(g => clean(g.description));
    const flags = d?.platforms || s?.platforms || {};
    const type = d?.type || s?.type || 'game';

    const todo = [];
    let players = null;
    const isMulti = STEAM_MULTI.some(id => cats.has(id));
    if (cats.has(STEAM_CAT.singleplayer) && !isMulti) players = { min: 1, max: 1 };
    else if (isMulti) todo.push('Number of players: Steam doesn\'t give player counts — fill if known, otherwise leave empty');
    if (STEAM_PVP.some(id => cats.has(id))) {
      todo.push('Multiplayer modes: Steam says PvP — tick Team play, or Deathmatch / FFA (only for 3+ players)');
    }
    if (isMulti) todo.push('Hotseat: Steam doesn\'t flag turn-based local play — tick it if the game has it');

    // Steam DLC covers far more than expansion packs; Glitchwave only takes
    // real expansions (and never soundtracks).
    if (type === 'dlc' && /soundtrack|\bost\b|artbook|art book|wallpaper|skin|costume|outfit|cosmetic|supporter|season pass|avatar|emote|sticker/i.test(d?.name || s?.name || '')) {
      todo.unshift('⚠ This DLC looks like a soundtrack / cosmetic pack — only real expansion packs belong on Glitchwave');
    }
    const notGame = { music: 'a soundtrack — soundtracks aren\'t submitted as games', demo: 'a demo', video: 'a video', tool: 'a tool', application: 'software, not a game', hardware: 'hardware', advertising: 'an advert', mod: 'a mod' }[type];
    if (notGame) todo.unshift(`⚠ Steam lists this as ${notGame}`);

    return {
      source: 'Steam',
      name: d?.name || clean(s?.name),
      type: type === 'dlc' ? 'dlc' : 'game',
      baseGame: s?.fullgame ? `${s.fullgame.name} (Steam app ${s.fullgame.appid})` : null,
      developers: d?.developers?.length ? d.developers : (s?.developers || []).map(clean),
      publishers: d?.publishers?.length ? d.publishers : (s?.publishers || []).map(clean),
      releaseDate: d?.releaseDate || normaliseDate(page.release) || normaliseDate(s?.release_date?.date),
      eaDate: normaliseDate(page.earlyAccess),
      earlyAccess: genres.includes('Early Access'),
      platforms: ['windows', 'mac', 'linux'].filter(k => flags[k]),
      media: 'download',
      players,
      attributes: Object.keys(STEAM_ATTRIBUTES).filter(k => STEAM_ATTRIBUTES[k].some(id => cats.has(id))),
      meta: [`https://steamdb.info/app/${appId}/`, `https://store.steampowered.com/app/${appId}/`],
      notes: type === 'dlc' ? ['Type: Expansion (Steam lists this as DLC)'] : [],
      todo,
      features: (s?.categories || []).map(c => clean(c.description)),
      warnings: [
        !d && `SteamDB: ${db.reason?.message}`,
        !s && `Steam store: ${store.reason?.message}`
      ].filter(Boolean)
    };
  }

  /* -------------------------- App Store ----------------------------- */

  // Device names in the App Store page's "Compatibility" list
  // ("iPhone", "iPad", "iPod touch", "Mac", "Apple TV", "Apple Vision",
  // "Apple Watch") and its "availableOnDevice" data (native versions only).
  const APPLE_DEVICES = [
    [/iphone|ipad|ipod/i, 'ios'],
    [/^mac/i, 'mac'],
    [/apple\s*tv/i, 'tvos'],
    [/vision/i, 'visionos'],
    [/watch/i, 'watchos']
  ];

  async function appleLookup(id, cc) {
    for (const country of uniq([cc, 'us'])) {
      const json = await gmGet(`https://itunes.apple.com/lookup?id=${id}&country=${country}`, 'json');
      const hit = json?.results?.find(r => String(r.trackId) === String(id));
      if (hit) return { ...hit, lookupUrl: `https://itunes.apple.com/lookup?id=${id}&country=${country}` };
    }
    throw new Error('Apple has no lookup data for this app (pre-order, removed or region-locked?)');
  }

  async function applePage(id, cc) {
    const html = await gmGet(`https://apps.apple.com/${cc}/app/id${id}`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ld = doc.getElementById('software-application') ||
      [...doc.querySelectorAll('script[type="application/ld+json"]')]
        .find(s => /SoftwareApplication/.test(s.textContent));
    if (!ld) throw new Error('App Store page had no app data');
    const data = JSON.parse(ld.textContent);
    // Compatibility section, e.g. "<strong>Mac</strong><br>Requires macOS 11.0 ...".
    // Matched loosely (any tags, markdown or line breaks between the device
    // name and "Requires") because Apple serves slightly different markup to
    // different browsers.
    const flat = html.replace(/&nbsp;|&#160;| /g, ' ');
    const DEVICE = /(iPhone|iPad|iPod touch|Mac|Apple TV|Apple Vision|Apple Watch)(?:\s|\*\*|\\n|<[^>]{0,200}>)*Requires/g;
    data.compatibility = uniq([...flat.matchAll(DEVICE)].map(m => m[1]));
    return data;
  }

  async function loadApple({ id, cc }) {
    const [lookup, page] = await Promise.allSettled([appleLookup(id, cc), applePage(id, cc)]);
    const L = lookup.status === 'fulfilled' ? lookup.value : null;
    const P = page.status === 'fulfilled' ? page.value : null;
    if (!L && !P) throw new Error(`Couldn't read App Store app ${id}: ${lookup.reason?.message}; ${page.reason?.message}`);

    const todo = [];
    const notes = [];
    const meta = [];

    const name = clean(L?.trackName || P?.name);

    // Platforms: the page lists native devices; the lookup is the fallback.
    let platforms = [];
    const compat = APPLE_COMPATIBLE_PLATFORMS ? (P?.compatibility || []) : [];
    if (compat.length || P?.availableOnDevice) {
      const devices = compat.length ? compat : String(P.availableOnDevice).split(',').map(clean);
      // Keep APPLE_DEVICES order (iOS first) rather than the page's order.
      platforms = APPLE_DEVICES.map(([re, key]) => devices.some(dev => re.test(dev)) && key).filter(Boolean);
    }
    if (!platforms.length && L) {
      if (L.kind === 'mac-software') platforms = ['mac'];
      else if ((L.supportedDevices || []).some(dv => /^(iphone|ipad|ipod)/i.test(dv))) platforms = ['ios'];
      todo.push('Platforms: couldn\'t read the store page — check for Apple TV / Mac / Vision Pro versions');
    }

    // Apple Arcade games have no price in the lookup and Apple as the seller.
    const arcade = !!L && !('price' in L) && /^apple\b/i.test(clean(L.sellerName));
    if (arcade) {
      notes.push('Apple Arcade (noted in meta-comments)');
      meta.push('Apple Arcade');
    }

    const developer = clean(L?.artistName || P?.author?.name);
    const seller = stripLegal(L?.sellerName || '');
    let publishers = developer ? [developer] : [];
    if (arcade) publishers = ['Apple'];
    else if (seller && seller.toLowerCase() !== developer.toLowerCase()) {
      publishers = [seller];
      todo.push(`Publisher: the App Store only shows the seller account ("${L.sellerName}") — check it's the real publisher`);
    }

    const isGame = L
      ? L.primaryGenreName === 'Games' || (L.genres || []).includes('Games')
      : P?.applicationCategory === 'GameApplication';

    const url = L?.trackViewUrl ? L.trackViewUrl.split('?')[0] : `https://apps.apple.com/${cc}/app/id${id}`;
    meta.unshift(url);

    todo.push('Number of players / attributes: the App Store doesn\'t list these — fill them only if you know them, otherwise leave empty');

    return {
      source: 'App Store',
      name,
      type: 'game',
      baseGame: null,
      developers: developer ? [developer] : [],
      publishers,
      releaseDate: normaliseDate(L?.releaseDate),
      dateNote: L?.releaseDate
        ? `first version's release date from Apple's lookup API (releaseDate: ${L.releaseDate}) ${L.lookupUrl}`
        : '',
      earlyAccess: false,
      platforms,
      media: 'download',
      players: null,
      attributes: [],
      meta,
      notes,
      todo,
      features: uniq([
        ...(L?.genres || []).filter(g => g !== 'Games'),
        L?.isGameCenterEnabled && 'Game Center',
        (L?.features || []).includes('iosUniversal') && 'Universal (iPhone + iPad)',
        L?.contentAdvisoryRating && `Rated ${L.contentAdvisoryRating}`
      ]),
      warnings: [
        !isGame && `App Store lists this under "${L?.primaryGenreName || P?.applicationCategory}", not Games`,
        !L && `Apple lookup: ${lookup.reason?.message}`,
        !P && `App Store page: ${page.reason?.message}`
      ].filter(Boolean)
    };
  }

  /* --------------------------- itch.io ------------------------------ */

  // itch.io "Platforms" row -> PLATFORM keys. HTML5 means a browser build.
  const ITCH_PLATFORMS = {
    windows: 'windows', macos: 'mac', 'os x': 'mac', linux: 'linux',
    android: 'android', ios: 'ios', html5: 'browser'
  };

  async function loadItch({ user, slug }) {
    const pageUrl = `https://${user}.itch.io/${slug}`;
    const [page, json] = await Promise.allSettled([
      gmGet(pageUrl),
      gmGet(`${pageUrl}/data.json`, 'json')
    ]);
    const html = page.status === 'fulfilled' ? page.value : '';
    const J = json.status === 'fulfilled' ? json.value : null;
    if (!html && !J) throw new Error(`Couldn't read ${pageUrl}: ${page.reason?.message}`);

    const doc = new DOMParser().parseFromString(html, 'text/html');

    // "More information" table: <tr><td>Label</td><td>value</td></tr>
    const rows = {};
    for (const tr of doc.querySelectorAll('.game_info_panel_widget tr')) {
      const tds = tr.querySelectorAll(':scope > td');
      if (tds.length >= 2) rows[clean(tds[0].textContent)] = tds[1];
    }
    const text = label => clean(rows[label]?.textContent);
    const list = label => text(label).split(',').map(clean).filter(Boolean);
    // Dates are <abbr title="26 April 2020 @ 22:00 UTC"> Apr 26, 2020</abbr>
    const dateOf = label => rows[label]
      ? clean(rows[label].querySelector('abbr')?.getAttribute('title') || rows[label].textContent)
      : '';

    const todo = [];
    const notes = [];

    const name = clean(doc.querySelector('h1.game_title')?.textContent || J?.title);
    if (/\[demo\]|\(demo\)|\bdemo$/i.test(name) || /\bdemo\b/i.test(text('Status'))) {
      todo.unshift('⚠ This looks like a demo — demos aren\'t submitted as separate games');
    }

    // Header line: "A downloadable game for Windows and Linux",
    // "A downloadable tool", "A browser game", "A downloadable asset pack"...
    const kindLine = clean(doc.querySelector('.header_buy_row p')?.textContent);
    const NOT_GAMES = { tool: 'a tool', 'asset pack': 'an asset pack', assets: 'an asset pack', soundtrack: 'a soundtrack',
      comic: 'a comic', book: 'a book', 'physical game': 'a physical (tabletop) game', mod: 'a mod', album: 'an album' };
    const kind = (kindLine.match(/^an?\s+(?:downloadable|browser|free|paid)?\s*([a-z ]+?)(?:\s+(?:for|made|in)\b|$)/i) || [])[1]?.toLowerCase();
    if (kind && NOT_GAMES[kind]) todo.unshift(`⚠ itch.io lists this as ${NOT_GAMES[kind]}, not a game ("${kindLine}")`);

    // Jam entries ("Submission to X") are worth a note for context.
    const jam = clean(doc.querySelector('.jam_entry a')?.textContent).replace(/^Submission to\s*/i, '');

    // Authors: links in the Author(s) row, falling back to data.json.
    const authorLinks = [...(rows.Author || rows.Authors)?.querySelectorAll('a') || []];
    const developers = uniq(authorLinks.length
      ? authorLinks.map(a => clean(a.textContent))
      : (J?.authors || []).map(a => clean(a.name)));
    // Publisher: the Publisher row if the page has one, otherwise the account
    // that owns the page (the subdomain), which is who sells/hosts it.
    const owner = authorLinks.find(a => (a.getAttribute('href') || '').toLowerCase().includes(`//${user}.itch.io`));
    const publishers = text('Publisher')
      ? [text('Publisher')]
      : owner ? [clean(owner.textContent)] : developers.slice(0, 1);

    // Platforms. Browser and download versions are separate releases, so a
    // game with both gets its download platforms here and a reminder.
    // Platforms row first; otherwise itch.io's own summary line
    // ("A downloadable game for Windows, macOS, and Linux" / "Available for ...").
    let platformNames = list('Platforms');
    if (!platformNames.length) {
      const summary = `${kindLine} ${doc.querySelector('meta[name="twitter:description"]')?.getAttribute('content') || ''}`;
      platformNames = Object.keys(ITCH_PLATFORMS).filter(k => new RegExp(`\\b${k}\\b`, 'i').test(summary));
      if (/^a browser\b|\bplay in browser\b/i.test(kindLine)) platformNames.push('html5');
    }
    const plats = uniq(platformNames.map(p => ITCH_PLATFORMS[p.toLowerCase()]));
    const downloads = plats.filter(p => p !== 'browser');
    let platforms = downloads;
    if (!downloads.length && plats.includes('browser')) platforms = ['browser'];
    else if (downloads.length && plats.includes('browser')) {
      todo.push('Browser: it\'s also playable in the browser — that\'s a separate release (platform Browser, no media)');
    }
    // Pages with a plain file download often have no Platforms row. Guess
    // from the upload's platform icons, file names and install instructions
    // ("extract the zip and run Kite.exe" -> Windows), and say so.
    if (!plats.length) {
      const icons = [...doc.querySelectorAll('.upload .download_platforms [title]')].map(i => i.getAttribute('title')).join(' ');
      const files = [...doc.querySelectorAll('.upload .upload_name .name')].map(n => n.getAttribute('title') || n.textContent).join(' ');
      const howTo = clean(doc.querySelector('.download_instructions')?.textContent);
      const evidence = `${icons} ${files} ${howTo}`;
      const guesses = [
        [/\.exe\b|\.msi\b|\bwindows\b|\bwin(32|64)\b/i, 'windows'],
        [/\.dmg\b|\.app\b|\bmac\s?os\b|\bos\s?x\b|\bmacintosh\b/i, 'mac'],
        [/\blinux\b|\.x86_64\b|\.appimage\b|\.deb\b/i, 'linux'],
        [/\.apk\b|\bandroid\b/i, 'android']
      ].filter(([re]) => re.test(evidence)).map(([, key]) => key);
      if (guesses.length) {
        platforms = guesses;
        const clue = (evidence.match(/[\w.-]+\.(exe|msi|dmg|app|apk|x86_64|appimage|deb)\b/i) || [])[0];
        todo.push(`Platforms: itch.io doesn't list any — guessed ${guesses.map(k => PLATFORM[k].label).join(', ')} from the download${clue ? ` (${clue})` : ''}; check it`);
      } else {
        todo.push('Platforms: itch.io doesn\'t list any and the download doesn\'t say — Glitchwave needs one, so check what the file runs on');
      }
    }

    // Status: In development = Early Access / public beta (standard 2.4.1).
    // Prototype / On hold / Canceled never got a full release, so the first
    // public build's date is the release date (standard 2.4).
    const status = text('Status');
    let earlyAccess = /in development/i.test(status);
    const rawDate = earlyAccess
      ? dateOf('Published') || dateOf('Release date')
      : dateOf('Release date') || dateOf('Published');
    if (status && !/released|in development/i.test(status)) {
      notes.push(`itch.io status: ${status}`);
      todo.push(`Release date: itch.io says "${status}" — for games that never got a full release, use the first public playable build's date`);
    }
    // itch.io only shows Published / Updated rows for recently published or
    // updated pages, so older games usually have no date at all. Collect
    // leads instead: the oldest devlog post and links to other stores.
    let dateHint = 'itch.io doesn\'t show one here — log in to itch.io in this browser (logged-in pages show the Published date), or check the devlog, the earliest comments or the developer\'s posts';
    const related = [];
    const fmt = d => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    // "14 October 2026 @ 20:55 UTC" / "2020-02-11 10:08:15" -> Date
    const parseItch = str => {
      const iso = String(str).match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (iso) return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
      const m = String(str).match(/(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})/i);
      const mi = m ? MONTHS.findIndex(x => x.toLowerCase() === m[2].toLowerCase()) : -1;
      return mi >= 0 ? new Date(Date.UTC(+m[3], mi, +m[1])) : null;
    };

    let posts = [];
    try {
      const rss = new DOMParser().parseFromString(await gmGet(`${pageUrl}/devlog.rss`), 'text/xml');
      posts = [...rss.querySelectorAll('item')]
        .map(i => ({ title: clean(i.querySelector('title')?.textContent), date: new Date(i.querySelector('pubDate')?.textContent) }))
        .filter(p => !isNaN(p.date))
        .sort((a, b) => a.date - b.date);
      if (posts.length) related.push({ label: 'Devlog', url: `${pageUrl}/devlog` });
    } catch (e) { /* no devlog */ }

    // Comment dates (<span class="post_date" title="2020-02-11 10:08:15">)
    // show the page was up by then.
    // Logged-in pages render comments from JSON ("created_at":"2020-02-11 10:08:15").
    const commentDates = [
      ...[...doc.querySelectorAll('.game_comments_widget .post_date[title]')].map(n => n.getAttribute('title')),
      ...[...html.matchAll(/"created_at":"(\d{4}-\d{2}-\d{2}[^"]*)"/g)].map(m => m[1])
    ].map(parseItch).filter(Boolean).sort((a, b) => a - b);
    // Footer "Updated <abbr title="11 February 2020 @ 10:10 UTC">" (logged-in
    // pages show it even for old games).
    const footerUpdated = doc.querySelector('.update_timestamp abbr[title]')?.getAttribute('title') || '';

    if (!rawDate) {
      const leads = [
        posts.length && `oldest devlog post ${fmt(posts[0].date)} ("${posts[0].title}")`,
        commentDates.length && `oldest comment shown ${fmt(commentDates[0])}`
      ].filter(Boolean);
      if (leads.length) {
        dateHint = `itch.io doesn't show one. Leads: ${leads.join('; ')} — the page existed by then, but check whether that was the release, an early build or an announcement`;
      }
    }

    // Abandoned Early Access (standard 2.4.2): "In development" with no
    // updates for 5 years -> the Early Access date becomes the release date.
    // itch.io only shows the Updated row for recent updates, so the newest of
    // Updated / devlog posts / Published is the last sign of activity.
    if (earlyAccess) {
      const activity = [parseItch(dateOf('Updated')), parseItch(footerUpdated), posts.length && posts[posts.length - 1].date, parseItch(rawDate)]
        .filter(d => d instanceof Date && !isNaN(d)).sort((a, b) => b - a)[0];
      const fiveYears = 5 * 365.25 * 24 * 3600 * 1000;
      if (!activity) {
        todo.push('Early Access: couldn\'t tell when this was last updated — if nothing has changed in 5 years, move the date to Release date (standard 2.4.2)');
      } else if (Date.now() - activity > fiveYears) {
        earlyAccess = false;
        notes.push(`Abandoned Early Access: no updates since ${fmt(activity)}, so the date goes in Release date (standard 2.4.2)`);
        todo.push(`Release date: itch.io still says "In development", but the last sign of an update is ${fmt(activity)} — check the downloads/devlog for anything newer before submitting`);
      }
    }
    // Other stores linked from the page (the "Also available on" badges and
    // the description) usually have a release date.
    const storeLinks = [...doc.querySelectorAll('.app_store_links a, .formatted_description a')]
      .map(a => a.getAttribute('href') || '');
    const firstLink = re => storeLinks.find(h => re.test(h));
    [['Steam', /store\.steampowered\.com\/app\/\d+/], ['App Store', /apps\.apple\.com\/.*id\d+/], ['Google Play', /play\.google\.com\/store\/apps/]]
      .forEach(([label, re]) => { const url = firstLink(re); if (url) related.push({ label, url }); });

    if (rawDate) {
      const hour = Number((rawDate.match(/@\s*(\d{1,2}):\d{2}\s*UTC/i) || [])[1]);
      if (hour >= 20) todo.push(`Date: itch.io gives ${rawDate} — that may already be the next day in the developer's time zone`);
      else if (hour < 5) todo.push(`Date: itch.io gives ${rawDate} — that may still be the previous day in the developer's time zone (e.g. the Americas)`);
    }

    // Players and multiplayer, from the Player count / Multiplayer rows and tags.
    const tags = list('Tags').map(t => t.toLowerCase());
    const mp = text('Multiplayer').toLowerCase();
    const has = (...words) => words.some(w => tags.includes(w));
    const attributes = uniq([
      (/local/.test(mp) || has('local multiplayer', 'local co-op', 'couch co-op', 'split screen', 'split-screen')) && 'local',
      (/server-based|online/.test(mp) || has('online multiplayer', 'online-multiplayer', 'online co-op', 'mmo')) && 'online',
      (/ad-hoc|lan/.test(mp) || has('lan')) && 'lan',
      (/hotseat/.test(mp) || has('hotseat', 'hot-seat')) && 'hotseat',
      has('co-op', 'coop', 'local co-op', 'online co-op', 'couch co-op', 'cooperative') && 'coop'
    ]);
    let players = null;
    const count = text('Player count').match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (count) players = { min: Number(count[1]), max: Number(count[2] || count[1]) };
    else if (!mp && !attributes.length && has('singleplayer', 'single player')) players = { min: 1, max: 1 };
    else if (mp || attributes.length) todo.push('Number of players: itch.io doesn\'t give a player count — fill if known, otherwise leave empty');
    if (has('pvp', 'versus', 'competitive', 'party game')) {
      todo.push('Multiplayer modes: tagged PvP — tick Team play, or Deathmatch / FFA (only for 3+ players)');
    }

    return {
      source: 'itch.io',
      name,
      type: 'game',
      baseGame: null,
      developers,
      publishers,
      releaseDate: normaliseDate(rawDate.replace(/\s*@.*$/, '')),
      noDateHint: dateHint,
      related,
      earlyAccess,
      platforms,
      media: 'download',
      players,
      attributes,
      meta: [pageUrl],
      notes,
      todo,
      features: uniq([
        ...list('Genre'),
        ...list('Tags'),
        text('Made with') && `Made with ${text('Made with')}`,
        status && `Status: ${status}`,
        jam && `Jam entry: ${jam}`
      ]),
      warnings: [
        !html && `itch.io page: ${page.reason?.message}`,
        html && !Object.keys(rows).length && 'itch.io page had no "More information" table (restricted or unusual page?)'
      ].filter(Boolean)
    };
  }

  /* ----------------------------- GOG -------------------------------- */

  const GOG_OS = { windows: 'windows', osx: 'mac', mac: 'mac', linux: 'linux' };

  // gog.com links use the slug ("stardew_valley"); the API needs the
  // numeric product id, which the store page carries.
  async function gogIdFromSlug(slug) {
    const html = await gmGet(`https://www.gog.com/en/game/${slug}`);
    const id = (html.match(/card-product="(\d+)"/) || html.match(/"sku"\s*:\s*"(\d+)"/) || [])[1];
    if (!id) throw new Error('Couldn\'t find the GOG product id on that page');
    return id;
  }

  async function loadGog({ id, slug }) {
    const productId = id || await gogIdFromSlug(slug);
    const d = await gmGet(`https://api.gog.com/v2/games/${productId}?locale=en-US`, 'json');
    const e = d?._embedded || {};
    const p = e.product || {};
    if (!p.title) throw new Error(`GOG has no data for product ${productId}`);

    const todo = [];
    const notes = [];
    const name = clean(p.title);
    const productType = String(e.productType || 'GAME').toUpperCase();

    if (/\bdemo$|\[demo\]|\(demo\)|\bprologue demo\b/i.test(name)) {
      todo.unshift('⚠ This is a demo — demos aren\'t submitted as separate games');
    }

    // DLC -> Expansion, with the base game's name from the API.
    let baseGame = null;
    if (productType === 'DLC') {
      const href = d._links?.requiresGames?.[0]?.href;
      if (href) {
        try {
          const base = await gmGet(href, 'json');
          baseGame = `"${clean(base?._embedded?.product?.title)}" (GOG product ${base?._embedded?.product?.id})`;
        } catch (err) { /* name stays unknown */ }
      }
      if (/soundtrack|\bost\b|artbook|art book|wallpaper|goodies|skin|costume|outfit|cosmetic|supporter/i.test(name)) {
        todo.unshift('⚠ This DLC looks like a soundtrack / extras pack — only real expansion packs belong on Glitchwave');
      }
    }
    if (productType === 'PACK') {
      const count = (d._links?.includesGames || []).length;
      todo.push(`Type: GOG sells this as a pack of ${count} products — if it bundles different games choose Collection and list them; if it's one game plus its DLC, it's an edition of that game`);
    }

    // Dates: globalReleaseDate is the game's original release, gogReleaseDate
    // when it arrived on GOG. Old games re-released on GOG (DOS, arcade,
    // console ports) are new releases with the GOG date.
    const global = p.globalReleaseDate || '';
    const onGog = p.gogReleaseDate || '';
    const days = global && onGog ? (new Date(onGog) - new Date(global)) / 86400000 : 0;
    let rawDate = global || onGog;
    if (d.isUsingDosBox && onGog) {
      rawDate = onGog;
      notes.push(`GOG re-release of a DOS game (originally ${normaliseDate(global) || 'unknown'}) — dated by its GOG release`);
      todo.push('Release: this is GOG\'s DOSBox re-release — add it as a new release of the existing game if the original is already on Glitchwave');
    } else if (days > 180) {
      todo.push(`Release date: the game came out ${normaliseDate(global)} but only reached GOG on ${normaliseDate(onGog)}. Same PC version as elsewhere → keep ${normaliseDate(global)}; a new port/re-release (e.g. of a console or arcade game) → use ${normaliseDate(onGog)}`);
    }

    const earlyAccess = !!d.inDevelopment?.active;

    // Features: single / multi / coop (GOG doesn't say local vs online).
    const feats = new Set((e.features || []).map(f => String(f.id).toLowerCase()));
    const isMulti = ['multi', 'coop', 'galaxy_multiplayer', 'cross_platform_multiplayer'].some(f => feats.has(f));
    let players = null;
    if (feats.has('single') && !isMulti) players = { min: 1, max: 1 };
    else if (isMulti) todo.push('Multiplayer: GOG says multiplayer but not whether it\'s local, LAN or online — tick those and fill the player count if known');

    const storeUrl = (d._links?.store?.href || (slug ? `https://www.gog.com/en/game/${slug}` : '')).split('?')[0];

    return {
      source: 'GOG',
      name,
      type: productType === 'DLC' ? 'dlc' : 'game',
      baseGame,
      developers: uniq((e.developers || []).map(x => clean(x.name))),
      publishers: uniq((e.publishers?.length ? e.publishers : [e.publisher]).filter(Boolean).map(x => clean(x.name))),
      releaseDate: normaliseDate(rawDate),
      earlyAccess,
      platforms: ['windows', 'mac', 'linux'].filter(k =>
        (e.supportedOperatingSystems || []).some(o => GOG_OS[String(o.operatingSystem?.name).toLowerCase()] === k)),
      media: 'download',
      players,
      attributes: feats.has('coop') ? ['coop'] : [],
      meta: [storeUrl, `https://www.gogdb.org/product/${productId}`].filter(Boolean),
      notes: productType === 'DLC' ? ['Type: Expansion (GOG lists this as DLC)', ...notes] : notes,
      todo,
      features: uniq([
        ...(e.features || []).map(f => clean(f.name)),
        ...(e.tags || []).map(t => clean(t.name)),
        `GOG type: ${productType}`
      ]),
      warnings: []
    };
  }

  /* -------------------------- Google Play --------------------------- */

  // Google Play has no public API, so this reads the store page: the
  // schema.org block for name / developer / category, and the page's
  // embedded data for dates, which sit as ["10 Jul 2012",[1341935998,0]].
  async function loadPlay({ id }) {
    const url = `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}`;
    const html = await gmGet(`${url}&hl=en_GB&gl=GB`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ld = [...doc.querySelectorAll('script[type="application/ld+json"]')]
      .map(s => { try { return JSON.parse(s.textContent); } catch (e) { return null; } })
      .find(j => j && /SoftwareApplication/.test(j['@type']));
    if (!ld?.name) throw new Error('Google Play page had no app data (removed, region-locked or a changed page layout?)');

    const todo = [];
    const notes = [];
    const name = clean(ld.name);
    const category = String(ld.applicationCategory || '');
    const isGame = /^GAME/i.test(category);

    // Dates with timestamps: the newest is "Updated on", the oldest is
    // "Released on" (only visible in the page's "About this game" box).
    const updatedText = clean((html.match(/Updated on<\/div><div[^>]*>([^<]+)</) || [])[1]);
    const stamps = [...html.matchAll(/\["([^"[\]]{6,24})",\[(\d{9,11}),\d+\]\]/g)]
      .map(m => ({ text: m[1], date: new Date(Number(m[2]) * 1000) }))
      .filter(s => /\d{4}/.test(s.text) && s.text !== updatedText)
      .sort((a, b) => a.date - b.date);
    const released = stamps[0]?.date;
    const releaseDate = released
      ? `${released.getUTCDate()} ${MONTHS[released.getUTCMonth()]} ${released.getUTCFullYear()}`
      : '';

    // Early access / pre-registration builds.
    const earlyAccess = />\s*Early access\s*</i.test(html) || /"Early access"/.test(html);
    if (/Pre-regist/i.test(html) && !released) {
      todo.push('Release date: this is a pre-registration page — the game isn\'t out yet');
    }
    if (earlyAccess) notes.push('Google Play lists this as Early access');

    // "Available on Android, Windows" = the same Play release also runs on
    // Google Play Games for PC, so it gets both platforms.
    const availableOn = clean((html.match(/Available on<\/div><div[^>]*>(.*?)<\/div>/) || [])[1]?.replace(/<[^>]+>/g, ''));
    const platforms = ['android', /windows/i.test(availableOn) && 'windows'].filter(Boolean);
    if (platforms.includes('windows')) notes.push('Google Play Games for PC: same release, so Windows is added too');

    const developer = clean(ld.author?.name ||
      doc.querySelector('a[href*="/store/apps/dev"]')?.textContent);
    const extras = ['Contains ads', 'In-app purchases'].filter(t => html.includes(`>${t}<`));

    todo.push('Number of players / attributes: Google Play doesn\'t list these — fill them only if you know them, otherwise leave empty');

    return {
      source: 'Google Play',
      name,
      type: 'game',
      baseGame: null,
      developers: developer ? [developer] : [],
      publishers: developer ? [developer] : [],
      releaseDate,
      dateNote: releaseDate ? '"Released on" date in Google Play\'s "About this game" section (link above)' : '',
      noDateHint: 'Google Play didn\'t give a release date — check the developer\'s site or another store',
      earlyAccess,
      platforms,
      media: 'download',
      players: null,
      attributes: [],
      meta: [url],
      notes,
      todo,
      features: uniq([
        category.replace(/^GAME_/, '').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase()),
        ...extras,
        updatedText && `Updated ${updatedText}`
      ]),
      warnings: [
        !isGame && category && `Google Play lists this under "${category}", not Games`,
        !released && 'Couldn\'t find the release date in the page data (Google may have changed the page)'
      ].filter(Boolean)
    };
  }

  /* -------------------------- Registry ------------------------------ */

  const SOURCES = [
    {
      name: 'Steam',
      example: 'https://steamdb.info/app/1349720/',
      // steamdb.info/app/123, store.steampowered.com/app/123,
      // steamcommunity.com/app/123, or a bare Steam app id.
      match: s => {
        if (/^\d+$/.test(s)) return { appId: s };
        const m = s.match(/(?:steamdb\.info|steampowered\.com|steamcommunity\.com)\/app\/(\d+)/i);
        return m ? { appId: m[1] } : null;
      },
      load: loadSteam
    },
    {
      name: 'App Store',
      example: 'https://apps.apple.com/gb/app/stardew-valley/id1406710800',
      // apps.apple.com/gb/app/name/id123, itunes.apple.com/app/id123, or "id123".
      match: s => {
        const m = s.match(/(?:apps|itunes)\.apple\.com\/(?:([a-z]{2})\/)?[^#]*?\bid(\d+)/i) ||
          s.match(/^()id(\d+)$/i);
        return m ? { id: m[2], cc: (m[1] || APPLE_DEFAULT_COUNTRY).toLowerCase() } : null;
      },
      load: loadApple
    },
    {
      name: 'itch.io',
      example: 'https://joehutchi.itch.io/ultimate-frisbee-team-game',
      // user.itch.io/game-slug (page, /purchase, /devlog ... all work).
      match: s => {
        const m = s.match(/^(?:https?:\/\/)?([a-z0-9-]+)\.itch\.io\/([a-z0-9_-]+)/i);
        return m && m[1].toLowerCase() !== 'www' ? { user: m[1].toLowerCase(), slug: m[2].toLowerCase() } : null;
      },
      load: loadItch
    },
    {
      name: 'GOG',
      example: 'https://www.gog.com/en/game/stardew_valley',
      // gog.com/(en/)game/slug, or gogdb.org/product/123 (the GOG id).
      match: s => {
        const db = s.match(/gogdb\.org\/product\/(\d+)/i);
        if (db) return { id: db[1] };
        const m = s.match(/gog\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?game\/([a-z0-9_]+)/i);
        return m ? { slug: m[1].toLowerCase() } : null;
      },
      load: loadGog
    },
    {
      name: 'Google Play',
      example: 'https://play.google.com/store/apps/details?id=Draziw.Button.Mines',
      // play.google.com/store/apps/details?id=package.name (any extra params).
      match: s => {
        const m = s.match(/play\.google\.com\/store\/apps\/details\?(?:[^#]*&)?id=([\w.]+)/i);
        return m ? { id: m[1] } : null;
      },
      load: loadPlay
    }
  ];

  function findSource(text) {
    const s = clean(text);
    for (const source of SOURCES) {
      const key = source.match(s);
      if (key) return { source, key };
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Title capitalisation
   * ------------------------------------------------------------------ */

  const KEEP = new Set(KEEP_CAPS.map(s => s.toUpperCase()));
  const SMALL_WORDS = new Set([
    'a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'so', 'yet',
    'of', 'on', 'in', 'at', 'to', 'by', 'as', 'up', 'via', 'vs', 'from', 'into', 'with'
  ]);
  const ROMAN = /^(?=[IVXLCDM]+$)M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

  const isShouty = w => /[A-Z]/.test(w) && !/[a-z]/.test(w);
  const keepAsIs = w => KEEP.has(w.replace(/[^A-Za-z0-9]/g, '').toUpperCase()) ||
    ROMAN.test(w.replace(/[^A-Za-z]/g, '')) || /\d/.test(w);

  // "DEVIL'S" -> "Devil's", "SPIDER-MAN" -> "Spider-Man"
  const capWord = w => w.toLowerCase().replace(/(^|[-–/(\["“])([a-z])/g, (m, p, c) => p + c.toUpperCase());

  function fixCaps(title) {
    if (!FIX_CAPS) return title;
    const allShouty = !/[a-z]/.test(title);
    const parts = title.split(/(\s+)/);
    const words = parts.filter(p => !/^\s+$/.test(p));
    const last = words[words.length - 1];
    let first = true;
    let afterColon = false;

    return parts.map(p => {
      if (/^\s+$/.test(p) || !p) return p;
      const isFirst = first;
      const startsClause = afterColon;
      first = false;
      afterColon = /[:\-–—!?.]$/.test(p);

      if (!isShouty(p) || keepAsIs(p)) return p;
      // In a mixed-case title, short all-caps words are most likely acronyms.
      if (!allShouty && p.replace(/[^A-Za-z]/g, '').length <= 3) return p;

      const bare = p.toLowerCase().replace(/[^a-z']/g, '');
      if (allShouty && !isFirst && !startsClause && p !== last && SMALL_WORDS.has(bare)) return p.toLowerCase();
      return capWord(p);
    }).join('');
  }

  // Index (0-based) of the word the title should sort under.
  function sortWordIndex(title) {
    const words = title.split(/\s+/).filter(Boolean);
    let i = 0;
    while (i < words.length - 1 && SORT_ARTICLES.includes(words[i].toLowerCase())) i++;
    return { index: i, word: words[i] || '' };
  }

  /* ------------------------------------------------------------------ *
   * Title clean-up (standards 2.1 and 2.2)
   * ------------------------------------------------------------------ */

  // Edition names go in the "Edition name" field, not the title:
  // "Divinity: Original Sin - Enhanced Edition" -> title + "Enhanced Edition".
  const EDITION_WORDS = [
    'game of the year', 'goty', 'definitive', 'deluxe', 'digital deluxe', 'enhanced', 'complete',
    'special', 'ultimate', 'gold', 'premium', "collector's", 'collectors', 'legendary', 'extended',
    'anniversary', '\\d+(?:st|nd|rd|th) anniversary', 'royal', 'remastered', 'platinum', 'standard',
    'eternal', 'final', 'champion', 'expanded', 'gold'
  ];
  const EDITION_RE = new RegExp(`(?:\\s*[:\\-–—]\\s*|\\s+)((?:${EDITION_WORDS.join('|')})\\s+edition)$`, 'i');

  function splitEdition(title) {
    if (!SPLIT_EDITION) return { title, edition: '' };
    const m = title.match(EDITION_RE);
    if (!m || m.index === 0) return { title, edition: '' };
    return { title: title.slice(0, m.index).replace(/\s*[:\-–—]\s*$/, '').trim(), edition: m[1] };
  }

  // Descriptive titles ("Game Name: A Tactical RPG", "Game - Puzzle Adventure")
  // are left out of the title; the full store name becomes an AKA instead.
  // Only the part after the last ":" / " - " / " | " is checked, and only
  // stripped when it's made of genre words, so real subtitles survive.
  const GENRE_CORE = new Set((
    'game games rpg jrpg arpg crpg roguelike roguelite rogue-like rogue-lite puzzle puzzler puzzles adventure ' +
    'simulator simulation sim platformer platforming shooter shmup strategy tactics tactical idle clicker ' +
    'deckbuilder deck-builder deckbuilding survival horror racing racer metroidvania novel arcade match-3 match3 ' +
    'sandbox defense defence mmo mmorpg moba royale multiplayer co-op coop fps rts 4x tycoon management ' +
    'fighting brawler runner crawler hack-and-slash soulslike souls-like farming dating otome escape detective ' +
    'point-and-click shooting card cards solitaire mahjong sudoku crossword trivia quiz word board chess pinball ' +
    'casino slots poker builder building crafting merge hidden-object visual td'
  ).split(' '));
  const GENRE_FILLER = new Set((
    'a an the and & of in for with on to new best classic free fun ultimate epic 2d 3d pixel retro indie cozy ' +
    'cute hardcore casual action open world open-world top-down side-scrolling fantasy sci-fi space anime hd ' +
    'offline online single-player singleplayer pvp pve mobile mini cooking city tower life turn-based ' +
    'real-time sports physics logic brain relaxing story-driven narrative dark medieval zombie object point click'
  ).split(' '));

  function splitDescriptive(title) {
    if (!STRIP_DESCRIPTIVE) return { title, descriptive: '' };
    const m = title.match(/^(.*\S)(\s*:\s+|\s+[-–—|]\s+)(.+)$/);
    if (!m) return { title, descriptive: '' };
    const words = m[3].toLowerCase().replace(/[!?.,()]/g, '').replace(/\s*&\s*/g, ' & ')
      .replace(/point (?:and|&) click/g, 'point-and-click').split(/\s+/).filter(Boolean);
    const core = words.filter(w => GENRE_CORE.has(w)).length;
    const known = words.filter(w => GENRE_CORE.has(w) || GENRE_FILLER.has(w)).length;
    const startsA = /^(a|an)$/.test(words[0]);
    if (core && (known === words.length || (startsA && known / words.length >= 0.5))) {
      return { title: m[1].replace(/[:\-–—|]\s*$/, '').trim(), descriptive: m[3] };
    }
    return { title, descriptive: '' };
  }

  /* ------------------------------------------------------------------ *
   * Filling the form
   * ------------------------------------------------------------------ */

  // The title box and each Localization (AKA) row use the same "fullname"
  // and "picker" widgets, so these take the widget id: 'title' / 'aka_name_2'.
  function fillFullname(id, name) {
    const visible = $id(`ui_fullname_input_${id}`);
    const hidden = $id(id);
    if (!visible && !hidden) return false;
    if (visible) {
      visible.focus();
      setValue(visible, name, ['input', 'keydown', 'keyup', 'change']);
      fire(visible, 'blur');
    }
    // The fullname widget normally mirrors the visible box into #title; make
    // sure it did, without clobbering whatever sort markup it added.
    if (hidden && !clean(hidden.value)) setValue(hidden, name);
    return true;
  }

  // The title widget shows the words of the title as clickable choices
  // ("Select the first word under which this name should be sorted") and
  // bolds the sort part in its overlay. Click the right word.
  async function setSortWord(id, title) {
    const { index, word: rawWord } = sortWordIndex(title);
    if (!rawWord) return null;
    const bare = s => clean(s).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
    const word = rawWord.replace(/[:;,.!?]+$/, '');

    const wordNodes = root => root
      ? [...root.querySelectorAll('*')].filter(n => !n.children.length && clean(n.textContent))
      : [];

    for (let attempt = 0; attempt < 12; attempt++) {
      for (const root of [$id(`ui_fullname_sort_choices_${id}`), $id(`ui_fullname_overlay_${id}`)]) {
        const nodes = wordNodes(root);
        // Prefer the node at the word's position, fall back to the first exact text match.
        const same = n => bare(n.textContent) === bare(word);
        const target = (nodes.length >= index + 1 && same(nodes[index]))
          ? nodes[index]
          : nodes.find(same);
        if (target) {
          target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          target.click();
          return { word, clicked: true };
        }
      }
      await delay(150);
    }
    return { word, clicked: index === 0 }; // first word is the widget's default anyway
  }

  async function pickLanguage(id, lang) {
    const hidden = $id(id);
    if (!lang || !hidden || clean(hidden.value)) return !!(hidden && clean(hidden.value));
    const input = $id(`ui_picker_input_${id}`);
    const list = $id(`ui_picker_list_${id}`);
    if (!input || !list) return false;

    input.focus();
    setValue(input, lang, ['input', 'keydown', 'keyup']);

    for (let i = 0; i < 20; i++) {
      await delay(150);
      const hit = [...list.querySelectorAll('*')]
        .filter(n => clean(n.textContent).toLowerCase() === lang.toLowerCase())
        .pop();
      if (hit) {
        hit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        hit.click();
        await delay(150);
        if (clean(hidden.value)) return true;
      }
    }
    return false;
  }

  // Localization section: add an AKA row (e.g. the full store title when a
  // descriptive title was trimmed off), unless one with that name exists.
  async function addAka(name, lang) {
    const existing = [...document.querySelectorAll('#akas input[id^="ui_fullname_input_aka_name_"]')];
    if (existing.some(i => clean(i.value) === name)) return true;
    if (typeof W.addAka !== 'function') return false;
    W.addAka();
    const n = W.aka_count;
    await delay(100);
    if (!fillFullname(`aka_name_${n}`, name)) return false;
    await setSortWord(`aka_name_${n}`, name);
    await pickLanguage(`aka_locale_${n}`, lang);
    return true;
  }

  function setType(type) {
    if (type !== 'dlc' && type !== 'game') return;
    const radio = $id(type === 'dlc' ? 'type_expansion' : 'type_game');
    if (radio && !radio.checked) {
      radio.checked = true;
      fire(radio, 'change');
    }
  }

  function fillPlatforms(keys) {
    const wanted = keys.map(k => PLATFORM[k]?.id).filter(Boolean);
    if (!wanted.length) return false;

    const selects = () => [...document.querySelectorAll('#platforms select[id^="platform"]')];
    while (selects().length < wanted.length && typeof W.addPlatform === 'function') W.addPlatform();

    selects().forEach((sel, i) => selectOption(sel, wanted[i] ?? ''));
    return true;
  }

  // Type the date like a person would (the site's date widget reads it on
  // key presses and parses it when the box loses focus), then check the
  // date is still in the box afterwards (the widget clears dates it rejects).
  async function fillDate(prefix, value) {
    const text = $id(`${prefix}_text`);
    const hidden = $id(prefix);
    if (!text || !value) return false;
    const stuck = () => clean(text.value) !== '' || clean(hidden?.value) !== '';

    for (let attempt = 0; attempt < 2; attempt++) {
      text.focus();
      text.value = '';
      for (const ch of value) {
        const key = { key: ch, keyCode: ch.toUpperCase().charCodeAt(0), which: ch.toUpperCase().charCodeAt(0), bubbles: true };
        text.dispatchEvent(new KeyboardEvent('keydown', key));
        text.value += ch;
        text.dispatchEvent(new KeyboardEvent('keypress', key));
        text.dispatchEvent(new Event('input', { bubbles: true }));
        text.dispatchEvent(new KeyboardEvent('keyup', key));
      }
      fire(text, 'change');
      text.blur();
      await delay(250);
      if (stuck()) return true;
    }
    // Leave the text in the box either way so it's visible to fix by hand.
    if (!clean(text.value)) text.value = value;
    console.warn('[gw-steamfill] date widget did not accept', value, { text: text.value, hidden: hidden?.value });
    return false;
  }

  function setChecked(name, on) {
    const box = FORM.querySelector(`input[type="checkbox"][name="${name}"]`);
    if (!box || box.checked === on) return false;
    box.checked = on;
    fire(box, 'change');
    return true;
  }

  function appendMeta(lines) {
    const ta = $id('meta_comments');
    if (!ta) return false;
    const fresh = lines.filter(l => l && !ta.value.includes(l));
    if (!fresh.length) return true;
    ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + fresh.join('\n');
    fire(ta, 'input', 'change');
    return true;
  }

  async function fill(info) {
    const done = [];
    const todo = [];

    setType(info.type);
    if (info.type === 'dlc') {
      todo.push(info.baseGame ? `Expansion for: find the base game ${info.baseGame}` : 'Expansion for: link the base game');
    }

    if (info.name) {
      const raw = STRIP_TRADEMARKS ? clean(info.name.replace(/[™®©]/g, '')) : clean(info.name);
      const { title: noEdition, edition } = splitEdition(raw);
      const { title: base, descriptive } = splitDescriptive(noEdition);
      const title = fixCaps(base);

      fillFullname('title', title);
      done.push(title !== raw ? `Title: ${title} (store: ${raw})` : `Title: ${title}`);

      const sort = await setSortWord('title', title);
      if (sort?.clicked) done.push(`Sorted under: ${sort.word}`);
      else if (sort) todo.push(`Sort word: click "${sort.word}" in the title box`);

      if (edition) {
        const box = $id('edition_name');
        if (box && !clean(box.value)) setValue(box, edition);
        done.push(`Edition name: ${edition}`);
        todo.push(`Edition name: only keep "${edition}" if the release itself is labelled that way`);
      }

      if (descriptive) {
        const full = fixCaps(noEdition);
        todo.push(`Title: dropped "${descriptive}" as a descriptive title — put it back if it's a real subtitle (check the title screen)`);
        if (await addAka(full, AUTO_TITLE_LANGUAGE)) done.push(`Localization (AKA): ${full}`);
        else todo.push(`Localization: add "${full}" as an AKA`);
      }

      // Keyword-stuffed store names ("RTS Siege Up! PC Multiplayer PvP Co-op
      // Strategy") have no separator to split on, so just flag them.
      const genreWords = title.toLowerCase().split(/[^a-z0-9&-]+/).filter(w => GENRE_CORE.has(w) || /^(pc|pvp|pve|2d|3d)$/.test(w));
      if (genreWords.length >= 3) {
        todo.push(`Title: "${title}" looks padded with genre keywords (${genreWords.join(', ')}) — use the name on the title screen and add the store name as an AKA`);
      }

      if (/\s[-–—|]\s/.test(title)) {
        todo.push('Title: the store name has a dash — subtitles take ":" and secondary subtitles " - "; check it against the title screen');
      }
    }

    if (await pickLanguage('title_locale', AUTO_TITLE_LANGUAGE)) done.push(`Title language: ${AUTO_TITLE_LANGUAGE}`);
    else todo.push('Title language: pick it from the list');

    if (fillPlatforms(info.platforms)) {
      done.push(`Platforms: ${info.platforms.map(k => PLATFORM[k].label).join(', ')}`);
    } else if (!(info.todo || []).some(t => t.startsWith('Platforms:'))) todo.push('Platforms: none detected');

    // A game still in Early Access only has its EA start date; a game that
    // left Early Access can have both (info.eaDate + info.releaseDate), and
    // each goes in its own field. Future dates are written as-is; only a
    // missing date is flagged.
    const eaBox = $id('has_early_access');
    const eaDate = info.earlyAccess ? (info.eaDate || info.releaseDate) : (info.eaDate || '');
    const relDate = info.earlyAccess ? '' : info.releaseDate;
    if ((info.earlyAccess || eaDate) && eaBox && !eaBox.checked) eaBox.click();
    const putDate = async (field, label, value) => {
      if (await fillDate(field, value)) done.push(`${label}: ${value}`);
      else todo.push(`${label}: couldn't enter it automatically — type "${value}" into the box`);
      // Tell moderators where the date came from (standard 2.14).
      if (info.dateNote && label === 'Release date') info.meta = [...(info.meta || []), `${label} (${value}): ${info.dateNote}`];
    };
    if (eaDate && eaBox) await putDate('release_date_ea', 'Early Access date', eaDate);
    if (relDate) await putDate('release_date', 'Release date', relDate);
    if (!eaDate && !relDate) {
      todo.push(`${info.earlyAccess ? 'Early Access date' : 'Release date'}: ${info.noDateHint || `${info.source} doesn't give one`}`);
    }

    // Arcade and Browser releases leave Media/Contents blank (standard 2.7).
    const noMedia = info.platforms.some(k => k === 'browser' || k === 'arcade');
    if (info.media && !noMedia && selectOption($id('media_type0'), MEDIA[info.media])) {
      done.push(`Media: ${info.media[0].toUpperCase()}${info.media.slice(1)}`);
    }

    // Countries and Content rating stay empty: digital worldwide releases
    // get neither (standards 2.10 and 2.11).

    if (info.players) {
      setValue($id('num_players_min'), String(info.players.min));
      setValue($id('num_players_max'), String(info.players.max));
      done.push(`Players: ${info.players.min}–${info.players.max}`);
    }

    const attrs = (info.attributes || []).filter(k => ATTRIBUTE[k]);
    attrs.forEach(k => setChecked(ATTRIBUTE[k].name, true));
    if (attrs.length) done.push(`Attributes: ${attrs.map(k => ATTRIBUTE[k].label).join(', ')}`);

    if (appendMeta(info.meta || [])) done.push(`Meta-comments: ${info.source} links`);

    done.push(...(info.notes || []));
    todo.push(...(info.todo || []));
    // ⚠ warnings (not a game, demo, soundtrack...) go to the top of the list.
    const warn = t => t.startsWith('⚠');
    return { done, todo: [...todo.filter(warn), ...todo.filter(t => !warn(t))] };
  }

  /* ------------------------------------------------------------------ *
   * Company search buttons
   *
   * Developers/Publishers need [CompanyXXX] shortcuts, which only the site's
   * own search can produce. These buttons type the name into that search so
   * one click on the right result adds it.
   * ------------------------------------------------------------------ */

  function searchChooser(field, name) {
    const input = $id(`ui_chooser_input_${field}`);
    if (!input) return;
    input.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input.focus();
    setValue(input, name, ['input', 'keydown', 'keyup']);
  }

  function companyRow(label, field, names) {
    names = uniq((names || []).map(stripLegal));
    if (!names.length) return null;
    return el('div', { class: 'gwsf-line' }, [
      el('span', { class: 'gwsf-k', text: label }),
      ...names.map(n => el('button', {
        type: 'button',
        class: 'gwsf-chip',
        title: `Search Glitchwave for "${n}" and pick the right company`,
        text: `🔍 ${n}`,
        onclick: () => searchChooser(field, n)
      }))
    ]);
  }

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */

  const ui = {};

  function setStatus(text, kind = '') {
    ui.status.textContent = text;
    ui.status.className = `gwsf-status ${kind}`;
  }

  async function run() {
    const found = findSource(ui.input.value);
    if (!found) {
      return setStatus(`Paste a link from: ${SOURCES.map(s => s.name).join(', ')}.`, 'gwsf-err');
    }
    const { source, key } = found;

    ui.btn.disabled = true;
    ui.result.textContent = '';
    setStatus(`Fetching from ${source.name}…`);

    try {
      const info = await source.load(key);
      setStatus(`Filling from "${info.name}"…`);
      const { done, todo } = await fill(info);

      ui.result.append(...[
        el('div', { class: 'gwsf-cols' }, [
          el('div', {}, [el('b', { text: 'Filled' }), el('ul', {}, done.map(t => el('li', { text: t })))]),
          todo.length ? el('div', {}, [el('b', { text: 'Check / do by hand' }), el('ul', {}, todo.map(t => el('li', { text: t })))]) : null
        ]),
        companyRow('Developers', 'developers', info.developers),
        companyRow('Publishers', 'publishers', info.publishers),
        el('div', { class: 'gwsf-dim', text: 'Stores only show the current publisher — add any earlier publishers too. Solo developers can be [ArtistXXX] instead of a company.' }),
        info.related?.length
          ? el('div', { class: 'gwsf-line' }, [
            el('span', { class: 'gwsf-k', text: 'Also see' }),
            ...info.related.map(r => el('a', { href: r.url, target: '_blank', rel: 'noopener', class: 'gwsf-chip', text: r.label }))
          ])
          : null,
        info.features?.length
          ? el('div', { class: 'gwsf-dim', text: `${info.source} features: ${info.features.join(' · ')}` })
          : null,
        ...(info.warnings || []).map(w => el('div', { class: 'gwsf-dim', text: `Note — ${w}` }))
      ].filter(Boolean));
      setStatus(`Filled from ${info.name} (${info.source}). Review everything before submitting.`, 'gwsf-ok');
    } catch (err) {
      console.error('[gw-steamfill]', err);
      setStatus(String(err.message || err), 'gwsf-err');
    } finally {
      ui.btn.disabled = false;
    }
  }

  function build() {
    ui.input = el('input', {
      type: 'text',
      id: 'gwsf-input',
      placeholder: `Paste a ${SOURCES.map(s => s.name).join(' / ')} link, e.g. ${SOURCES[0].example}`,
      autocomplete: 'off',
      onkeydown: e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          run();
        }
      },
      onpaste: () => setTimeout(() => findSource(ui.input.value) && run(), 0)
    });
    ui.btn = el('button', { type: 'button', class: 'gwsf-btn', text: 'Autofill', onclick: run });
    ui.status = el('div', { class: 'gwsf-status' });
    ui.result = el('div', { class: 'gwsf-result' });

    const box = el('div', { id: 'gwsf' }, [
      el('div', { class: 'gwsf-row' }, [ui.input, ui.btn]),
      el('div', { class: 'gwsf-dim gwsf-sources', text: `Works with: ${SOURCES.map(s => s.name).join(' · ')}` }),
      ui.status,
      ui.result
    ]);

    // Outside the <form>, so none of this ends up in the submission.
    CONTAINER.parentNode.insertBefore(box, CONTAINER);
  }

  function addCss() {
    document.head.appendChild(el('style', {
      text: `
        #gwsf {
          --fg: #222; --dim: #666; --bg: rgba(0,0,0,.035); --bg2: rgba(0,0,0,.06);
          --line: rgba(0,0,0,.18); --accent: #840505; --ok: #2d7a2d;
          font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
          color: var(--fg); background: var(--bg); border: 1px solid var(--line);
          border-radius: 6px; padding: 10px 12px; margin: 0 0 14px;
        }
        html.theme_night #gwsf {
          --fg: #e6e6e6; --dim: #9a9a9a; --bg: rgba(255,255,255,.06); --bg2: rgba(255,255,255,.10);
          --line: rgba(255,255,255,.2); --accent: #d22c2c; --ok: #6c6;
        }
        #gwsf * { box-sizing: border-box; }
        .gwsf-row { display: flex; gap: 8px; flex-wrap: wrap; }
        #gwsf-input {
          flex: 1 1 320px; min-width: 0; font: inherit; color: var(--fg); background: var(--bg2);
          border: 1px solid var(--line); border-radius: 4px; padding: 6px 8px; margin: 0; height: auto;
        }
        .gwsf-btn {
          font: inherit; font-weight: 600; color: #fff; background: var(--accent);
          border: 0; border-radius: 4px; padding: 6px 12px; cursor: pointer; white-space: nowrap;
        }
        .gwsf-btn:disabled { opacity: .55; cursor: default; }
        .gwsf-sources { margin-top: 4px; font-size: 11px; }
        .gwsf-status { margin-top: 6px; color: var(--dim); }
        .gwsf-status:empty { display: none; }
        .gwsf-status.gwsf-ok { color: var(--ok); }
        .gwsf-status.gwsf-err { color: var(--accent); font-weight: 600; }
        .gwsf-result:empty { display: none; }
        .gwsf-result { margin-top: 8px; }
        .gwsf-cols { display: flex; flex-wrap: wrap; gap: 6px 28px; }
        .gwsf-cols > div { flex: 1 1 260px; }
        .gwsf-cols ul { margin: 2px 0 6px 18px; padding: 0; }
        .gwsf-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
        .gwsf-k { color: var(--dim); font-size: 11px; text-transform: uppercase; letter-spacing: .05em; min-width: 80px; }
        .gwsf-chip {
          font: inherit; color: var(--fg); background: var(--bg2); border: 1px solid var(--line);
          border-radius: 12px; padding: 2px 10px; cursor: pointer;
        }
        .gwsf-chip:hover { border-color: var(--accent); }
        .gwsf-dim { color: var(--dim); font-size: 12px; margin-top: 6px; }
      `
    }));
  }

  addCss();
  build();
})();
