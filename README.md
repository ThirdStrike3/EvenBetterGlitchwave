# EvenBetterGlitchwave

A Chrome extension that bundles all of the Glitchwave userscripts into one install.

| Module | Pages | What it does | Userscript version |
|---|---|---|---|
| `theme-toggle.js` | every page | Sun/moon button in the header that switches between the light and night themes, replacing the unlabeled floating circle. | Header Theme Toggle 1.0.0 |
| `chart-genre-vote.js` | `/charts/*`, `/game/*` | "Vote on genres" button on every chart card, opening Glitchwave's voting dialog in place. Ctrl/middle-click opens the game page with the dialog ready. | Genre Vote Buttons on Charts 1.0.0 |
| `categorised-descriptors.js` | `/game/*` | One GENRES block (primaries bold, influences underneath) and a DESCRIPTORS block split into categories, with a Detailed / Simple switcher and the "Vote on genres" button moved up beside the genres heading. Descriptors are read live from the site's Descriptors page (refreshed daily). | Separate Primary/Influence Genres and Categorised Descriptors 2.0 |
| `genre-index.js` | `/games/genre/` | The genre list as rows (genres left, descriptors right) with "Show N subgenres" toggles that load each genre's real nested tree. Search every genre and descriptor (`/` focuses, Enter opens the top hit), sort, real links, and rows for the parentless genres the site never lists. | Searchable Genre Index 2.3.0 |
| `genre-load-all.js` | `/games/genre/<slug>/` | Merges every page of a genre's game list into one, with instant filter and sort. `/` focuses the filter, `L` loads all pages. | Load All Pages + Instant Sort/Filter 1.0.0 |
| `releases-by-year.js` | `/games/genre/<slug>/`, `/game-platform/*`, `/game-company/*` | On-demand "Releases by year" bar chart. Nothing is fetched until you press "Generate chart". | Releases by Year 1.3.0 |
| `profile-enhancer.js` | `/user/<name>/` | Rating stats under the rating chart with links to every game at a rating, a cover collage without repeats, collection genres and tags as links. | Profile Enhancer 0.3.1 |
| `quick-links.js` | `/game/<slug>/` | An "Elsewhere" row of search links to HowLongToBeat, PCGamingWiki, ProtonDB, IsThereAnyDeal, Backloggd, MobyGames and Wikipedia, built from the title. The PC-only sites appear only for games on PC. Nothing is fetched. | new in 1.4.0 |
| `hover-preview.js` | every page | **Off by default.** Rest the mouse on a game link to see its cover, year, rating, number of ratings, genres and platforms. Loads the game's page once (after a 600 ms pause, one at a time, at most 15 a minute) and caches it for the browser session. | new in 1.4.0 |
| `store-autofill.js` + `store-autofill-bridge.js` | `/submit/game*` | Paste a SteamDB, Steam, App Store, Google Play, itch.io or GOG link at the top of the "New game" form and it fills the title, sort word, platforms, dates, media, multiplayer attributes and meta-comments, with one-click developer/publisher searches. | Autofill New Game from SteamDB 2.7.0 |

"Glitchwave – Vote on Genres button next to Genres" isn't a separate module any more: `categorised-descriptors.js` 2.0 does the same thing (`MOVE_GENRE_VOTE_BUTTON`), and running both would fight over the same button.

## Changes in 1.4.0

- **Quick links** on game pages (see the table). Each site can be switched off in the settings.
- **Hover preview** for game links anywhere on the site. Opt-in, because each new preview loads a Glitchwave page; the wait, the per-minute cap and the number of genres are in the settings.
- Modules can now be off by default (`defaultEnabled: false` in `settings-schema.js`).

## Changes in 1.3.0

