/*
 * EvenBetterGlitchwave - Header theme toggle
 *
 * Replaces Glitchwave's unlabeled floating circle in the bottom-right corner
 * with a sun/moon button in the header that switches between the light and
 * night themes.
 *
 * Ported from the userscript "Glitchwave: Header Theme Toggle" 1.0.0
 * by Adam Whiteley. MIT licence.
 */

(async () => {
  'use strict';

  // Settings, on/off and the duplicate-copy check: see ebgw-common.js.
  const S = await window.EBGW.start('theme-toggle');
  if (!S) return;

  /* ------------------------------------------------------------------ *
   * Options (set on the extension's options page)
   * ------------------------------------------------------------------ */

  // Hide the site's own floating circle once the header button is showing.
  // It comes back automatically on layouts where the header button isn't
  // visible (e.g. the narrow mobile header), so there is always a toggle.
  const HIDE_FLOATING_CIRCLE = S.hideFloatingCircle;

  /* ------------------------------------------------------------------ *
   * Guard
   * ------------------------------------------------------------------ */

  if (window.__gwThemeToggleLoaded) return;
  window.__gwThemeToggleLoaded = true;

  const ROOT = document.documentElement;
  const HEADER_LINKS = document.querySelector('header .header_links');
  if (!HEADER_LINKS) return;

  /* ------------------------------------------------------------------ *
   * Theme state - same storage and class the site itself uses
   * ------------------------------------------------------------------ */

  const isNight = () => ROOT.classList.contains('theme_night');

  function toggleTheme() {
    // Prefer the site's own function so anything else hooked to it still runs.
    if (typeof window.switchTheme === 'function' && window.jQuery) {
      window.switchTheme();
      return;
    }
    const night = !isNight();
    ROOT.classList.toggle('theme_night', night);
    try {
      localStorage.theme = night ? 'night' : 'default';
    } catch {
      /* storage blocked - the switch still works for this page */
    }
    if (window.rym_initdata) window.rym_initdata.theme = night ? 'night' : 'default';
  }

  /* ------------------------------------------------------------------ *
   * Button
   * ------------------------------------------------------------------ */

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function icon(paths) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  }

  const SUN = icon([
    'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
    'M12 2v2', 'M12 20v2',
    'M4.93 4.93l1.41 1.41', 'M17.66 17.66l1.41 1.41',
    'M2 12h2', 'M20 12h2',
    'M4.93 19.07l1.41-1.41', 'M17.66 6.34l1.41-1.41'
  ]);
  const MOON = icon(['M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z']);

  const style = document.createElement('style');
  style.textContent = `
    .gwt-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2em;
      height: 2em;
      margin: 0 .25em;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: inherit;
      cursor: pointer;
      vertical-align: middle;
      transition: background .15s;
    }
    .gwt-toggle:hover { background: rgba(127, 127, 127, .18); }
    .gwt-toggle:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
    .gwt-toggle svg { display: block; }
  `;
  document.head.appendChild(style);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'gwt-toggle header_item';
  button.addEventListener('click', e => {
    e.preventDefault();
    toggleTheme();
    render();
  });

  // Show what clicking will switch TO: a moon in light mode, a sun at night.
  function render() {
    const night = isNight();
    button.replaceChildren(night ? SUN : MOON);
    const label = night ? 'Switch to light theme' : 'Switch to night theme';
    button.title = label;
    button.setAttribute('aria-label', label);
  }

  // Sit after the "community" link, before the closing divider.
  const dividers = HEADER_LINKS.querySelectorAll(':scope > .divider');
  const lastDivider = dividers[dividers.length - 1];
  if (lastDivider && lastDivider !== dividers[0]) lastDivider.before(button);
  else HEADER_LINKS.appendChild(button);

  render();

  // Keep the icon right if the theme changes some other way (the old
  // circle, another script, another tab).
  new MutationObserver(render).observe(ROOT, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('storage', e => {
    if (e.key !== 'theme') return;
    ROOT.classList.toggle('theme_night', e.newValue === 'night');
  });

  /* ------------------------------------------------------------------ *
   * The old floating circle
   * ------------------------------------------------------------------ */

  if (HIDE_FLOATING_CIRCLE) {
    const circle = [...document.querySelectorAll('div[onclick]')]
      .find(d => /switchTheme\s*\(/.test(d.getAttribute('onclick')) && d.style.position === 'fixed');

    if (circle) {
      const sync = () => {
        const visible = button.offsetParent !== null && getComputedStyle(button).visibility !== 'hidden';
        circle.style.display = visible ? 'none' : '';
      };
      sync();
      window.addEventListener('resize', sync);
    }
  }
})();
