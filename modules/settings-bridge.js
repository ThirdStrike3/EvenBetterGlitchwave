/*
 * EvenBetterGlitchwave - settings bridge (isolated world)
 *
 * The modules run in the page's main world, which can't read
 * chrome.storage. This content script can: it copies the saved settings onto
 * <html data-ebgw-settings="..."> as JSON and fires "ebgw:settings" on
 * document, which ebgw-common.js waits for. Settings are read once per page
 * load; changes on the options page take effect on the next reload.
 */

(() => {
  'use strict';

  const KEY = 'ebgw'; // EBGW_SCHEMA.storageKey

  function publish(value) {
    const root = document.documentElement;
    if (!root) {
      // Not even <html> yet - try again as soon as there is one.
      document.addEventListener('readystatechange', () => publish(value), { once: true });
      return;
    }
    root.dataset.ebgwSettings = JSON.stringify(value && typeof value === 'object' ? value : {});
    document.dispatchEvent(new Event('ebgw:settings'));
  }

  try {
    chrome.storage.sync.get(KEY, result => {
      publish(chrome.runtime.lastError ? {} : result[KEY]);
    });
  } catch {
    // Extension reloaded under an open tab: defaults until the tab reloads.
    publish({});
  }
})();
