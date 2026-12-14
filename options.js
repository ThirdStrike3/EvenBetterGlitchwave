/*
 * EvenBetterGlitchwave - options page
 *
 * Builds the form from EBGW_SCHEMA (modules/settings-schema.js) and saves to
 * chrome.storage.sync under one key:
 *
 *   { warnDuplicates, modules: { '<module id>': { enabled, <option>: value } } }
 *
 * Only values that differ from the defaults are stored, so a default changed
 * in a later version reaches everyone who never touched that option.
 */

(() => {
  'use strict';

  const SCHEMA = globalThis.EBGW_SCHEMA;
  const KEY = SCHEMA.storageKey;

  let state = {};
  let saveTimer = null;

  const $ = sel => document.querySelector(sel);

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'value') node[k] = v;
      else node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...[].concat(children).filter(c => c != null && c !== false));
    return node;
  }

  /* ---- reading and writing ---- */

  const moduleState = id => (state.modules ||= {})[id] ||= {};

  function setValue(target, opt, value) {
    if (value === opt.default) delete target[opt.key];
    else target[opt.key] = value;
  }

  function prune() {
    for (const [id, m] of Object.entries(state.modules || {})) {
      if (!Object.keys(m).length) delete state.modules[id];
    }
    if (state.modules && !Object.keys(state.modules).length) delete state.modules;
  }

  function showStatus(text, isError = false) {
    const s = $('#status');
    s.textContent = text;
    s.classList.toggle('error', isError);
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      prune();
      chrome.storage.sync.set({ [KEY]: state }, () => {
        if (chrome.runtime.lastError) showStatus(`Not saved: ${chrome.runtime.lastError.message}`, true);
        else showStatus('Saved ✓');
      });
    }, 250);
  }

  /* ---- form ---- */

  function optionRow(opt, target, idPrefix) {
    const id = `${idPrefix}-${opt.key}`;
    const current = target[opt.key] ?? opt.default;
    let input;

    if (opt.type === 'bool') {
      input = el('input', {
        type: 'checkbox', class: 'switch', id, checked: current === true,
        onchange: e => { setValue(target, opt, e.target.checked); save(); }
      });
    } else if (opt.type === 'number') {
      input = el('input', {
        type: 'number', id, min: opt.min, max: opt.max, step: 1, value: String(current),
        onchange: e => {
          const n = Number(e.target.value);
          if (!e.target.validity.valid || !Number.isFinite(n) || e.target.value === '') {
            showStatus(`${opt.label}: enter ${opt.min}–${opt.max}`, true);
            return;
          }
          setValue(target, opt, n);
          save();
        }
      });
    } else {
      input = el('input', {
        type: 'text', id, value: String(current), pattern: opt.pattern, spellcheck: 'false',
        onchange: e => {
          const v = e.target.value.trim().toLowerCase();
          if (opt.pattern && !new RegExp(opt.pattern).test(v)) {
            showStatus(`${opt.label}: not valid`, true);
            return;
          }
          e.target.value = v;
          setValue(target, opt, v);
          save();
        }
      });
    }

    return el('div', { class: 'opt' }, [
      el('label', { for: id, text: opt.label }),
      input,
      opt.help && el('div', { class: 'help', text: opt.help })
    ]);
  }

  function moduleCard(mod) {
    const target = moduleState(mod.id);
    const byDefault = mod.defaultEnabled !== false;
    const enabled = typeof target.enabled === 'boolean' ? target.enabled : byDefault;
    const switchId = `mod-${mod.id}`;

    const card = el('section', { class: `card${enabled ? '' : ' off'}`, 'aria-labelledby': `${switchId}-h` });

    const toggle = el('input', {
      type: 'checkbox', class: 'switch', id: switchId, checked: enabled,
      'aria-label': `${mod.label} on`,
      onchange: e => {
        if (e.target.checked === byDefault) delete target.enabled;
        else target.enabled = e.target.checked;
        card.classList.toggle('off', !e.target.checked);
        save();
      }
    });

    card.append(el('div', { class: 'card-head' }, [
      el('div', {}, [
        el('h2', { id: `${switchId}-h` }, [el('label', { for: switchId, text: mod.label })]),
        el('p', { text: mod.description })
      ]),
      toggle
    ]));

    if (mod.options.length) {
      card.append(el('div', { class: 'options' }, mod.options.map(o => optionRow(o, target, switchId))));
    }
    return card;
  }

  function render() {
    const global = $('#global');
    global.textContent = '';
    global.append(el('div', { class: 'card' }, [
      el('div', { class: 'card-head' }, [el('div', {}, [el('h2', { text: 'General' })])]),
      el('div', { class: 'options' }, SCHEMA.global.map(o => optionRow(o, state, 'global')))
    ]));

    const list = $('#modules');
    list.textContent = '';
    for (const mod of SCHEMA.modules) list.append(moduleCard(mod));
  }

  /* ---- go ---- */

  $('#version').textContent = `Version ${chrome.runtime.getManifest().version}`;

  $('#reset').addEventListener('click', () => {
    if (!confirm('Turn every module back on and reset every option to its default?')) return;
    state = {};
    chrome.storage.sync.remove(KEY, () => {
      render();
      showStatus(chrome.runtime.lastError ? `Not reset: ${chrome.runtime.lastError.message}` : 'Reset to defaults ✓',
        !!chrome.runtime.lastError);
    });
  });

  chrome.storage.sync.get(KEY, result => {
    const saved = result[KEY];
    state = saved && typeof saved === 'object' ? saved : {};
    render();
  });
})();
