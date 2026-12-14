/*
 * EvenBetterGlitchwave - shared start-up for every module (main world)
 *
 * Each module begins with
 *
 *   const S = await EBGW.start('<module id>');
 *   if (!S) return;
 *
 * and start():
 *   - waits for the reader's settings, which settings-bridge.js (isolated
 *     world, the only side that can read chrome.storage) copies onto
 *     <html data-ebgw-settings="...">; falls back to the defaults if the
 *     bridge hasn't answered within BRIDGE_WAIT_MS, so a hiccup there never
 *     stops the extension working;
 *   - returns null if the reader switched the module off;
 *   - returns null, and shows a notice, if another copy of the module (the
 *     old userscript, usually) has already drawn on this page - and keeps
 *     checking for a few seconds in case that copy starts after this one;
 *   - otherwise returns the module's options, defaults filled in.
 *
 * Loaded into several content-script entries on the same page, so it must
 * be safe to run more than once.
 */

(() => {
  'use strict';
  if (window.EBGW) return;

  const SCHEMA = window.EBGW_SCHEMA;
  const ATTR = 'ebgwSettings';          // <html data-ebgw-settings>
  const READY_EVENT = 'ebgw:settings';  // fired on document by the bridge
  const BRIDGE_WAIT_MS = 1500;
  const RECHECK_MS = [1500, 5000, 12000];

  /* ---- settings ---- */

  function readAttr() {
    const raw = document.documentElement?.dataset[ATTR];
    if (raw == null) return undefined;
    try {
      const v = JSON.parse(raw);
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  }

  let storedPromise = null;

  function stored() {
    if (!storedPromise) {
      storedPromise = new Promise(resolve => {
        const now = readAttr();
        if (now !== undefined) return resolve(now);

        let timer = null;
        const done = () => {
          clearTimeout(timer);
          document.removeEventListener(READY_EVENT, done);
          resolve(readAttr() || {});
        };
        timer = setTimeout(done, BRIDGE_WAIT_MS);
        document.addEventListener(READY_EVENT, done);
      });
    }
    return storedPromise;
  }

  function coerce(opt, value) {
    if (value === undefined || value === null) return opt.default;
    switch (opt.type) {
      case 'bool':
        return typeof value === 'boolean' ? value : opt.default;
      case 'number': {
        const n = Number(value);
        if (!Number.isFinite(n)) return opt.default;
        return Math.min(opt.max ?? Infinity, Math.max(opt.min ?? -Infinity, n));
      }
      case 'text':
        return typeof value === 'string' && (!opt.pattern || new RegExp(opt.pattern).test(value))
          ? value
          : opt.default;
      default:
        return opt.default;
    }
  }

  const moduleDef = id => SCHEMA?.modules.find(m => m.id === id) || null;

  function resolveModule(all, id) {
    const saved = (all.modules && all.modules[id]) || {};
    const byDefault = moduleDef(id)?.defaultEnabled !== false;
    const out = { enabled: typeof saved.enabled === 'boolean' ? saved.enabled : byDefault };
    for (const opt of moduleDef(id)?.options || []) out[opt.key] = coerce(opt, saved[opt.key]);
    return out;
  }

  function resolveGlobal(all) {
    const out = {};
    for (const opt of SCHEMA?.global || []) out[opt.key] = coerce(opt, all[opt.key]);
    return out;
  }

  /* ---- "running twice" notice ---- */

  const warned = new Set();
  let noticeList = null;

  function notice() {
    if (noticeList?.isConnected) return noticeList;

    const box = document.createElement('div');
    box.id = 'ebgw-dup-notice';
    box.setAttribute('role', 'status');
    Object.assign(box.style, {
      position: 'fixed', right: '16px', bottom: '16px', zIndex: '2147483000',
      maxWidth: '380px', padding: '12px 14px 12px 14px',
      font: '13px/1.45 system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif',
      color: '#222', background: '#fff8e1', border: '1px solid #e0b84a', borderRadius: '6px',
      boxShadow: '0 4px 16px rgba(0,0,0,.18)'
    });

    const title = document.createElement('div');
    title.textContent = 'EvenBetterGlitchwave is running alongside a userscript';
    Object.assign(title.style, { fontWeight: '700', marginBottom: '4px', paddingRight: '18px' });

    noticeList = document.createElement('ul');
    Object.assign(noticeList.style, { margin: '0 0 6px', paddingLeft: '18px' });

    const tail = document.createElement('div');
    tail.textContent = 'Disable the userscript in Tampermonkey / Violentmonkey - the extension does the same job. ' +
      'This warning can be turned off in the extension’s settings.';
    Object.assign(tail.style, { color: '#555', fontSize: '12px' });

    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.title = 'Dismiss';
    close.setAttribute('aria-label', 'Dismiss');
    Object.assign(close.style, {
      position: 'absolute', top: '4px', right: '6px', border: '0', background: 'none',
      font: 'inherit', fontSize: '18px', lineHeight: '1', color: '#555', cursor: 'pointer'
    });
    close.addEventListener('click', () => box.remove());

    box.append(close, title, noticeList, tail);
    (document.body || document.documentElement).appendChild(box);
    return noticeList;
  }

  function warnDuplicate(def) {
    if (warned.has(def.id)) return;
    warned.add(def.id);
    console.warn(`[EvenBetterGlitchwave] ${def.label} is running twice on this page - ` +
      `is the "${def.userscript}" userscript still enabled?`);

    const li = document.createElement('li');
    const name = document.createElement('b');
    name.textContent = def.label;
    li.append(name, ` - the “${def.userscript}” userscript`);
    notice().appendChild(li);
  }

  /* ---- start ---- */

  async function start(id) {
    const all = await stored();
    const settings = resolveModule(all, id);
    if (!settings.enabled) return null;

    const def = moduleDef(id);
    const fingerprint = def?.fingerprint;
    if (fingerprint) {
      const warn = resolveGlobal(all).warnDuplicates;

      // Another copy got here first: step aside rather than draw it twice.
      if (document.querySelector(fingerprint)) {
        if (warn) warnDuplicate(def);
        return null;
      }

      // Or it may start after this one - nothing to undo then, but say so.
      if (warn) {
        for (const ms of RECHECK_MS) {
          setTimeout(() => {
            if (document.querySelectorAll(fingerprint).length > 1) warnDuplicate(def);
          }, ms);
        }
      }
    }

    return settings;
  }

  window.EBGW = Object.freeze({ start });
})();
