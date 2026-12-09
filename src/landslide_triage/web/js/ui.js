/* Shared building blocks: state store, formatting, icons, class badges. */
(function () {
  'use strict';
  const LST = window.LST;
  const M = LST.model;
  const D = window.LST_DATA;

  const state = {
    P: M.defaults(),
    level: 'europe',          // europe (Level 1 global/regional) | pilot (Level 2 corridor/valley)
    role: 'authority',        // authority | road_operator | citizen
    colorBy: 'class',         // Level 1: class | hazard | rain | ground | people
    zoneColorBy: 'hazard',    // Level 2: hazard | rain | ground | move
    selCell: null,
    selAsset: null,
    pinMode: false,           // click anywhere on map to inspect forecast (live or offline fallback)
    livePoint: null,
    blackout: (typeof navigator !== 'undefined' && navigator.onLine === false),
    basemap: (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'light',
    is3d: false,
    budget: (D.case && D.case.default_budget) || 1000000,
    guardrails: true,
    showAfter: false,
  };
  const R = {};
  const subs = [];
  let queued = false;

  function compute() {
    const P = state.P;
    R.screen = M.screen(P);
    R.hot = M.hotspots(R.screen);
    R.zh = M.zoneHazards(P);
    R.triage = M.triage(P, { zh: R.zh });
    R.byId = Object.fromEntries(R.triage.map(r => [r.id, r]));
    R.stormRain = M.stormRain(R.zh);
    R.plan = M.plan(P, state.budget, { guardrails: state.guardrails });
    R.unguarded = state.guardrails ? M.plan(P, state.budget, { guardrails: false }) : R.plan;
    let red = 0, amber = 0, pRed = 0, pAmber = 0;
    const cls = R.screen.cls, pop = D.cells.pop;
    for (let i = 0; i < cls.length; i++) {
      if (cls[i] === 2) { red++; pRed += pop[i]; } else if (cls[i] === 1) { amber++; pAmber += pop[i]; }
    }
    R.europe = { red, amber, pRed, pAmber };
    const count = c => R.triage.filter(r => r.cls === c).length;
    const people = R.triage.filter(r => r.cls !== 'GREEN').reduce((s, r) => s + r.asset.population, 0);
    R.pilot = { red: count('RED'), amber: count('AMBER'), green: count('GREEN'), people };
    const pi = M.PILOT_INDEX;
    R.pilotCell = { cls: ['GREEN', 'AMBER', 'RED'][cls[pi]], hazard: R.screen.hazard[pi], risk: R.screen.risk[pi], rain: R.screen.rain[pi] };
  }

  function shownClass(id) {
    return state.showAfter ? R.plan.after[id] : R.byId[id].cls;
  }

  function set(patch, opts) {
    for (const k in patch) {
      if (k === 'P') Object.assign(state.P, patch.P);
      else state[k] = patch[k];
    }
    const recompute = !opts || opts.recompute !== false;
    if (recompute) R.dirty = true;
    if (!queued) {
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (R.dirty) { compute(); R.dirty = false; }
        save();
        subs.forEach(fn => { try { fn(state, R); } catch (e) { console.error(e); } });
      });
    }
  }
  function on(fn) { subs.push(fn); }

  const KEY = 'lst-site-v4-' + ((D.case && D.case.id) || 'global');
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        P: state.P, role: state.role, colorBy: state.colorBy, zoneColorBy: state.zoneColorBy,
        basemap: state.basemap, budget: state.budget, level: state.level,
      }));
    } catch (e) { /* private mode */ }
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!s) return;
      Object.assign(state.P, s.P || {});
      state.P.storm = Object.assign(M.defaults().storm, (s.P || {}).storm || {});
      if (!Array.isArray(state.P.extraCauses)) state.P.extraCauses = [];
      if (state.P.forecastDay === undefined) state.P.forecastDay = null;
      if (!state.blackout) { state.P.gaugeRain = null; state.P.gaugeSource = ''; }
      if (!['forecast', 'history', 'whatif'].includes(state.P.mode)) state.P.mode = M.defaults().mode;
      ['role', 'colorBy', 'zoneColorBy', 'basemap', 'budget', 'level'].forEach(k => { if (s[k] !== undefined) state[k] = s[k]; });
    } catch (e) { /* ignore */ }
    if (state.blackout) state.basemap = 'offline';
    else if (state.basemap === 'offline') state.basemap = 'light';
    if (!SCEN[state.P.scenario]) state.P.scenario = M.defaults().scenario;
    const steps = M.K.BUDGET_STEPS;
    if (!(state.budget >= 0 && state.budget <= steps[steps.length - 1])) {
      state.budget = (D.case && D.case.default_budget) || steps[Math.floor(steps.length / 2)];
    }
    if (state.zoneColorBy === 'move' && !(D.compartments || []).length) state.zoneColorBy = 'hazard';
  }

  const nf0 = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
  const fmt = {
    int: x => nf0.format(Math.round(x)),
    num: (x, d) => (x === null || x === undefined || isNaN(x)) ? '–' : Number(x).toFixed(d === undefined ? 2 : d),
    mm: x => nf0.format(Math.round(x)) + ' mm',
    eur: x => x >= 1e6 ? '€' + (x / 1e6).toFixed(x % 1e6 === 0 ? 0 : 2).replace(/\.?0+$/, '') + ' M' : x >= 1e3 ? '€' + nf0.format(x / 1e3) + ' k' : '€' + nf0.format(x),
    people: x => x >= 1e6 ? (x / 1e6).toFixed(1).replace(/\.0$/, '') + ' M' : x >= 1e4 ? nf0.format(x / 1e3) + ' k' : nf0.format(x),
    pct: x => Math.round(x * 100) + ' %',
    signedPct: x => (x >= 0 ? '+' : '−') + Math.round(Math.abs(x) * 100) + ' %',
    date: s => s ? new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '',
    shortDate: s => s ? new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '',
  };
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const P_ = {
    overview: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM14 4v3h6V4zM4 20h6v-3H4z"/>',
    map: '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8v-13"/><path d="M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8"/>',
    book: '<path d="M3 5.5C5.5 4 8.5 4 12 6c3.5-2 6.5-2 9-.5V19c-2.5-1.5-5.5-1.5-9 .5-3.5-2-6.5-2-9-.5z"/><path d="M12 6v13.5"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    rain: '<path d="M7 15a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 7.5h.5a3.75 3.75 0 0 1 0 7.5"/><path d="M8 18.5 7 21M12 17.5l-1 3M16 18.5l-1 2.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
    sunrain: '<path d="M8.5 3v1.5M3.8 5.3l1 1M2 10h1.5M12.7 5.3l-1 1"/><path d="M5.6 11.2A3 3 0 0 1 11 8.1"/><path d="M9 17.5a3.5 3.5 0 0 1-.4-6.98A4.8 4.8 0 0 1 17.8 10h.45a3.3 3.3 0 0 1 0 6.6"/><path d="m10 20-.8 1.8M14 19l-.8 2M18 19.5l-.6 1.5"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    mountain: '<path d="m2.5 20 7-11.5 4 6.5 2.5-3.5 5.5 8.5z"/><path d="m7.2 12.4 2.3 1.4 1.6-1.8"/>',
    shield: '<path d="M12 3 4.5 6v5.6c0 4.4 3.2 8.2 7.5 9.4 4.3-1.2 7.5-5 7.5-9.4V6z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>',
    euro: '<path d="M17.5 6.6A7 7 0 1 0 17.5 17.4"/><path d="M3.5 10h9M3.5 14h9"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".6" fill="currentColor"/>',
    external: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    download: '<path d="M12 4v11M7 10.5 12 15.5 17 10.5M5 20h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/>',
    cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    reset: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.2A6.5 6.5 0 0 1 21.5 20"/>',
    road: '<path d="M8.5 3 4 21M15.5 3 20 21M12 5v2.5M12 11v2.5M12 17v2.5"/>',
    bridge: '<path d="M2.5 16h19M5 16v4.5M19 16v4.5"/><path d="M2.5 11.5c3.3 0 5-3.5 9.5-3.5s6.2 3.5 9.5 3.5"/><path d="M8 9.4V16M12 8v8M16 9.4V16"/>',
    home: '<path d="m3 11 9-7 9 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
    school: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c0 1.4 2.7 3 6 3s6-1.6 6-3v-5M22 9v5"/>',
    health: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>',
    alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.2 2.8 2.8L16.2 9.5"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3.2-3.2a4 4 0 0 0-5.7-5.7l-1.1 1.1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.1-1.1"/>',
    graph: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="m8.3 10.9 7.4-3.7M8.3 13.1l7.4 3.7"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
    unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 6.8-1.2"/>',
    drop: '<path d="M12 3.5s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/>',
    thermo: '<path d="M14 14.6V5a2 2 0 0 0-4 0v9.6a4 4 0 1 0 4 0z"/><path d="M12 11v6"/>',
    drill: '<path d="M12 3v13M8.5 7.5h7M9.5 12h5"/><path d="m12 16 2.5 5h-5z"/>',
    slide: '<path d="M3 19.5h18"/><path d="M4 19.5 11 6l3 5 2-2 4 10.5"/><circle cx="16.5" cy="15.5" r="1.2"/><circle cx="13.5" cy="17.6" r="1"/>',
    clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5V3.5h6v1M8.5 10h7M8.5 13.5h7M8.5 17h4"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    play: '<path d="M7 4.5 19 12 7 19.5z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    satellite: '<path d="m13 7 4 4M4.5 15.5l4 4"/><path d="m10.5 9.5 4 4-3 3-4-4z"/><path d="m14.5 5.5 2-2 4 4-2 2M5.5 14.5l-2 2 4 4 2-2"/><path d="M17 17.5a4 4 0 0 0 1.5-3M19.5 20a7.5 7.5 0 0 0 2-5"/>',
    terrain: '<path d="m2.5 19 6-9 3.5 5 2.5-3.5 7 7.5z"/><path d="M15.5 6.5a2 2 0 1 0 0-.01"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 3.5 2 3.5H5"/>',
    code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
    rail: '<path d="M8 3 5 21M16 3l3 18M6.6 8h10.8M6 13h12M5.3 18h13.4"/>',
    move: '<path d="M3 17c3-1 4-5 7-5s3 3 6 3 3-4 5-6"/><path d="m17 6 4 3-1 4.5"/>',
    switch: '<path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/>',
    activity: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-11A6.5 6.5 0 1 1 18.5 10c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/>',
    wifiOff: '<path d="M2 2l20 20"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 12.8a10 10 0 0 1 5.2-2.6M14.2 10.2a10 10 0 0 1 4.8 2.6"/><path d="M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1a15 15 0 0 1 11.3 3.7"/><circle cx="12" cy="19.5" r=".7" fill="currentColor"/>',
    radio: '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5M19.1 4.9c3.9 3.9 3.9 10.2 0 14.1M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><circle cx="12" cy="12" r="2"/>',
    fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  };
  function icon(name, cls) {
    return '<svg class="i ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (P_[name] || '') + '</svg>';
  }

  const CLS = {
    RED: { n: 3, label: 'Act now', icon: 'alert', color: '#dc3c3d', desc: 'Close, evacuate or secure now' },
    AMBER: { n: 2, label: 'Inspect', icon: 'eye', color: '#fbb315', desc: 'Inspect within 48 hours' },
    GREEN: { n: 1, label: 'Monitor', icon: 'check', color: '#0aac23', desc: 'Routine monitoring' },
  };
  const CLS_BY_CODE = ['GREEN', 'AMBER', 'RED'];
  function badge(c, opts) {
    const k = CLS[c] || CLS.GREEN;
    const small = opts && opts.small ? ' lvl-sm' : '';
    return '<span class="lvl lvl-' + c.toLowerCase() + small + '" title="Level ' + k.n + ': ' + k.desc + '"><b>' + k.n + '</b>' + k.label + '</span>';
  }
  const TYPE = {
    road_segment: { label: 'Road', icon: 'road' },
    bridge: { label: 'Bridge', icon: 'bridge' },
    settlement: { label: 'Settlement', icon: 'home' },
    building: { label: 'Building', icon: 'school' },
    railway_segment: { label: 'Railway', icon: 'rail' },
  };
  function assetIcon(a) {
    if (a.type === 'building') return /health/i.test(a.name) ? 'health' : 'school';
    return (TYPE[a.type] || TYPE.road_segment).icon;
  }

  const SCEN = {};
  D.scenarios.forEach(s => {
    const kind = s.kind || (s.id === 'live_forecast' || s.id === 'peak_7d' ? 'forecast' : 'history');
    SCEN[s.id] = { kind, label: s.label, short: s.short || s.label, sub: s.sub || '', icon: s.icon || 'rain', desc: s.desc || '', date: s.date || '', declared: s.declared || '', eval: s.eval || null };
  });
  SCEN.custom = { kind: 'whatif', label: 'Custom storm', short: 'Custom storm', sub: 'drag on the map', icon: 'target', desc: 'Drag a hypothetical storm anywhere on the map and combine climate, soil wetness, terrain and non-weather stressors.' };

  const FORECAST_SCENS = D.scenarios.filter(s => SCEN[s.id].kind === 'forecast');
  const HISTORY_SCENS = D.scenarios.filter(s => SCEN[s.id].kind === 'history');

  function setMode(mode, scenId) {
    const P = state.P;
    const patch = { mode };
    if (mode === 'forecast') {
      const target = (scenId && SCEN[scenId] && SCEN[scenId].kind === 'forecast')
        ? scenId
        : (SCEN[P.scenario] && SCEN[P.scenario].kind === 'forecast' ? P.scenario : ((FORECAST_SCENS[0] && FORECAST_SCENS[0].id) || D.scenarios[0].id));
      Object.assign(patch, {
        scenario: target, forecastDay: null,
        rainScale: 1, climate: 0, dryDays: null, ant14: null, terrainOverride: '', extraCauses: [],
      });
    } else if (mode === 'history') {
      const defHist = (D.case && D.case.default_scenario && SCEN[D.case.default_scenario] && SCEN[D.case.default_scenario].kind === 'history')
        ? D.case.default_scenario
        : ((HISTORY_SCENS[0] && HISTORY_SCENS[0].id) || D.scenarios[0].id);
      const target = (scenId && SCEN[scenId] && SCEN[scenId].kind === 'history')
        ? scenId
        : (SCEN[P.scenario] && SCEN[P.scenario].kind === 'history' ? P.scenario : defHist);
      Object.assign(patch, {
        scenario: target, forecastDay: null, gaugeRain: null, gaugeSource: '',
        rainScale: 1, climate: 0, dryDays: null, ant14: null, terrainOverride: '', extraCauses: [],
      });
    } else {
      const target = scenId || (P.scenario === 'custom' ? 'custom' : P.scenario);
      Object.assign(patch, { scenario: target, forecastDay: null });
    }
    set({ P: patch, livePoint: null });
  }

  function setBlackout(on) {
    const patchP = on
      ? (state.P.mode === 'history'
        ? {
            mode: 'forecast',
            scenario: (FORECAST_SCENS[0] && FORECAST_SCENS[0].id) || state.P.scenario,
            forecastDay: null,
          }
        : {})
      : { gaugeRain: null, gaugeSource: '' };
    set({
      blackout: !!on,
      basemap: on ? 'offline' : (state.basemap === 'offline' ? 'light' : state.basemap),
      P: patchP,
    });
  }

  function modeBadge(P) {
    if (state.blackout && M.hasCorridorGauge(P)) return { cls: 'mb-blackout', tag: 'BLACKOUT · LOCAL', icon: 'wifiOff' };
    if (state.blackout) return { cls: 'mb-blackout', tag: 'BLACKOUT · CACHED', icon: 'wifiOff' };
    if (P.mode === 'history') return { cls: 'mb-history', tag: 'HISTORY', icon: 'flag' };
    if (P.mode === 'whatif') return { cls: 'mb-whatif', tag: 'WHAT-IF SIM', icon: 'sliders' };
    return { cls: 'mb-forecast', tag: 'LIVE FORECAST', icon: 'rain' };
  }

  const NAMES = {
    region: (D.region && D.region.short) || 'Global',
    regionLevel: (D.region && D.region.label) || 'Global screening',
    pilot: (D.pilot && D.pilot.short) || 'Pilot corridor',
  };
  function scenarioLine(P) {
    if (M.hasCorridorGauge(P)) {
      return 'Local gauge: ' + Math.round(P.gaugeRain) + ' mm (' + NAMES.pilot + ')';
    }
    if (P.mode === 'forecast' && P.forecastDay !== null && P.forecastDay !== undefined) {
      const dates = M.forecastDayDates();
      const dt = dates[P.forecastDay];
      return 'Forecast Day ' + (P.forecastDay + 1) + (dt ? ' · ' + fmt.shortDate(dt) : '');
    }
    const sc = SCEN[P.scenario];
    const parts = [sc ? sc.label : P.scenario];
    if (P.mode === 'whatif') {
      if (P.rainScale !== 1) parts.push('rain ×' + P.rainScale.toFixed(2));
      if (P.climate) parts.push('+' + P.climate + ' °C');
      if (P.ant14 !== null) parts.push(P.ant14 + ' mm wet');
      if (P.dryDays !== null) parts.push(P.dryDays + ' dry d');
      if (P.terrainOverride) parts.push(P.terrainOverride.replace(/_/g, ' '));
      if (P.extraCauses && P.extraCauses.length) parts.push('+' + P.extraCauses.length + ' cause' + (P.extraCauses.length > 1 ? 's' : ''));
    }
    return parts.join(' · ');
  }

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  function bar(v, cls) {
    const w = Math.max(0, Math.min(1, v)) * 100;
    return '<span class="mbar ' + (cls || '') + '"><span style="width:' + w.toFixed(1) + '%"></span></span>';
  }
  const isCitizen = () => state.role === 'citizen';
  const canSeeInspections = () => state.role !== 'citizen';
  function visibleAsset(a) {
    const types = D.roles[state.role] && D.roles[state.role].types;
    return !types || types.indexOf(a.type) >= 0;
  }

  function toast(msg) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove('show'), 2800);
  }

  LST.ui = {
    state, R, set, setMode, setBlackout, modeBadge, on, compute, load, fmt, esc, icon, CLS, CLS_BY_CODE, badge, TYPE, assetIcon,
    SCEN, FORECAST_SCENS, HISTORY_SCENS, NAMES, scenarioLine, $, $$, bar, isCitizen, canSeeInspections, visibleAsset, toast, shownClass,
  };
})();
