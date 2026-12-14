/*
 * EvenBetterGlitchwave - store request bridge (isolated world)
 *
 * store-autofill.js runs in the page's main world so it can drive
 * Glitchwave's own form widgets, but the main world can't read other sites.
 * This content script runs in the extension's isolated world on the same
 * page, passes each store request to background.js and posts the answer
 * back. Only GET requests to the store hosts in background.js are served.
 */

(() => {
  'use strict';

  const REQUEST = 'ebgw:store-fetch';
  const RESPONSE = 'ebgw:store-fetch-result';

  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin) return;
    const msg = e.data;
    if (!msg || msg.type !== REQUEST || typeof msg.url !== 'string') return;

    const reply = data => window.postMessage({ type: RESPONSE, id: msg.id, ...data }, location.origin);

    try {
      chrome.runtime.sendMessage(
        { type: 'store-fetch', url: msg.url, timeout: msg.timeout },
        res => {
          if (chrome.runtime.lastError) reply({ error: chrome.runtime.lastError.message });
          else reply(res || { error: 'No response from the extension' });
        }
      );
    } catch (err) {
      // "Extension context invalidated" after the extension was reloaded:
      // the tab needs a reload too.
      reply({ error: `${err.message} - reload the page` });
    }
  });
})();