- **Settings page.** Click the toolbar icon (or the extension's Options). Every module has an on/off switch, plus its main options, which used to be constants you edited in the code. Saved in `chrome.storage.sync`, so they follow your Chrome profile. Needs the `storage` permission, which shows no install warning.
- **Running-twice warning.** If one of the old userscripts is still enabled in Tampermonkey/Violentmonkey, the extension now says so in a small notice, and steps aside for that module on that page instead of drawing it twice. Can be turned off in the settings.
- **Store autofill:** `background.js` now fetches only the exact store product URLs the autofill uses, refuses redirects that end elsewhere, sends cookies only to SteamDB, the Steam store page and itch.io, and drops responses over 8 MB. Before, any script on the submit page could have used it to read any page on the store sites with your cookies. See [Permissions](#permissions).
- **Load all pages:** "Site order" is the site's real order even when you start past page 1. The column headers keep Glitchwave's own (whole-genre) sort until every page is merged, and the status line says when a toolbar sort only covers the loaded pages. Added "Reviews ↑".
- **Categorised descriptors:** the tag block rebuilds itself when Glitchwave redraws the genres (e.g. after a vote), page changes are checked at most once a frame, and the GENRES heading no longer has a stray gap above it.
- **Chart vote buttons:** page changes are checked at most once a frame.

## Install (unpacked, for testing)

1. Clone this repository, or download it with **Code → Download ZIP** and unzip it, into a folder you'll keep (Chrome loads the extension from there, so don't delete it).
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder (the one containing `manifest.json`).
4. Open Glitchwave and reload any open tabs.

After editing a file, click the reload icon on the extension's card in `chrome://extensions`, then reload the Glitchwave tab.

**If you still have the userscript versions installed in Tampermonkey/Violentmonkey, disable them.** Most modules guard against running twice, but there's no reason to run both.

## Why `"world": "MAIN"`

Content scripts normally run in an isolated world and can't see the page's JavaScript. Several modules use Glitchwave's own code (`RYMcollectiveVoting.open(...)`, `switchTheme()`, the submit form's `addAka()` / `addPlatform()`), so the modules run in the page's main world. That's the same environment as a `@grant none` userscript, which is why the code carries over unchanged. This needs Chrome 111 or later.

## Permissions

Glitchwave pages need no permissions beyond the content scripts themselves. The `storage` permission holds the settings page's choices; Chrome shows no warning for it.

The store autofill is the one module that reads other sites. The userscript did that with `GM_xmlhttpRequest`; in the extension the request goes from `store-autofill.js` (main world) to `store-autofill-bridge.js` (isolated world) to `background.js`, which fetches it. That needs `host_permissions` for:

- steamdb.info, store.steampowered.com
- itunes.apple.com, apps.apple.com
- *.itch.io
- *.gog.com (www and api)
- play.google.com

`background.js` only answers requests from `glitchwave.com/submit/game` pages, only GETs, and only for the exact public product URLs the autofill uses (`ROUTES` in `background.js`: SteamDB `/app/<id>/info/`, Steam's appdetails API and `/app/<id>/`, Apple's lookup API and `/<cc>/app/id<n>`, `<user>.itch.io/<game>` with its `data.json` and `devlog.rss`, GOG's `/game/<slug>` and `api.gog.com/v2/games/<id>`, Play's `/store/apps/details`). A redirect that ends anywhere else is refused, and responses over 8 MB are dropped.

That matters because the bridge can't tell `store-autofill.js` from any other script on the submit page (the site's own, ads). With a host-only check, any of them could have had the extension fetch a logged-in account page on one of these sites and read it.

Cookies are sent only to SteamDB (Cloudflare clearance), the Steam store page (age gate) and itch.io game pages (logged-in pages show more dates). Every other request goes without cookies.

If you add a source, add its URL shape to `ROUTES` as well as `host_permissions`.

Adding host permissions in an update makes Chrome show a new permission warning. Installed copies are disabled until each user accepts it. If you'd rather not have that, remove the two `store-autofill` entries from `content_scripts`, the `background` block and `host_permissions`, and keep the autofill as a userscript.

## Settings

The settings page (`options.html`, opened from the toolbar icon) is built from `modules/settings-schema.js`, the one list of modules and their user-facing options. It saves to `chrome.storage.sync` under `ebgw`, storing only what differs from the defaults.

The modules run in the page's main world, which can't read `chrome.storage`, so:

1. `settings-bridge.js` (isolated world, `document_start`) reads the settings and copies them onto `<html data-ebgw-settings="…">`, then fires `ebgw:settings`.
2. `ebgw-common.js` (main world, loaded before each module) waits for that, with a 1.5 s fallback to the defaults, and gives each module `EBGW.start('<id>')`: the module's options, or `null` if it's switched off or another copy already drew it.

