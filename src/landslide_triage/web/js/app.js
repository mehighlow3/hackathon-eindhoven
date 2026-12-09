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
    return { name: PAGES[name] ? name : 'overview', anchor: anchor || '' };
  }

  function show(name, anchor) {
    const changed = current !== name;
    current = name;
    $$('.page').forEach(s => s.classList.toggle('active', s.id === 'page-' + name));
    $$('#nav a').forEach(a => {
      const on = a.dataset.page === name;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.body.classList.toggle('on-map', name === 'map');
    document.body.classList.remove('menu-open', 'ins-open');
    $('#menu-btn').setAttribute('aria-expanded', 'false');
    document.title = PAGES[name] + ' · ' + (D.case && D.case.short ? D.case.short + ' · ' : '') + 'Landslide Triage';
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
    const P = state.P, R = U.R;
    const worst = R.europe.red ? U.CLS.RED.color : R.europe.amber ? U.CLS.AMBER.color : U.CLS.GREEN.color;
    const sc = U.SCEN[P.scenario] || U.SCEN.custom;
    $('#scen-pill').innerHTML = '<span class="dot" style="background:' + worst + '"></span>' + icon(sc.icon) + '<span>' + U.esc(U.scenarioLine(P)) + '</span>';
    const fm = (D.meta && D.meta.forecastMeta) || {};
    const statusBadge = fm.forecast_start
      ? '<a class="live-pill" style="display:inline-block;margin-left:auto" href="#/data">Live · ' + U.esc(fm.forecast_start) + '</a>'
      : '';
    $('#nav-status').innerHTML = '<span class="dot" style="background:' + worst + '"></span>Forecast: <b>' + U.esc(U.scenarioLine(P)) + '</b>' + statusBadge;
    $('#role').value = state.role;
    const bBtn = $('#blackout-btn');
    if (bBtn) {
      bBtn.classList.toggle('on', !!state.blackout);
      bBtn.innerHTML = icon(state.blackout ? 'wifiOff' : 'radio') + '<span>' + (state.blackout ? 'Blackout ON' : 'Offline test') + '</span>';
    }
    document.body.classList.toggle('in-blackout', !!state.blackout);
    const bar = $('#blackout-bar');
    if (bar) {
      bar.hidden = !state.blackout;
      if (state.blackout) {
        const fcWin = fm.forecast_start ? (fm.forecast_start + ' → ' + (fm.forecast_end || '')) : 'cached scenarios';
        const gTxt = P.gaugeRain !== null && P.gaugeRain !== undefined ? (' · Local input: <b>' + Math.round(P.gaugeRain) + ' mm/72 h</b>') : '';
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
    $('.brand-sub').textContent = (C.short || 'Global') + ' · Real Data';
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
    $('#role').addEventListener('change', e => U.set({ role: e.target.value }, { recompute: false }));
    const bBtn = $('#blackout-btn');
    if (bBtn) bBtn.addEventListener('click', () => {
      const next = !state.blackout;
      U.set({ blackout: next, basemap: next ? 'offline' : (state.basemap === 'offline' ? 'light' : state.basemap) }, { recompute: false });
      U.toast(next ? 'Internet Blackout Mode ON — 0 external requests, bundled map & local inputs active' : 'Online mode restored');
    });
    const bar = $('#blackout-bar');
    if (bar) bar.addEventListener('click', e => {
      if (e.target.closest('#bb-exit')) {
        U.set({ blackout: false, basemap: state.basemap === 'offline' ? 'light' : state.basemap }, { recompute: false });
      } else if (e.target.closest('#bb-bulletin')) {
        if (LST.pages.map && LST.pages.map.showBulletin) LST.pages.map.showBulletin();
        else { location.hash = '#/map'; setTimeout(() => { if (LST.pages.map && LST.pages.map.showBulletin) LST.pages.map.showBulletin(); }, 150); }
      }
    });
    window.addEventListener('offline', () => {
      U.set({ blackout: true, basemap: 'offline' }, { recompute: false });
      U.toast('Connection lost — switched automatically to local Blackout Mode');
    });
    window.addEventListener('online', () => {
      if (state.blackout) U.toast('Connection detected — click "Exit blackout" whenever ready to reconnect');
    });
    $('#scen-pill').addEventListener('click', () => {
      location.hash = '#/map';
      if (window.matchMedia('(max-width: 860px)').matches) {
        const b = document.querySelector('#mobile-tabs button[data-tab="sim"]');
        if (b) b.click();
      }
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
