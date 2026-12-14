/*
 * EvenBetterGlitchwave - Releases by year
 *
 * Adds an on-demand bar chart to Glitchwave genre, platform and company
 * pages showing how many games were released each year.
 *
 * Ported from the userscript "Glitchwave: Releases by Year (Genres,
 * Platforms & Companies)" 1.3.0 by Adam Whiteley. MIT licence.
 *
 * How it works:
 *   Genre, platform and company pages list games 50 at a time across N pages. Nothing is
 *   fetched until you press "Generate chart". The script then reads the page count
 *   from the pager, fetches every page of the list in the background (same-origin
 *   fetch, so your login/session is used), pulls the release year out of each row,
 *   and draws a bar chart of counts per year.
 *
 *   On platform pages the year shown in each row is the release year on that
 *   platform (e.g. Final Fight on GBA counts as 2001, not 1989), so the chart shows
 *   the platform's release history. Company pages work the same way: the year is
 *   when that company released it (e.g. Final Fantasy I・II counts as 2003 for
 *   Square Enix). The All / Published / Developed views are charted separately.
 *
 *   Results are cached in sessionStorage per list. If a chart was already generated
 *   for this page in the current tab session, it is shown straight away without
 *   refetching.
 */

(async function () {
    'use strict';

    if (window.__gwYearChartLoaded) return;
    window.__gwYearChartLoaded = true;

    // Settings, on/off and the duplicate-copy check: see ebgw-common.js.
    const S = await window.EBGW.start('releases-by-year');
    if (!S) return;

    // ---------------------------------------------------------------- config
    const CONCURRENCY = S.concurrency; // parallel page fetches (options page)
    const CACHE_PREFIX = 'gwyg:'; // sessionStorage key prefix
    const CHART_W = 700;
    const CHART_H = 250;
    const PAD = { top: 14, right: 8, bottom: 24, left: 36 };

    // Page kinds this script supports. `re` captures the list's base path with
    // any /2/ /3/ page suffix stripped.
    const KINDS = [
        {
            kind: 'genre',
            re: /^(\/games\/genre\/[^/]+\/)(?:\d+\/?)?$/,
            note: 'Counts every entry in this genre list, including ports and rereleases listed separately.'
        },
        {
            kind: 'platform',
            re: /^(\/game-platform\/[^/]+\/)(?:\d+\/?)?$/,
            note: 'Counts every game in this platform list by its release year on this platform.'
        },
        {
            kind: 'company',
            // /game-company/<slug>/, /game-company/<slug>/published/, /game-company/<slug>/developed/
            re: /^(\/game-company\/[^/]+\/(?:(?:published|developed)\/)?)(?:\d+\/?)?$/,
            note: null // set from the active filter in detectPage()
        }
    ];

    // ------------------------------------------------------------- utilities
    const SVGNS = 'http://www.w3.org/2000/svg';

    function svg(tag, attrs, text) {
        const n = document.createElementNS(SVGNS, tag);
        for (const k in attrs) n.setAttribute(k, attrs[k]);
        if (text != null) n.textContent = text;
        return n;
    }

    function h(tag, attrs, text) {
        const n = document.createElement(tag);
        for (const k in (attrs || {})) {
            if (k === 'class') n.className = attrs[k];
            else n.setAttribute(k, attrs[k]);
        }
        if (text != null) n.textContent = text;
        return n;
    }

    // Which kind of list page are we on, and what is its base path?
    function detectPage() {
        for (const k of KINDS) {
            const m = location.pathname.match(k.re);
            if (!m) continue;
            let note = k.note;
            if (k.kind === 'company') {
                const f = /\/published\/$/.test(m[1]) ? 'published'
                        : /\/developed\/$/.test(m[1]) ? 'developed' : 'all';
                note = 'Counts every game in this company list' +
                    (f === 'all' ? '' : ' (' + f + ' only)') +
                    ' by the year this company released it.';
            }
            return { kind: k.kind, base: m[1], note: note };
        }
        return null;
    }

    function pageUrl(base, n) {
        return n <= 1 ? base : base + n + '/';
    }

    function pageCount() {
        const nav = document.querySelector('.page_object_section_discography [data-num-pages], [data-num-pages]');
        const n = nav ? parseInt(nav.getAttribute('data-num-pages'), 10) : 1;
        return Number.isFinite(n) && n > 0 ? n : 1;
    }

    // Pull years out of a parsed list page.
    function yearsFromDoc(doc) {
        const out = [];
        doc.querySelectorAll('li.page_discography_line').forEach(li => {
            const y = li.querySelector('.page_discography_date_year');
            if (!y) return;
            const n = parseInt(y.textContent.trim(), 10);
            if (Number.isFinite(n) && n > 1950 && n < 2100) out.push(n);
        });
        return out;
    }

    // The genre's all-time chart link, used to make bars clickable per year.
    // Platform pages have no such link, so their bars are not clickable.
    function yearChartUrl(year) {
        const a = document.querySelector('.page_chart_section_link, .page_chart_section_positions_header a');
        if (!a) return null;
        const href = a.getAttribute('href') || '';
        if (href.indexOf('all-time') === -1) return null;
        return href.replace('all-time', String(year));
    }

    async function fetchYears(base, pages, onProgress) {
        const years = [];
        let done = 0;
        let next = 1;

        async function worker() {
            while (true) {
                const n = next++;
                if (n > pages) return;
                const res = await fetch(pageUrl(base, n), { credentials: 'same-origin' });
                if (!res.ok) throw new Error('HTTP ' + res.status + ' on page ' + n);
                const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
                years.push.apply(years, yearsFromDoc(doc));
                onProgress(++done, pages);
            }
        }

        const n = Math.min(CONCURRENCY, pages);
        await Promise.all(Array.from({ length: n }, worker));
        return years;
    }

    // ------------------------------------------------------------ chart math
    function niceScale(max) {
        if (max <= 0) return { top: 1, ticks: [0, 1] };
        const pow = Math.pow(10, Math.floor(Math.log10(max)));
        const step = [1, 2, 2.5, 5, 10].map(m => m * pow).find(c => max / c <= 4) || 10 * pow;
        const top = Math.ceil(max / step) * step;
        const ticks = [];
        for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
        return { top, ticks };
    }

    function labelStep(n) {
        for (const s of [1, 2, 5, 10, 20, 25, 50]) if (n / s <= 14) return s;
        return 100;
    }

    function drawChart(counts) {
        // counts: Map<year, n> -> dense array from min to max year
        const years = Array.from(counts.keys()).sort((a, b) => a - b);
        const y0 = years[0], y1 = years[years.length - 1];
        const data = [];
        for (let y = y0; y <= y1; y++) data.push({ year: y, n: counts.get(y) || 0 });

        const innerW = CHART_W - PAD.left - PAD.right;
        const innerH = CHART_H - PAD.top - PAD.bottom;
        const max = Math.max.apply(null, data.map(d => d.n));
        const scale = niceScale(max);
        const bandW = innerW / data.length;
        const gap = Math.min(2, bandW * 0.25);
        const barW = Math.max(1, bandW - gap);
        const yPos = v => PAD.top + innerH - (v / scale.top) * innerH;

        const root = svg('svg', {
            class: 'gwyg-svg',
            viewBox: '0 0 ' + CHART_W + ' ' + CHART_H,
            preserveAspectRatio: 'none',
            role: 'img',
            'aria-label': 'Games per release year'
        });

        // horizontal gridlines + y labels
        scale.ticks.forEach(v => {
            const y = yPos(v);
            root.appendChild(svg('line', {
                class: 'gwyg-grid', x1: PAD.left, x2: CHART_W - PAD.right, y1: y, y2: y
            }));
            root.appendChild(svg('text', {
                class: 'gwyg-ylabel', x: PAD.left - 6, y: y + 3.5, 'text-anchor': 'end'
            }, String(v)));
        });

        // bars
        const step = labelStep(data.length);
        data.forEach((d, i) => {
            const x = PAD.left + i * bandW;
            const barH = d.n === 0 ? 0 : Math.max(1, (d.n / scale.top) * innerH);

            const g = svg('g', { class: 'gwyg-col', 'data-year': d.year, 'data-n': d.n });

            // full-height hit area so hovering anywhere in the column works
            g.appendChild(svg('rect', {
                class: 'gwyg-hit', x: x, y: PAD.top, width: bandW, height: innerH
            }));
            if (barH > 0) {
                g.appendChild(svg('rect', {
                    class: 'gwyg-bar',
                    x: x + (bandW - barW) / 2,
                    y: PAD.top + innerH - barH,
                    width: barW,
                    height: barH
                }));
            }
            g.appendChild(svg('title', {}, d.year + ': ' + d.n + (d.n === 1 ? ' game' : ' games')));

            const url = yearChartUrl(d.year);
            if (url && d.n > 0) {
                const a = svg('a', { class: 'gwyg-link' });
                a.setAttribute('href', url);
                a.appendChild(g);
                root.appendChild(a);
            } else {
                root.appendChild(g);
            }

            if (d.year % step === 0 || data.length <= 14) {
                root.appendChild(svg('text', {
                    class: 'gwyg-xlabel',
                    x: x + bandW / 2,
                    y: CHART_H - 8,
                    'text-anchor': 'middle'
                }, String(d.year)));
            }
        });

        // baseline
        root.appendChild(svg('line', {
            class: 'gwyg-axis',
            x1: PAD.left, x2: CHART_W - PAD.right,
            y1: PAD.top + innerH, y2: PAD.top + innerH
        }));

        return { svg: root, data: data, max: max };
    }

    // --------------------------------------------------------------- styling
    function injectStyle() {
        if (document.getElementById('gwyg-style')) return;
        const css = `
#gwyg { margin: 0 0 1em 0; padding: 0.6em 0.8em 0.8em; background: #fff;
        border: 1px solid #ddd; border-radius: 3px; font-size: 0.85em; }
#gwyg .gwyg-head { display: flex; align-items: baseline; justify-content: space-between;
        gap: 0.6em; margin-bottom: 0.4em; }
#gwyg .gwyg-title { font-weight: bold; color: #333; }
#gwyg .gwyg-readout { color: #888; font-variant-numeric: tabular-nums; white-space: nowrap; }
#gwyg .gwyg-note { color: #999; margin-top: 0.35em; font-size: 0.92em; }
#gwyg .gwyg-start { display: flex; align-items: center; gap: 0.7em; flex-wrap: wrap; }
#gwyg .gwyg-btn { font: inherit; padding: 0.35em 0.9em; cursor: pointer;
        background: #840505; color: #fff; border: 1px solid #840505; border-radius: 3px; }
#gwyg .gwyg-btn:hover { background: #a01010; border-color: #a01010; }
#gwyg .gwyg-btn:disabled { opacity: 0.6; cursor: default; }
#gwyg .gwyg-svg { display: block; width: 100%; height: 190px; overflow: visible; }
#gwyg .gwyg-bar { fill: #840505; }
#gwyg .gwyg-hit { fill: transparent; }
#gwyg .gwyg-col:hover .gwyg-bar { fill: #d22c2c; }
#gwyg .gwyg-col:hover .gwyg-hit { fill: rgba(0,0,0,0.04); }
#gwyg .gwyg-grid { stroke: #e4e4e4; stroke-width: 1; vector-effect: non-scaling-stroke; }
#gwyg .gwyg-axis { stroke: #bbb; stroke-width: 1; vector-effect: non-scaling-stroke; }
#gwyg .gwyg-xlabel, #gwyg .gwyg-ylabel { fill: #888; font-size: 10px;
        font-family: inherit; }
#gwyg .gwyg-link { cursor: pointer; }
#gwyg .gwyg-retry { cursor: pointer; text-decoration: underline; }
html.theme_night #gwyg { background: #2b2b2b; border-color: #444; }
html.theme_night #gwyg .gwyg-title { color: #ddd; }
html.theme_night #gwyg .gwyg-btn { background: #c34141; border-color: #c34141; }
html.theme_night #gwyg .gwyg-btn:hover { background: #e86a6a; border-color: #e86a6a; }
html.theme_night #gwyg .gwyg-bar { fill: #c34141; }
html.theme_night #gwyg .gwyg-col:hover .gwyg-bar { fill: #e86a6a; }
html.theme_night #gwyg .gwyg-col:hover .gwyg-hit { fill: rgba(255,255,255,0.06); }
html.theme_night #gwyg .gwyg-grid { stroke: #3d3d3d; }
html.theme_night #gwyg .gwyg-axis { stroke: #555; }
html.theme_night #gwyg .gwyg-xlabel, html.theme_night #gwyg .gwyg-ylabel { fill: #999; }
`;
        const s = h('style', { id: 'gwyg-style', type: 'text/css' }, css);
        document.head.appendChild(s);
    }

    // ------------------------------------------------------------------ main
    function mount(page) {
        const box = h('div', { id: 'gwyg' });
        const head = h('div', { class: 'gwyg-head' });
        const title = h('span', { class: 'gwyg-title' }, 'Releases by year');
        const readout = h('span', { class: 'gwyg-readout' }, '');
        head.appendChild(title);
        head.appendChild(readout);
        box.appendChild(head);
        const body = h('div', { class: 'gwyg-body' });
        box.appendChild(body);

        const col = document.querySelector('.page_object_left_column');
        if (!col) return null;

        if (page.kind === 'genre') {
            // Above the genre's mini chart, as before.
            const anchor = col.querySelector('.page_chart_minichart');
            if (anchor) col.insertBefore(box, anchor);
            else col.appendChild(box);
        } else {
            // Platform and company pages: after the info / "Also known as" sections.
            col.appendChild(box);
        }

        return { box, readout, body, note: page.note };
    }

    function render(ui, years) {
        const counts = new Map();
        years.forEach(y => counts.set(y, (counts.get(y) || 0) + 1));
        ui.body.innerHTML = '';
        if (!counts.size) {
            ui.readout.textContent = 'no dated games';
            return;
        }

        const { svg: chart, data } = drawChart(counts);
        ui.body.appendChild(chart);

        const total = years.length;
        const peak = data.reduce((a, b) => (b.n > a.n ? b : a));
        const idle = total + ' dated games · peak ' + peak.year + ' (' + peak.n + ')';
        ui.readout.textContent = idle;

        chart.addEventListener('mouseover', e => {
            const g = e.target.closest('.gwyg-col');
            if (!g) return;
            const n = +g.getAttribute('data-n');
            ui.readout.textContent = g.getAttribute('data-year') + ' — ' + n +
                (n === 1 ? ' game' : ' games');
        });
        chart.addEventListener('mouseleave', () => { ui.readout.textContent = idle; });

        ui.body.appendChild(h('div', { class: 'gwyg-note' }, ui.note));
    }

    // Show the "Generate chart" button. Nothing is fetched until it is pressed.
    function showStart(ui, base, pages, key, kind) {
        ui.readout.textContent = '';
        ui.body.innerHTML = '';
        const wrap = h('div', { class: 'gwyg-start' });
        const btn = h('button', { class: 'gwyg-btn', type: 'button' }, 'Generate chart');
        const hint = h('span', { class: 'gwyg-note' },
            'Loads all ' + pages + (pages === 1 ? ' page' : ' pages') + ' of this ' + kind + ' list.');
        hint.style.marginTop = '0';
        btn.addEventListener('click', () => {
            btn.disabled = true;
            load(ui, base, pages, key);
        });
        wrap.appendChild(btn);
        wrap.appendChild(hint);
        ui.body.appendChild(wrap);
    }

    async function load(ui, base, pages, key) {
        ui.readout.textContent = 'loading… 0/' + pages;
        try {
            const years = await fetchYears(base, pages, (done, all) => {
                ui.readout.textContent = 'loading… ' + done + '/' + all;
            });
            try { sessionStorage.setItem(key, JSON.stringify(years)); } catch (e) { /* quota */ }
            render(ui, years);
        } catch (err) {
            ui.readout.textContent = '';
            ui.body.innerHTML = '';
            const msg = h('div', { class: 'gwyg-note' }, 'Could not load the full list (' + err.message + '). ');
            const retry = h('a', { class: 'gwyg-retry' }, 'Retry');
            retry.addEventListener('click', () => load(ui, base, pages, key));
            msg.appendChild(retry);
            ui.body.appendChild(msg);
        }
    }

    function run() {
        const page = detectPage();
        if (!page) return;

        // Platform pages without a game list (or with no pager) have nothing to chart.
        if (!document.querySelector('li.page_discography_line')) return;

        injectStyle();
        const ui = mount(page);
        if (!ui) return;

        const pages = pageCount();
        const key = CACHE_PREFIX + page.base + ':' + pages;

        // Already generated earlier in this tab session? Show it without refetching.
        try {
            const hit = sessionStorage.getItem(key);
            if (hit) { render(ui, JSON.parse(hit)); return; }
        } catch (e) { /* ignore */ }

        showStart(ui, page.base, pages, key, page.kind);
    }

    run();
})();