Settings are read once per page load. After a change, reload the Glitchwave tab.

To add an option: add it to the module's `options` in `settings-schema.js`, then use `S.<key>` in the module.

Each module also keeps its own in-page choices in the page's storage, exactly as the userscripts did:

- `gwi.settings.v2`: genre index sort
- `gwi.page.v1`: cached genre pages (nested trees and descriptions, a week) and the Descriptors list (a day). Shared by the genre index and categorised descriptors.
- `gwSplitViewMode`: Detailed / Simple view
- `gwlist.settings.v1`: load-all "auto" checkbox and last sort
- `theme`: the site's own light/night setting (the toggle uses it as-is)
- `gwyg:*` (sessionStorage): releases-by-year results for the current tab session
- `ebgw-hp:*` (sessionStorage): hover-preview data for the current tab session

The old `gwi.settings.v1` and `gwi.desc.v1` keys from 1.1.0 are no longer used.

The remaining constants at the top of each module (cache times, `SLUG_OVERRIDES`, `KEEP_CAPS`...) can still be edited directly.

## Genre data

`categorised-descriptors.js` no longer carries a genre or descriptor list: it reads the Descriptors tree from glitchwave.com/games/genre/descriptors/ and treats every other tag as a genre.

`genre-index.js` still carries `GENRE_GROUPS` and `DESCRIPTOR_CATEGORIES` for search and the flat fallback lists (opening a row loads the real tree from the site). When Glitchwave adds a genre, add it there. A group whose `id` isn't among the site's top-level cards is shown as a parentless genre.

Links are built from names (lower-cased, `&` → `and`, apostrophes dropped, everything else hyphenated). A genre whose real URL differs goes in `SLUG_OVERRIDES` in `genre-index.js` and `profile-enhancer.js`.

## Publishing to the Chrome Web Store

1. Bump `version` in `manifest.json`.
2. Zip the **contents** of this folder so `manifest.json` sits at the root of the zip. Leave out the `.git` folder. `git archive -o ..\EvenBetterGlitchwave-<version>.zip HEAD` builds exactly that from the last commit.
3. Upload it in the Chrome Web Store Developer Dashboard. You'll need a 128×128 icon (included), at least one 1280×800 or 640×400 screenshot, and a privacy statement.
4. Privacy: the extension collects no data. It makes requests to glitchwave.com pages (genre pages and the Descriptors page for the index and descriptor split, all pages of a list when you press "Load all pages" or "Generate chart", the first page of your collection for spare collage covers, a game's page when you rest the mouse on a link to it with hover previews switched on), and to the store sites above only when you paste a store link into the "New game" form.
5. Permission justification for the host permissions: "Reads the store page the user pastes into Glitchwave's New game form, to fill in the game's details."
6. Single-purpose justification: "Improves Glitchwave's pages and game submission form."

## Layout

```
EvenBetterGlitchwave/
  manifest.json
  background.js
  options.html, options.css, options.js
  icons/icon-16.png, icon-32.png, icon-48.png, icon-128.png
  modules/
    settings-schema.js      every module and its options
    settings-bridge.js      chrome.storage -> page (isolated world)
    ebgw-common.js          EBGW.start(): settings, on/off, duplicate check
    theme-toggle.js
    chart-genre-vote.js
    categorised-descriptors.js
    quick-links.js
    hover-preview.js
    genre-index.js
    genre-load-all.js
    releases-by-year.js
    profile-enhancer.js
    store-autofill.js
    store-autofill-bridge.js
```

## Adding another module

Drop a new `.js` file in `modules/`, wrap it in `(async () => { const S = await window.EBGW.start('<id>'); if (!S) return; ... })()`, add the module (with a `fingerprint`) to `settings-schema.js`, and add a `content_scripts` entry with its `matches` in `manifest.json` that loads `settings-schema.js` and `ebgw-common.js` before it. Use a unique CSS/id prefix so it can't collide with the others (`gwt-`, `gwv-`, `gw-`, `gwi-`, `gwl-`, `gwyg-`, `gwp-` and `gwsf-` are taken). If it needs another site, route it through the store bridge and add the host to `host_permissions` and the exact URL shape to `ROUTES` in `background.js`.

MIT licence · Adam Whiteley
