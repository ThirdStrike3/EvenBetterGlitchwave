/*
 * EvenBetterGlitchwave - background service worker
 *
 * Fetches store pages for the "Autofill new game" module. Requests arrive
 * from store-autofill-bridge.js on glitchwave.com/submit/game pages only,
 * must be GET, and must match one of the ROUTES below. Nothing is stored.
 *
 * Why routes and not just hosts: the bridge can't tell store-autofill.js
 * apart from any other script running on the submit page (the site's own,
 * ads, anything injected). With a host-only check, any of them could have
 * the extension fetch, say, a logged-in account page on one of these sites
 * and read the answer. So only the exact public product URLs the autofill
 * uses are served, a redirect that leaves them is refused, and cookies go
 * only where a page reads differently without them.
 */

// Each route: host test, path (+ query) test, and whether to send cookies.
// Keep in step with the gmGet(...) calls in modules/store-autofill.js and
// host_permissions in manifest.json.
const ITCH_RESERVED = new Set(['www', 'api', 'static', 'img', 'html', 'itch', 'blog', 'docs']);

const ROUTES = [
  // SteamDB: /app/<id>/info/. Cookies: Cloudflare's clearance cookie.
  { host: h => h === 'steamdb.info', path: /^\/app\/\d+\/(?:info\/?)?$/, cookies: true },
  // Steam: the appdetails API, and the store page (cookies: the age gate).
  { host: h => h === 'store.steampowered.com', path: /^\/api\/appdetails\/?$/, cookies: false },
  // (Steam redirects /app/<id>/ to /app/<id>/<Name>/, or to /agecheck/app/<id>/.)
  { host: h => h === 'store.steampowered.com', path: /^\/(?:agecheck\/)?app\/\d+(?:\/[^/]+)?\/?$/, cookies: true },
  // Apple: the lookup API and /<cc>/app/[name/]id<n>.
  { host: h => h === 'itunes.apple.com', path: /^\/lookup\/?$/, cookies: false },
  { host: h => h === 'apps.apple.com', path: /^\/[a-z]{2}\/app\/(?:[^/]+\/)?id\d+\/?$/, cookies: false },
  // itch.io: <user>.itch.io/<game>, its data.json and devlog.rss. Never the
  // bare itch.io host (account pages live there). Cookies: logged-in pages
  // show more dates.
  {
    host: h => {
      const m = h.match(/^([a-z0-9-]+)\.itch\.io$/);
      return !!m && !ITCH_RESERVED.has(m[1]);
    },
    path: /^\/[A-Za-z0-9_-]+(?:\/(?:data\.json|devlog\.rss))?\/?$/,
    cookies: true
  },
  // GOG: the store page (for the product id) and the v2 games API.
  { host: h => h === 'www.gog.com', path: /^\/(?:[a-z]{2}\/)?game\/[A-Za-z0-9_-]+\/?$/, cookies: false },
  { host: h => h === 'api.gog.com', path: /^\/v2\/games\/\d+\/?$/, cookies: false },
  // Google Play: the details page.
  { host: h => h === 'play.google.com', path: /^\/store\/apps\/details\/?$/, cookies: false }
];

function routeFor(url) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  return ROUTES.find(r => r.host(url.hostname) && r.path.test(url.pathname)) || null;
}

// Store pages are a few hundred KB; anything far past that isn't one.
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

async function readCapped(res) {
  const declared = Number(res.headers.get('content-length'));
  if (declared > MAX_RESPONSE_BYTES) throw new Error('Response too large');

  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      reader.cancel();
      throw new Error('Response too large');
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

function senderAllowed(sender) {
  try {
    const u = new URL(sender.url || sender.origin || '');
    return u.protocol === 'https:' &&
      (u.hostname === 'glitchwave.com' || u.hostname.endsWith('.glitchwave.com')) &&
      u.pathname.startsWith('/submit/game');
  } catch {
    return false;
  }
}

// The toolbar button opens the settings page.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'store-fetch') return false;

  let url;
  try {
    url = new URL(msg.url);
  } catch {
    sendResponse({ error: 'Bad URL' });
    return false;
  }
  if (!senderAllowed(sender)) {
    sendResponse({ error: 'Not allowed from this page' });
    return false;
  }
  const route = routeFor(url);
  if (!route) {
    sendResponse({ error: `${url.hostname}${url.pathname} isn't a store page this extension may read` });
    return false;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Number(msg.timeout) || 20000, 60000));

  fetch(url.href, {
    method: 'GET',
    credentials: route.cookies ? 'include' : 'omit',
    redirect: 'follow',
    signal: controller.signal
  })
    .then(async res => {
      // A redirect must land on an allowed store page too (a game page that
      // bounces to a login or account page is refused, not returned).
      if (res.redirected && !routeFor(new URL(res.url))) {
        controller.abort();
        throw new Error(`Redirected away from the store page (to ${new URL(res.url).hostname})`);
      }
      sendResponse({ status: res.status, text: await readCapped(res), finalUrl: res.url });
    })
    .catch(err => sendResponse({ error: err.name === 'AbortError' ? 'timeout' : String(err.message || err) }))
    .finally(() => clearTimeout(timer));

  return true; // answer asynchronously
});
