/* Router, header and start-up. Pages live in js/pages/; each has init() and render(). */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui, D = window.LST_DATA;
  const { state, icon } = U;
  const $ = U.$, $$ = U.$$;
  const PAGES = { overview: 'Overview', map: 'Live map', assets: 'Assets & actions', data: 'Data & sources', method: 'Pattern & method' };
  let current = null;

  function hydrateIcons(root) {
    $$('i[data-icon]', root).forEach(el => { el.outerHTML = icon(el.dataset.icon); });
  }

  function parseHash() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const [name, anchor] = h.split('/');
    return { name: PAGES[name] ? name : 'map', anchor: anchor || '' };
  }

  function show(name, anchor) {
    const allowed = U.roleMeta().pages;
    if (allowed.indexOf(name) < 0) name = 'map';
    const changed = current !== name;
    current = name;
    $$('.page').forEach(s => s.classList.toggle('active', s.id === 'page-' + name));
    const brand = $('#brand-home');
    if (brand) {
      brand.classList.toggle('active', name === 'map');
      if (name === 'map') brand.setAttribute('aria-current', 'page'); else brand.removeAttribute('aria-current');
    }
    $$('#nav a').forEach(a => {
      const on = a.dataset.page === name;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.body.classList.toggle('on-map', name === 'map');
    document.body.classList.remove('menu-open', 'ins-open');
    $('#menu-btn').setAttribute('aria-expanded', 'false');
    document.title = PAGES[name] + ' · ' + (D.case && D.case.short ? D.case.short + ' · ' : '') + 'grip';
    const page = LST.pages[name];
    if (page && page.init) page.init();
    if (page && page.render) page.render();
    if (name === 'map') requestAnimationFrame(() => {
      LST.map.resize();
      if (pending && LST.map.isReady()) { if (pending === 'pilot') LST.map.goPilot(); else LST.map.goEurope(); }
      pending = null;
    });
    if (anchor) {
      const el = document.getElementById(anchor);
      if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: changed ? 'auto' : 'smooth', block: 'start' }));
    } else if (changed) {
      window.scrollTo(0, 0);
    }
  }

  function route() {
    const { name, anchor } = parseHash();
    show(name, anchor);
  }

  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (href.startsWith('#/')) return;
    const el = document.getElementById(href.slice(1));
    if (el) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); history.replaceState(null, '', '#/' + current + '/' + href.slice(1)); }
  });

  function watchToc() {
    const links = $$('.toc a');
    const targets = links.map(a => document.getElementById(a.getAttribute('href').slice(1))).filter(Boolean);
    const io = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        const id = en.target.id;
        links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + id));
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    targets.forEach(t => io.observe(t));
  }

  function renderHeader() {
    const P = state.P;
    const mb = U.modeBadge(P);
    const rm = U.roleMeta();
    document.body.dataset.role = state.role;
    const ns = $('#nav-status');
    if (ns) ns.innerHTML = '<span class="mode-tag ' + mb.cls + '">' + mb.tag + '</span> <b>' + U.esc(U.scenarioLine(P)) + '</b>';
    $('#role').value = state.role;
    const rIc = $('#role-ic');
    if (rIc) rIc.innerHTML = icon(rm.icon);
    const rWrap = $('#role-wrap');
    if (rWrap) rWrap.className = 'role-select role-' + state.role;

    // Tailor header nav links & labels cleanly per active role
    $$('#nav a[data-roles]').forEach(a => {
      const roles = (a.dataset.roles || '').split(',');
      a.hidden = roles.indexOf(state.role) < 0;
      const sp = a.querySelector('span');
      if (sp) {
        const key = 'label' + state.role.replace(/(^|_)([a-z])/g, (_, __, c) => c.toUpperCase());
        sp.textContent = sp.dataset[key] || sp.dataset.labelDefault || sp.textContent;
      }
    });

    const bBtn = $('#blackout-btn');
    if (bBtn) {
      bBtn.classList.toggle('on', !!state.blackout);
      bBtn.innerHTML = icon(state.blackout ? 'wifiOff' : 'radio') + '<span>' + (state.blackout ? 'Blackout ON' : 'Offline') + '</span>';
    }
    document.body.classList.toggle('in-blackout', !!state.blackout);
    const bar = $('#blackout-bar');
    if (bar) {
      const fm = (D.meta && D.meta.forecastMeta) || {};
      bar.hidden = !state.blackout;
      if (state.blackout) {
        const fcWin = fm.forecast_start ? (fm.forecast_start + ' → ' + (fm.forecast_end || '')) : 'cached scenarios';
        const gTxt = M.hasCorridorGauge(P) ? (' · ' + U.esc(U.NAMES.pilot) + ' gauge: <b>' + Math.round(P.gaugeRain) + ' mm/72 h</b>') : '';
        bar.innerHTML = '<span class="bb-msg">' + icon('wifiOff') + '<b>BLACKOUT MODE</b> · 0 external APIs/tiles · Local cache (' +
          U.esc(fcWin) + ')' + gTxt + '</span>' +
          '<span class="bb-acts"><button type="button" class="btn btn-sm" id="bb-bulletin">' + icon('fileText') + 'Radio / SMS bulletin</button>' +
          '<button type="button" class="btn btn-sm" id="bb-exit">Exit blackout</button></span>';
      }
      document.documentElement.style.setProperty('--bo-h', state.blackout ? (bar.offsetHeight + 'px') : '0px');
      if (current === 'map') requestAnimationFrame(() => LST.map.resize());
    }
  }

  let pending = null;
  function goPilot() {
    U.set({ level: 'pilot', selCell: null }, { recompute: false });
    if (current !== 'map') { pending = 'pilot'; location.hash = '#/map'; return; }
    LST.map.goPilot();
  }
  function goEurope() {
    U.set({ level: 'europe', selAsset: null }, { recompute: false });
    if (current !== 'map') { pending = 'europe'; location.hash = '#/map'; return; }
    LST.map.goEurope();
  }

  function applyCase() {
    const C = D.case || {}, N = U.NAMES;
    const fm = (D.meta && D.meta.forecastMeta) || {};
    const bSub = $('.brand-sub');
    if (bSub) bSub.textContent = (C.short || 'Europe') + ' · Early Warning';
    const lv = $('#level-seg');
    lv.querySelector('[data-level="europe"]').innerHTML = '<span class="seg-n">1</span>' + U.esc(N.regionLevel);
    lv.querySelector('[data-level="pilot"]').innerHTML = '<span class="seg-n">2</span>' + U.esc(N.pilot);
    const eb = $('#as-eyebrow');
    if (eb) eb.textContent = 'Level 2 · ' + D.pilot.name + ' · cell ' + D.region.pilot_cell;
    const pill = $('.live-pill');
    if (pill) {
      if (fm.forecast_start) {
        pill.textContent = 'Real data · ' + fm.forecast_start;
        pill.title = 'NASA Global Landslide Catalog + NASA POWER history + Open-Meteo forecast (' + fm.forecast_start + ' to ' + (fm.forecast_end || '') + ')';
      } else {
        pill.textContent = 'Real data';
      }
    }
    document.querySelectorAll('.name-pilot').forEach(e => { e.textContent = N.pilot; });
    const cases = D.cases || [];
    if (cases.length > 1) {
      const here = cases.find(c => c.id === C.id) || cases[0];
      const up = here.path ? '../' : '';
      const lab = document.createElement('label');
      lab.className = 'case-select';
      lab.innerHTML = icon('switch') + '<span>Case</span><select id="case" aria-label="Case">' +
        cases.map(c => '<option value="' + U.esc(c.id) + '"' + (c.id === here.id ? ' selected' : '') + '>' + U.esc(c.short + (c.country ? ' (' + c.country + ')' : '')) + '</option>').join('') + '</select>';
      $('.top-tools').insertBefore(lab, $('.top-tools').firstChild);
      lab.querySelector('select').addEventListener('change', e => {
        const to = cases.find(c => c.id === e.target.value);
        location.href = up + to.path + 'index.html' + location.hash;
      });
    }
  }

  function boot() {
    hydrateIcons(document);
    applyCase();
    U.load();
    U.compute();
    $('#role').addEventListener('change', e => {
      const nextRole = e.target.value;
      const meta = U.roleMeta(nextRole);
      U.set({ role: nextRole }, { recompute: false });
      if (meta.pages.indexOf(current) < 0) location.hash = '#/map';
      U.toast('Switched to ' + meta.label + ' — ' + meta.short);
    });
    const bBtn = $('#blackout-btn');
    if (bBtn) bBtn.addEventListener('click', () => {
      const next = !state.blackout;
      U.setBlackout(next);
      U.toast(next ? 'Internet Blackout Mode ON — 0 external requests, bundled map & local corridor sensors active' : 'Online mode restored — local sensor overrides cleared');
    });
    const bar = $('#blackout-bar');
    if (bar) bar.addEventListener('click', e => {
      if (e.target.closest('#bb-exit')) {
        U.setBlackout(false);
        U.toast('Online mode restored — local sensor overrides cleared');
      } else if (e.target.closest('#bb-bulletin')) {
        if (LST.pages.map && LST.pages.map.showBulletin) LST.pages.map.showBulletin();
        else { location.hash = '#/map'; setTimeout(() => { if (LST.pages.map && LST.pages.map.showBulletin) LST.pages.map.showBulletin(); }, 150); }
      }
    });
    window.addEventListener('offline', () => {
      U.setBlackout(true);
      U.toast('Connection lost — switched automatically to local Blackout Mode');
    });
    window.addEventListener('online', () => {
      if (state.blackout) U.toast('Connection detected — click "Exit blackout" whenever ready to reconnect');
    });
    $('#menu-btn').addEventListener('click', () => {
      const open = !document.body.classList.contains('menu-open');
      document.body.classList.toggle('menu-open', open);
      $('#menu-btn').setAttribute('aria-expanded', String(open));
    });
    U.on(() => {
      renderHeader();
      const page = LST.pages[current];
      if (page && page.render) page.render();
    });
    document.addEventListener('lst:map-ready', () => {
      if (state.level === 'pilot') LST.map.goPilot(false);
    });
    window.addEventListener('hashchange', route);
    renderHeader();
    route();
    watchToc();
    window.addEventListener('resize', () => { if (current === 'map') LST.map.resize(); });
  }

  LST.app = { goPilot, goEurope, current: () => current };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
