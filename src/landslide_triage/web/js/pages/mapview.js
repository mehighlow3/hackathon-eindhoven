/* Live map page: streamlined 3-mode sidebar (Live | History | What-If + Blackout),
 * hero 7-day forecast graph, dynamic color-filling horizontal gauges, and
 * quantitative History (Observed vs Predicted) evaluation cards.
 */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui, D = window.LST_DATA;
  const { state, R, icon, esc, fmt } = U;
  const $ = U.$;
  let built = false;

  function fullAccess(a) {
    if (state.role === 'authority') return true;
    if (state.role === 'road_operator') return a.type === 'road_segment' || a.type === 'bridge' || a.type === 'railway_segment';
    return false;
  }
  const CELL_SAY = {
    RED: 'Heavy rain or active triggers may set off landslides here. Follow civil protection advice and avoid slope roads until the all-clear.',
    AMBER: 'Landslides are possible here under the current conditions. Check local warnings before you travel.',
    GREEN: 'No raised landslide hazard expected under the current conditions.',
  };

  function slider(o) {
    return '<div class="ctl"><div class="ctl-top"><label for="' + o.id + '">' + o.label + '</label><output id="' + o.id + '-out"></output></div>' +
      '<input type="range" id="' + o.id + '" min="' + o.min + '" max="' + o.max + '" step="' + o.step + '">' +
      (o.scale ? '<div class="ctl-scale"><span>' + o.scale[0] + '</span><span>' + o.scale[1] + '</span></div>' : '') + '</div>';
  }
  const SLIDERS = [
    { id: 's-peak', key: 'storm.peak', label: 'Rain at the centre', min: 40, max: 320, step: 5, out: v => v + ' mm in 72 h', scale: ['40 mm', '320 mm'] },
    { id: 's-radius', key: 'storm.radius', label: 'Size of the storm', min: 60, max: 700, step: 10, out: v => v + ' km', scale: ['compact', 'continental'] },
    { id: 's-scale', key: 'rainScale', label: 'Rainfall multiplier', min: 0.5, max: 2, step: 0.05, out: v => '×' + Number(v).toFixed(2) + (Number(v) === 1 ? ' · baseline' : ''), scale: ['half', 'double'] },
    { id: 's-ant14', key: 'ant14', label: 'Prior 14-day wetness', min: 0, max: 260, step: 5, out: v => v + ' mm', scale: ['dry (0)', 'soaked (260 mm)'] },
    { id: 's-dry', key: 'dryDays', label: 'Dry days before storm', min: 0, max: 60, step: 1, out: v => v + ' days', scale: ['0', '60 days'] },
  ];
  const byId = Object.fromEntries(SLIDERS.map(s => [s.id, s]));
  const getKey = k => k.startsWith('storm.') ? state.P.storm[k.slice(6)] : state.P[k];

  function extraCausesHtml() {
    const pat = D.pattern;
    if (!pat || !pat.extra_causes) return '';
    return Object.entries(pat.extra_causes).map(([k, spec]) =>
      '<label class="cause-chk"><input type="checkbox" data-cause="' + esc(k) + '"><span><b>' + esc(spec.label) + '</b><small>' + esc(spec.note) + '</small></span></label>'
    ).join('');
  }

  function terrainOptionsHtml() {
    const pat = D.pattern;
    if (!pat || !pat.terrains) return '';
    const keys = Object.keys(pat.terrains).filter(k => k !== 'default');
    return '<option value="">As mapped in catalog</option>' +
      keys.map(k => '<option value="' + esc(k) + '">' + esc(pat.terrains[k].label) + '</option>').join('');
  }

  function forecastDaysHtml() {
    const fc = D.forecastDaily || {};
    const rows = fc.pilot || (fc.cells && fc.cells[D.region.pilot_cell]) || [];
    if (!rows.length) return '';
    return '<div class="ctl" style="margin-top:10px"><div class="ctl-top"><label>Day-by-day forecast</label><output id="fc-day-out"></output></div>' +
      '<div class="fc-days" id="fc-days" role="group" aria-label="Forecast day">' +
      rows.slice(0, 7).map((r, i) =>
        '<button type="button" class="fc-day" data-day="' + i + '" title="' + esc(r.date) + '">' +
        '<b>D' + (i + 1) + '</b><span>' + esc(fmt.shortDate(r.date).replace(/\s+/, ' ')) + '</span>' +
        '<small class="fc-day-mm">' + Math.round(r.rain_72h_mm) + 'm</small></button>'
      ).join('') + '</div></div>';
  }

  function whatIfBaseOptions() {
    return '<option value="custom">Custom draggable storm (on map)</option>' +
      D.scenarios.map(s => '<option value="' + esc(s.id) + '">Scale: ' + esc(U.SCEN[s.id].label) + '</option>').join('');
  }

  function buildSim() {
    const s = byId;
    const fScens = U.FORECAST_SCENS;
    const hScens = U.HISTORY_SCENS;

    $('#sim').innerHTML =
      '<div class="p-head mode-head">' +
      '<div class="mode-tabs" id="mode-tabs" role="tablist" aria-label="Operating mode">' +
      '<button type="button" role="tab" data-mode="forecast">' + icon('rain') + '<span>Live</span></button>' +
      '<button type="button" role="tab" data-mode="history">' + icon('flag') + '<span>History</span></button>' +
      '<button type="button" role="tab" data-mode="whatif">' + icon('sliders') + '<span>What-If</span></button>' +
      '</div></div>' +

      // ---- PANE 1: LIVE FORECAST (lean, zero prose, read-only) ------------
      '<div id="pane-forecast">' +
      '<div class="p-sec"><h3>Open-Meteo forecast <span class="mode-tag mb-forecast">Read-only</span></h3>' +
      '<div class="seg" id="fc-scen" style="width:100%">' +
      fScens.map(x => {
        const sc = U.SCEN[x.id];
        return '<button type="button" data-s="' + x.id + '" style="flex:1;justify-content:center">' + icon(sc.icon) + esc(sc.short) + '</button>';
      }).join('') + '</div>' +
      forecastDaysHtml() +
      '<button class="btn btn-sm btn-block" id="btn-pin-mode" type="button" style="margin-top:12px">' + icon('pin') + 'Inspect any coordinate (Live API)</button>' +
      '<p class="lock-inline">' + icon('lock') + 'Live forecast locked · <button type="button" class="reset-link" data-go-mode="whatif">Stress-test in What-If →</button></p>' +
      '</div>' +

      // Blackout corridor sensor input — strictly hidden when online!
      '<div class="p-sec bo-active" id="sim-blackout" hidden><h3>' + icon('radio') + ' Corridor sensors <button class="reset-link" type="button" id="gauge-clear">Use cache</button></h3>' +
      '<p class="p-note" style="margin-top:0" id="bo-status"></p>' +
      '<div class="ctl" style="margin-top:8px"><div class="ctl-top"><label for="s-gauge">Local gauge / VHF</label><output id="s-gauge-out"></output></div>' +
      '<input type="range" id="s-gauge" min="0" max="280" step="5" value="0">' +
      '<div class="ctl-scale"><span>0 mm</span><span>140 mm</span><span>280 mm</span></div></div>' +
      '<div class="bo-presets" id="bo-presets">' +
      '<button type="button" class="bo-btn" data-g="75" data-src="Barometer drop −6 hPa / 3 h">Barometer −6 hPa<small>~75 mm/72 h</small></button>' +
      '<button type="button" class="bo-btn" data-g="140" data-src="VHF regional storm broadcast">VHF radio warning<small>~140 mm/72 h</small></button>' +
      '<button type="button" class="bo-btn" data-g="p75" data-src="Seasonal P75 climatology">Seasonal P75<small>inferred archive</small></button>' +
      '<button type="button" class="bo-btn" data-g="p90" data-src="Seasonal P90 severe envelope">Seasonal P90<small>severe storm</small></button>' +
      '</div>' +
      '<button class="btn btn-sm btn-block" id="btn-bulletin" type="button" style="margin-top:9px">' + icon('fileText') + 'Export Radio / SMS Bulletin</button></div>' +
      '</div>' +

      // ---- PANE 2: HISTORICAL REPLAY (read-only events + accuracy scores) -
      '<div id="pane-history" hidden>' +
      '<div class="p-sec"><h3>Historical events <span class="mode-tag mb-history">Read-only</span></h3>' +
      '<div class="hist-list" id="hi-scen">' +
      hScens.map(x => {
        const sc = U.SCEN[x.id];
        const scoreTag = sc.eval && sc.eval.score !== null && sc.eval.score !== undefined
          ? '<span class="eval-chip">' + sc.eval.score + '%</span>'
          : '';
        return '<button class="opt opt-row" type="button" data-s="' + x.id + '"><span class="opt-t">' + icon(sc.icon) + esc(sc.short) + scoreTag + '</span>' +
          '<span class="opt-s">' + esc(sc.sub) + '</span></button>';
      }).join('') + '</div>' +
      '<p class="lock-inline">' + icon('lock') + 'Recorded observations · <button type="button" class="reset-link" data-go-mode="whatif">Simulate in What-If →</button></p>' +
      '</div></div>' +

      // ---- PANE 3: WHAT-IF SIMULATOR (stress-test controls) ---------------
      '<div id="pane-whatif" hidden>' +
      '<div class="p-sec"><div class="sim-banner"><span>' + icon('sliders') + '<b>Hypothetical simulator</b></span>' +
      '<button class="btn btn-sm btn-ghost" id="sim-reset" type="button" title="Reset simulator">' + icon('reset') + 'Reset</button></div>' +
      '<div class="ctl" style="margin-top:10px"><div class="ctl-top"><label for="wi-base">Weather driver</label></div>' +
      '<select id="wi-base" style="width:100%">' + whatIfBaseOptions() + '</select></div>' +
      '</div>' +
      '<div class="p-sec" id="sim-custom"><h3>Custom storm</h3>' + slider(s['s-peak']) + slider(s['s-radius']) +
      '<p class="p-note">Drag blue marker on map. <button class="reset-link" type="button" id="storm-here">Move to centre</button></p></div>' +
      '<div class="p-sec" id="sim-scale"><h3>Rainfall &amp; climate</h3>' + slider(s['s-scale']) +
      '<div class="ctl"><div class="ctl-top"><label>Warmer climate</label><output id="clim-out"></output></div>' +
      '<div class="seg" id="clim-seg">' + [[0, 'Today'], [1.5, '+1.5°'], [2, '+2°'], [3, '+3°']].map(c => '<button type="button" data-c="' + c[0] + '">' + c[1] + '</button>').join('') + '</div></div></div>' +
      '<div class="p-sec"><h3>Soil &amp; terrain <button class="reset-link" type="button" id="ground-reset">Reset</button></h3>' +
      slider(s['s-ant14']) + slider(s['s-dry']) +
      '<div class="ctl"><div class="ctl-top"><label for="sim-terrain">Terrain override</label></div>' +
      '<select id="sim-terrain" style="width:100%">' + terrainOptionsHtml() + '</select></div></div>' +
      '<div class="p-sec"><h3>Other causes <button class="reset-link" type="button" id="cause-clear">Clear</button></h3>' +
      '<div class="cause-list" id="sim-causes">' + extraCausesHtml() + '</div></div>' +
      '<div class="p-sec" id="sim-share"><h3>Data space</h3><label class="switch"><input type="checkbox" id="sim-shared"><span></span>Road operator inspections</label></div>' +
      '<div class="p-sec"><p class="p-note" style="margin-top:0">Model thresholds live in <a href="#/method/me-hazard">Pattern &amp; method →</a></p></div>' +
      '</div>';

    // Mode tab switcher
    $('#mode-tabs').addEventListener('click', e => {
      const b = e.target.closest('button[data-mode]');
      if (!b) return;
      const m = b.dataset.mode;
      if (m === 'whatif') {
        U.setMode('whatif', 'custom');
        if (state.level !== 'europe') LST.app.goEurope();
      } else {
        U.setMode(m);
      }
    });
    $('#sim').addEventListener('click', e => {
      const gm = e.target.closest('[data-go-mode]');
      if (gm) {
        U.setMode(gm.dataset.goMode, gm.dataset.goMode === 'whatif' ? 'custom' : undefined);
        if (gm.dataset.goMode === 'whatif' && state.level !== 'europe') LST.app.goEurope();
      }
    });

    // Live forecast window & 7-day scrubber
    $('#fc-scen').addEventListener('click', e => {
      const b = e.target.closest('button[data-s]');
      if (b) U.set({ P: { mode: 'forecast', scenario: b.dataset.s, forecastDay: null } });
    });
    const fcDays = $('#fc-days');
    if (fcDays) fcDays.addEventListener('click', e => {
      const b = e.target.closest('button[data-day]');
      if (!b) return;
      const idx = Number(b.dataset.day);
      const next = state.P.forecastDay === idx ? null : idx;
      U.set({ P: { mode: 'forecast', forecastDay: next } });
    });

    // History events
    $('#hi-scen').addEventListener('click', e => {
      const b = e.target.closest('button[data-s]');
      if (b) U.setMode('history', b.dataset.s);
    });

    // Pin mode
    $('#btn-pin-mode').addEventListener('click', () => {
      const next = !state.pinMode;
      U.set({ pinMode: next }, { recompute: false });
      U.toast(next
        ? (state.blackout ? 'Click anywhere on the map to inspect the nearest cached 7-day forecast' : 'Click anywhere on the map to query live Open-Meteo rainfall & hourly intensity')
        : 'Coordinate inspect mode off');
    });

    // Blackout corridor sensors
    const gSlider = $('#s-gauge');
    if (gSlider) gSlider.addEventListener('input', () => {
      const v = Number(gSlider.value);
      U.set({ P: { gaugeRain: v, gaugeSource: 'Manual local rain gauge' } });
    });
    const gClear = $('#gauge-clear');
    if (gClear) gClear.addEventListener('click', () => {
      U.set({ P: { gaugeRain: null, gaugeSource: '' } });
      U.toast('Restored cached forecast for ' + U.NAMES.pilot);
    });
    const boPresets = $('#bo-presets');
    if (boPresets) boPresets.addEventListener('click', e => {
      const b = e.target.closest('button[data-g]');
      if (!b) return;
      const env = (D.pattern && D.pattern.seasonal_envelope) || {};
      const v = b.dataset.g === 'p75' ? Math.round(env.p75_mm || 72) : b.dataset.g === 'p90' ? Math.round(env.p90_mm || 118) : Number(b.dataset.g);
      U.set({ P: { gaugeRain: v, gaugeSource: b.dataset.src || 'Local corridor input' } });
      U.toast('Applied ' + v + ' mm/72 h strictly to ' + U.NAMES.pilot + ' corridor');
    });
    const bulBtn = $('#btn-bulletin');
    if (bulBtn) bulBtn.addEventListener('click', showBulletin);

    // What-If controls
    $('#wi-base').addEventListener('change', e => {
      const sid = e.target.value;
      U.set({ P: { mode: 'whatif', scenario: sid } });
      if (sid === 'custom' && state.level !== 'europe') LST.app.goEurope();
    });
    SLIDERS.forEach(o => {
      const el = $('#' + o.id);
      if (!el) return;
      el.addEventListener('input', () => {
        const v = Number(el.value);
        if (o.key.startsWith('storm.')) U.set({ P: { mode: 'whatif', storm: Object.assign({}, state.P.storm, { [o.key.slice(6)]: v }) } });
        else U.set({ P: { mode: 'whatif', [o.key]: v } });
        paintSlider(o);
      });
    });
    $('#clim-seg').addEventListener('click', e => {
      const b = e.target.closest('button[data-c]');
      if (b) U.set({ P: { mode: 'whatif', climate: Number(b.dataset.c) } });
    });
    $('#ground-reset').addEventListener('click', () => U.set({ P: { dryDays: null, ant14: null, terrainOverride: '' } }));
    $('#sim-terrain').addEventListener('change', e => U.set({ P: { mode: 'whatif', terrainOverride: e.target.value } }));
    $('#sim-causes').addEventListener('change', () => {
      const checked = U.$$('#sim-causes input:checked').map(i => i.dataset.cause);
      U.set({ P: { mode: 'whatif', extraCauses: checked } });
    });
    $('#cause-clear').addEventListener('click', () => U.set({ P: { extraCauses: [] } }));
    $('#sim-shared').addEventListener('change', e => U.set({ P: { shared: e.target.checked } }));
    $('#storm-here').addEventListener('click', () => {
      const m = LST.map.get();
      if (!m) return;
      const c = m.getCenter();
      U.set({ P: { mode: 'whatif', storm: Object.assign({}, state.P.storm, { lat: c.lat, lon: c.lng }) } });
    });
    $('#sim-reset').addEventListener('click', () => {
      const d = M.defaults();
      U.set({ P: Object.assign({}, d, { mode: 'whatif', scenario: 'custom' }), showAfter: false, pinMode: false, livePoint: null });
      U.toast('Simulator reset');
    });
  }

  function scenarioGround(field) {
    if (state.P.scenario === 'custom') return field === 'dry' ? 4 : 30;
    const w = D.zoneRain[state.P.scenario];
    return w && w[field] ? w[field][0] : (field === 'dry' ? 4 : 0);
  }

  function paintSlider(o) {
    const el = $('#' + o.id);
    if (!el) return;
    let v = getKey(o.key);
    const isNull = (o.key === 'dryDays' || o.key === 'ant14') && v === null;
    if (isNull) v = scenarioGround(o.key === 'dryDays' ? 'dry' : 'ant14');
    if (document.activeElement !== el) el.value = v;
    const pct = Math.max(0, Math.min(100, (Number(el.value) - o.min) / (o.max - o.min) * 100));
    el.style.setProperty('--fill', pct + '%');
    const out = $('#' + o.id + '-out');
    if (out) out.textContent = isNull ? 'base · ' + o.out(Math.round(v)) : o.out(Number(el.value));
  }

  function syncSim() {
    const P = state.P;
    const mode = P.mode || 'forecast';
    U.$$('#mode-tabs button').forEach(b => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    $('#pane-forecast').hidden = mode !== 'forecast';
    $('#pane-history').hidden = mode !== 'history';
    $('#pane-whatif').hidden = mode !== 'whatif';

    // Forecast pane sync
    U.$$('#fc-scen button').forEach(b => b.classList.toggle('on', b.dataset.s === P.scenario && (P.forecastDay === null || P.forecastDay === undefined)));
    U.$$('#fc-days .fc-day').forEach(b => b.classList.toggle('on', P.forecastDay === Number(b.dataset.day)));
    // Only show corridor mm inside scrubber buttons when on Level 2 (prevents Amazonas vs Oregon mm confusion!)
    U.$$('#fc-days .fc-day-mm').forEach(el => { el.hidden = state.level !== 'pilot'; });
    const dayOut = $('#fc-day-out');
    if (dayOut) {
      const dates = M.forecastDayDates();
      dayOut.textContent = (P.forecastDay !== null && P.forecastDay !== undefined && dates[P.forecastDay])
        ? ('Day ' + (P.forecastDay + 1) + ' · ' + fmt.shortDate(dates[P.forecastDay]))
        : (P.scenario === 'peak_7d' ? '7-day peak' : '72 h window');
    }

    const pinBtn = $('#btn-pin-mode');
    if (pinBtn) {
      pinBtn.classList.toggle('btn-accent', state.pinMode);
      pinBtn.innerHTML = icon('pin') + (state.pinMode
        ? 'Click anywhere on map… (Cancel)'
        : (state.blackout ? 'Inspect any coordinate (Cached)' : 'Inspect any coordinate (Live API)'));
    }

    const boSec = $('#sim-blackout');
    if (boSec) boSec.hidden = !state.blackout;
    const boStatus = $('#bo-status');
    if (boStatus) {
      boStatus.innerHTML = 'Scoped to <b>' + esc(U.NAMES.pilot) + '</b> (<code>' + esc(D.region.pilot_cell) + '</code>) · confidence −10 %.';
    }
    const gEl = $('#s-gauge'), gOut = $('#s-gauge-out'), gClr = $('#gauge-clear');
    const hasG = M.hasCorridorGauge(P);
    if (gEl) {
      const gv = hasG ? P.gaugeRain : 0;
      if (document.activeElement !== gEl) gEl.value = gv;
      gEl.style.setProperty('--fill', Math.max(0, Math.min(100, gv / 280 * 100)) + '%');
    }
    if (gOut) gOut.textContent = hasG ? (Math.round(P.gaugeRain) + ' mm/72 h') : 'cached';
    if (gClr) gClr.hidden = !hasG;

    // History pane sync
    U.$$('#hi-scen .opt').forEach(b => b.classList.toggle('on', b.dataset.s === P.scenario));

    // What-If pane sync
    const wiBase = $('#wi-base');
    if (wiBase) wiBase.value = P.scenario;
    $('#sim-custom').hidden = P.scenario !== 'custom';
    $('#sim-scale').hidden = P.scenario === 'custom';
    SLIDERS.forEach(paintSlider);
    U.$$('#clim-seg button').forEach(b => b.classList.toggle('on', Number(b.dataset.c) === P.climate));
    $('#clim-out').textContent = P.climate ? '+' + Math.round(M.CLIMATE_PER_DEGREE * P.climate * 100) + ' % rain' : 'today';
    $('#ground-reset').hidden = P.dryDays === null && P.ant14 === null && !P.terrainOverride;
    $('#sim-terrain').value = P.terrainOverride || '';
    const ec = P.extraCauses || [];
    U.$$('#sim-causes input[data-cause]').forEach(cb => { cb.checked = ec.indexOf(cb.dataset.cause) >= 0; });
    $('#cause-clear').hidden = !ec.length;
    $('#sim-shared').checked = P.shared;
    $('#sim-share').hidden = U.isCitizen() || !D.inspections.length;
  }

  // ---- map tools, level, crumbs -------------------------------------------
  function buildTools() {
    $('#map-tools').innerHTML =
      '<div class="seg" id="basemap-seg" role="radiogroup" aria-label="Base map">' +
      [['light', 'map', 'Map'], ['terrain', 'terrain', 'Terrain'], ['satellite', 'satellite', 'Satellite']]
        .map(b => '<button type="button" role="radio" data-b="' + b[0] + '" title="' + b[2] + '">' + icon(b[1]) + '<span>' + b[2] + '</span></button>').join('') + '</div>' +
      '<span class="offline-map-pill" id="offline-map-pill" hidden>' + icon('wifiOff') + 'Offline map</span>' +
      '<button class="tool-btn" type="button" id="btn-3d" title="Tilt in 3D">' + icon('cube') + '3D</button>' +
      '<button class="tool-btn tool-ins" type="button" id="btn-ins">' + icon('alert') + 'Results</button>';
    $('#basemap-seg').addEventListener('click', e => {
      const b = e.target.closest('button[data-b]');
      if (b) U.set({ basemap: b.dataset.b }, { recompute: false });
    });
    $('#btn-3d').addEventListener('click', () => {
      if (state.level !== 'pilot') { LST.app.goPilot(); setTimeout(() => LST.map.set3d(true), 2100); return; }
      LST.map.set3d(!state.is3d);
      syncTools();
    });
    $('#btn-ins').addEventListener('click', () => document.body.classList.toggle('ins-open'));
    $('#level-seg').addEventListener('click', e => {
      const b = e.target.closest('button[data-level]');
      if (!b) return;
      if (b.dataset.level === 'pilot') LST.app.goPilot(); else LST.app.goEurope();
    });
    U.$$('#mobile-tabs button').forEach(b => b.addEventListener('click', () => mobileTab(b.dataset.tab)));
    mobileTab('insights');
  }
  function mobileTab(t) {
    U.$$('#mobile-tabs button').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
    $('#sim').classList.toggle('mob-on', t === 'sim');
    $('#insights').classList.toggle('mob-on', t === 'insights');
  }
  function syncTools() {
    const bmSeg = $('#basemap-seg'), offPill = $('#offline-map-pill');
    if (bmSeg) bmSeg.hidden = !!state.blackout;
    if (offPill) offPill.hidden = !state.blackout;
    U.$$('#basemap-seg button').forEach(b => { const on = b.dataset.b === state.basemap; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    const b3 = $('#btn-3d');
    b3.classList.toggle('on', state.is3d && state.level === 'pilot');
    b3.hidden = !!state.blackout;
    U.$$('#level-seg button').forEach(b => { const on = b.dataset.level === state.level; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const C = D.cells;
    const cr = $('#crumbs');
    // Hide redundant breadcrumb on Level 1 when no cell is selected!
    if (state.level === 'europe' && state.selCell === null) {
      cr.hidden = true;
      return;
    }
    cr.hidden = false;
    let html = '';
    if (state.level === 'europe') {
      html = '<button type="button" data-go="clear">' + esc(U.NAMES.region) + '</button>' + icon('chevron') + '<span>' + esc(C.near[state.selCell]) + '</span>';
    } else {
      html = '<button type="button" data-go="europe">' + esc(U.NAMES.region) + '</button>' + icon('chevron') + '<button type="button" data-go="cell">' + D.region.pilot_cell + '</button>' + icon('chevron') + '<span>' + esc(U.NAMES.pilot) + '</span>';
    }
    cr.innerHTML = html;
    cr.onclick = e => {
      const g = e.target.closest('button[data-go]');
      if (!g) return;
      if (g.dataset.go === 'clear') U.set({ selCell: null }, { recompute: false });
      else if (g.dataset.go === 'europe') LST.app.goEurope();
      else { LST.app.goEurope(); U.set({ selCell: M.PILOT_INDEX }, { recompute: false }); }
    };
  }

  // ---- legend -------------------------------------------------------------
  function ramp(key, ticks, marks) {
    const stops = LST.map.STOPS[key], cols = LST.map.RAMP[key];
    const lo = stops[0], hi = stops[stops.length - 1];
    const pos = v => ((v - lo) / (hi - lo) * 100);
    const grad = 'linear-gradient(to right,' + cols.map((c, i) => c + ' ' + pos(stops[i]).toFixed(1) + '%').join(',') + ')';
    return '<div class="lg-ramp" style="background:' + grad + '">' +
      (marks || []).map(m => '<span class="lg-mark" style="left:calc(' + Math.min(100, Math.max(0, pos(m[0]))).toFixed(1) + '% - 1px)" title="' + esc(m[1]) + '"></span>').join('') + '</div>' +
      '<div class="lg-ticks">' + ticks.map(t => '<span style="left:' + pos(t[0]).toFixed(1) + '%">' + t[1] + '</span>').join('') + '</div>';
  }
  function legendHead(id, modes, cur, label) {
    return '<div class="lg-head"><div class="seg" id="' + id + '" role="radiogroup" aria-label="' + label + '">' +
      modes.map(m => '<button type="button" role="radio" aria-checked="' + (cur === m[0]) + '" data-m="' + m[0] + '"' + (cur === m[0] ? ' class="on"' : '') + '>' + m[1] + '</button>').join('') + '</div>' +
      '<button class="icon-btn lg-toggle" type="button" aria-label="Show or hide the legend">' + icon('chevronDown') + '</button></div>';
  }
  function classGrid(n, unit) {
    return '<div class="lg-cls">' + ['RED', 'AMBER', 'GREEN'].map(c => '<div>' + U.badge(c, { small: true }) + '<span>' + fmt.int(n[c]) + (unit ? ' ' + unit : '') + '</span></div>').join('') + '</div>';
  }
  const HOT_DOTS = '<div class="lg-sym"><span><span class="sym-dot" style="background:' + U.CLS.RED.color + '"></span>Act now</span><span><span class="sym-dot" style="background:' + U.CLS.AMBER.color + '"></span>Inspect</span></div>';

  function renderLegend() {
    const P = state.P;
    let h = '';
    if (state.level === 'europe') {
      const e = R.europe;
      h += legendHead('lg-mode', [['class', 'Level'], ['hazard', 'Hazard'], ['rain', 'Rain'], ['ground', 'Ground'], ['people', 'People']], state.colorBy, 'Colour cells by') + '<div class="lg-body">';
      if (state.colorBy === 'class') {
        h += classGrid({ RED: e.red, AMBER: e.amber, GREEN: M.NC - e.red - e.amber }, 'cells');
      } else if (state.colorBy === 'hazard') {
        h += ramp('hazard', [[0, '0'], [0.25, '0.25'], [0.5, '0.5'], [0.75, '0.75'], [1, '1']], [[P.amberHazard, 'Inspect'], [P.redHazard, 'Act now']]) + HOT_DOTS;
      } else if (state.colorBy === 'rain') {
        h += ramp('rain', [[0, '0'], [60, '60'], [120, '120'], [220, '220'], [300, '300 mm']], [[P.rainThreshold, 'Full trigger']]) + HOT_DOTS;
      } else if (state.colorBy === 'ground') {
        h += ramp('ground', [[1, '1'], [3, '3'], [5, '5 prone']]) + HOT_DOTS;
      } else {
        h += ramp('people', [[3, '1k'], [4, '10k'], [5, '100k'], [6, '1M'], [7, '10M']]) + HOT_DOTS;
      }
      h += '</div>';
    } else {
      const t = R.triage, cnt = c => t.filter(r => U.shownClass(r.id) === c).length;
      const hasMove = (D.compartments || []).length > 0;
      const modes = [['hazard', 'Hazard'], ['rain', 'Rain'], ['ground', 'Ground']].concat(hasMove ? [['move', 'Movement']] : []);
      h += legendHead('lg-zmode', modes, state.zoneColorBy, 'Colour slope zones by') + '<div class="lg-body">';
      if (state.zoneColorBy === 'hazard' || state.zoneColorBy === 'move') h += ramp('hazard', [[0, '0'], [0.5, '0.5'], [1, '1']], [[P.amberHazard, 'Inspect'], [P.redHazard, 'Act now']]);
      else if (state.zoneColorBy === 'rain') h += ramp('rain', [[0, '0'], [120, '120'], [300, '300 mm']], [[P.rainThreshold, 'Full trigger']]);
      else h += ramp('ground', [[1, '1'], [3, '3'], [5, '5 prone']]);
      h += '<div style="margin-top:8px">' + classGrid({ RED: cnt('RED'), AMBER: cnt('AMBER'), GREEN: cnt('GREEN') }) + '</div>';
      h += '<div class="lg-sym"><span><span class="sym-line"></span>road</span>' + (D.assets.some(a => a.type === 'railway_segment') ? '<span><span class="sym-line sym-rail"></span>rail</span>' : '') +
        '<span><span class="sym-dot"></span>place</span>' + (D.landslides.length ? '<span><span class="sym-tri"></span>past slide</span>' : '') +
        (D.boreholes.length ? '<span><span class="sym-sq"></span>borehole</span>' : '') + (hasMove ? '<span><span class="sym-comp"></span>moving</span>' : '') + '</div></div>';
    }
    const lg = $('#legend');
    if (!lg.dataset.ready) {
      lg.dataset.ready = '1';
      if (window.matchMedia('(max-width: 860px)').matches) lg.classList.add('collapsed');
    }
    const collapsed = lg.classList.contains('collapsed');
    lg.innerHTML = h;
    lg.classList.toggle('collapsed', collapsed);
    const tg = lg.querySelector('.lg-toggle');
    tg.setAttribute('aria-expanded', String(!collapsed));
    tg.onclick = () => { const c = lg.classList.toggle('collapsed'); tg.setAttribute('aria-expanded', String(!c)); };
    ($('#lg-mode') || $('#lg-zmode')).onclick = e => {
      const b = e.target.closest('button[data-m]');
      if (!b) return;
      if (state.level === 'europe') U.set({ colorBy: b.dataset.m }, { recompute: false });
      else U.set({ zoneColorBy: b.dataset.m }, { recompute: false });
    };
  }

  // ---- dynamic colour-filling horizontal gauge helpers --------------------
  function severityColor(ratio) {
    if (ratio >= 0.78) return '#dc3c3d';
    if (ratio >= 0.50) return '#f59e0b';
    if (ratio >= 0.25) return '#2563eb';
    return '#0aac23';
  }
  function gaugeRow(label, valueText, pct, color, ticks) {
    const w = Math.max(3, Math.min(100, Math.round(pct)));
    const tickHtml = (ticks || []).map(t => '<span class="gbar-tick" style="left:' + Math.min(99, Math.max(1, t)).toFixed(0) + '%"></span>').join('');
    return '<div class="gbar"><div class="gbar-top"><span>' + esc(label) + '</span><b style="color:' + color + '">' + esc(valueText) + '</b></div>' +
      '<div class="gbar-track"><i style="width:' + w + '%;background:' + color + '"></i>' + tickHtml + '</div></div>';
  }

  // ---- streamlined visual prediction panel (NO long prose; hero chart + dynamic colour gauges) ----
  const SPLIT_COLS = ['#12355b', '#2563eb', '#0d9488', '#94a3b8'];
  function predictionBlock(pred, dailyPreds, ctx) {
    if (!pred) return '';
    ctx = ctx || {};
    const P = state.P;
    const rain72 = ctx.rain !== undefined ? ctx.rain : 0;
    const ant14 = ctx.ant14 !== undefined ? ctx.ant14 : 0;
    const hz = ctx.hazard !== undefined ? ctx.hazard : pred.trigger;
    const peakH = ctx.peak_mm_h || 0;
    const thr = P.rainThreshold || 118;
    const medThr = (D.pattern && D.pattern.terrains && D.pattern.terrains[pred.terrain] && D.pattern.terrains[pred.terrain].rain72_median) || 44;

    let h = '<div class="pred-box">';

    // 1. HERO: Large, clear 7-day forecast graph right at the top!
    if (dailyPreds && dailyPreds.length) {
      const peak = dailyPreds.reduce((m, d) => (d.hazard > m.hazard || (d.hazard === m.hazard && d.rain_72h_mm > m.rain_72h_mm) ? d : m), dailyPreds[0]);
      const peakH7 = Math.max(0, ...dailyPreds.map(d => d.peak_mm_h || 0));
      const peakStr = peakH7 > 0
        ? ('Peak ' + fmt.shortDate(peak.date) + ' · ' + peakH7.toFixed(1) + ' mm/h · ' + Math.round(peak.rain_72h_mm) + ' mm/72 h')
        : ('Peak ' + fmt.shortDate(peak.date) + ' · ' + Math.round(peak.rain_72h_mm) + ' mm/72 h');
      h += '<div class="fc-hero"><div class="fc-head"><span>7-day forecast trajectory</span><b>' + esc(peakStr) + '</b></div>' +
        LST.charts.forecastSparkline(dailyPreds, { P }) + '</div>';
    }

    // 2. Dynamic colour-filling horizontal gauge bars (rain rate, soil wetness, hazard, relative risk)
    const rainRatio = peakH > 0 ? Math.max(peakH / 16, rain72 / thr) : (rain72 / thr);
    const rainLabel = peakH > 0 ? 'Peak rainfall intensity' : 'Rainfall intensity (72 h)';
    const avgRate = rain72 / 72;
    const rainVal = peakH > 0
      ? (peakH.toFixed(1) + ' mm/h · ' + Math.round(rain72) + ' mm/72 h')
      : (Math.round(rain72) + ' mm · ' + avgRate.toFixed(1) + ' mm/h avg');
    const antRatio = ant14 / 200;
    const rrRatio = Math.max(0, Math.min(1, Math.log10(Math.max(1, pred.relative_risk)) / Math.log10(40)));
    const hzCol = hz >= P.redHazard ? '#dc3c3d' : hz >= P.amberHazard ? '#f59e0b' : '#0aac23';

    h += '<div class="g-bars">';
    h += gaugeRow(rainLabel, rainVal, rainRatio * 100, severityColor(rainRatio), [Math.min(95, (medThr / thr) * 100)]);
    h += gaugeRow('14-day soil saturation', Math.round(ant14) + ' mm', antRatio * 100, severityColor(antRatio), [66]);
    h += gaugeRow('Predicted slope hazard', hz.toFixed(2) + ' / 1.00', hz * 100, hzCol, [P.amberHazard * 100, P.redHazard * 100]);
    h += gaugeRow('Rate vs baseline day', pred.relative_risk.toFixed(1) + '× baseline', rrRatio * 100, severityColor(rrRatio));
    h += '</div>';

    // 3. Compact stacked mechanism split bar + 1-line metadata strip (ZERO prose!)
    const labels = (D.pattern && D.pattern.labels && D.pattern.labels.categories) || {};
    const top3 = Object.entries(pred.category_probs).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const restP = Math.max(0, 1 - top3.reduce((s, x) => s + x[1], 0));
    h += '<div class="split-wrap"><div class="split-bar">' +
      top3.map((x, idx) => '<i style="width:' + Math.max(2, x[1] * 100).toFixed(1) + '%;background:' + SPLIT_COLS[idx] + '" title="' + esc((labels[x[0]] || x[0]) + ': ' + Math.round(x[1] * 100) + '%') + '"></i>').join('') +
      (restP > 0.02 ? '<i style="width:' + (restP * 100).toFixed(1) + '%;background:' + SPLIT_COLS[3] + '"></i>' : '') +
      '</div><div class="split-leg">' +
      top3.map((x, idx) => '<span><em style="background:' + SPLIT_COLS[idx] + '"></em>' + esc(labels[x[0]] || x[0]) + ' <b>' + Math.round(x[1] * 100) + '%</b></span>').join('') +
      '</div></div>';

    h += '<div class="pred-meta">' + esc(pred.terrain_label) + ' · ' + esc(pred.active_cause_label) + ' · ' + esc(pred.top_size_label) + ' · <b>' + Math.round(pred.fatal_risk * 100) + '% fatal</b></div>';
    h += '</div>';
    return h;
  }

  // ---- live / offline coordinate forecast inspector -----------------------
  function inspectPoint(lat, lon) {
    const C = D.cells;
    let bestI = 0, bestD = Infinity;
    for (let i = 0; i < M.NC; i++) {
      const d = M.km(lat, lon, C.lat[i] + M.STEP / 2, C.lon[i] + M.STEP / 2);
      if (d < bestD) { bestD = d; bestI = i; }
    }
    const nearTerrain = bestD <= 150 && C.terrain ? C.terrain[bestI] : 'natural_slope';
    const nearSusc = bestD <= 150 ? C.susc[bestI] : 3.2;
    const nearPlace = bestD <= 150 ? C.near[bestI] : (lat.toFixed(2) + '°, ' + lon.toFixed(2) + '°');
    const isOffline = state.blackout || (typeof navigator !== 'undefined' && navigator.onLine === false);
    if (isOffline) {
      const res = M.offlinePointFallback(lat, lon);
      U.set({
        pinMode: false, selCell: null, selAsset: null,
        livePoint: Object.assign({ lat, lon, terrain: nearTerrain, susc: nearSusc, nearPlace, nearDistKm: Math.round(bestD), loading: false, error: '' }, res),
      }, { recompute: false });
      return;
    }
    U.set({
      pinMode: false, selCell: null, selAsset: null,
      livePoint: { lat, lon, terrain: nearTerrain, susc: nearSusc, nearPlace, nearDistKm: Math.round(bestD), loading: true, error: '' },
    }, { recompute: false });

    M.fetchLivePointForecast(lat, lon).then(res => {
      U.set({
        livePoint: Object.assign({}, state.livePoint, {
          elevation_m: res.elevation_m, daily: res.daily, fetched_at: res.fetched_at, offline: false, loading: false, error: '',
        }),
      }, { recompute: false });
    }).catch(() => {
      const res = M.offlinePointFallback(lat, lon);
      U.set({
        livePoint: Object.assign({}, state.livePoint, res, { loading: false, error: '' }),
      }, { recompute: false });
      U.toast('No network — fell back to cached local 7-day forecast (' + res.cachedPlace + ')');
    });
  }

  function livePointCard() {
    const lp = state.livePoint;
    if (!lp) return '';
    let h = '<div class="p-sec"><div class="detail"><button class="icon-btn detail-close" type="button" data-close="live" aria-label="Close">' + icon('close') + '</button>' +
      '<h3 class="dt">' + icon(lp.offline ? 'wifiOff' : 'pin') + (lp.offline ? ' Cached Forecast' : ' Live Point Forecast') + '</h3>' +
      '<div class="dt-sub"><code>' + lp.lat.toFixed(2) + '°, ' + lp.lon.toFixed(2) + '°</code>' +
      (lp.elevation_m !== undefined ? '<span class="tag">' + lp.elevation_m + ' m</span>' : '') +
      (lp.offline ? '<span class="tag tag-example">Offline · ' + esc(lp.cachedPlace) + '</span>' : '<span class="tag tag-real">Live API · ' + esc(String(lp.fetched_at || '').slice(11, 16)) + ' UTC</span>') + '</div>';
    if (lp.loading) {
      h += '<p class="muted" style="margin:8px 0 0">Fetching live hourly &amp; 7-day Open-Meteo data…</p></div></div>';
      return h;
    }
    if (lp.error || !lp.daily || !lp.daily.length) {
      h += '<p class="warn">' + icon('alert') + '<span>No forecast available: ' + esc(lp.error || 'empty cache') + '</span></p></div></div>';
      return h;
    }
    const dailyPreds = M.predictDailyForecast(lp.terrain, lp.daily, lp.susc, 0.72, state.P, lp.lat);
    const peak = dailyPreds.reduce((m, d) => (d.hazard > m.hazard || (d.hazard === m.hazard && d.rain_72h_mm > m.rain_72h_mm) ? d : m), dailyPreds[0]);
    const peakH = Math.max(0, ...dailyPreds.map(d => d.peak_mm_h || 0));
    h += '<div class="dt-sub" style="margin:0 0 8px">' + U.badge(peak.cls) + '<span class="muted">Peak ' + fmt.shortDate(peak.date) + ' · susc ' + lp.susc.toFixed(1) + '/5</span></div>';
    h += predictionBlock(peak.pred, dailyPreds, { rain: peak.rain_72h_mm, ant14: peak.ant_14d_mm, hazard: peak.hazard, peak_mm_h: peakH });
    h += '</div></div>';
    return h;
  }

  function showBulletin() {
    const existing = document.getElementById('bulletin-modal');
    if (existing) existing.remove();
    const text = M.buildOfflineBulletin(R.triage, state.P, U.NAMES.pilot, state.blackout);
    const wrap = document.createElement('div');
    wrap.id = 'bulletin-modal';
    wrap.className = 'bulletin-modal';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Offline Radio and SMS Civil-Protection Bulletin');
    wrap.innerHTML =
      '<div class="bulletin-card">' +
      '<div class="bulletin-head"><div><h3>' + icon('radio') + ' Offline Civil-Protection Bulletin</h3><p>Plain-text readout for VHF/FM radio, SMS gateway, or printed municipal noticeboard — generated 100% locally.</p></div>' +
      '<button type="button" class="icon-btn" id="bul-close" aria-label="Close">' + icon('close') + '</button></div>' +
      '<pre class="bulletin-pre" id="bul-pre">' + esc(text) + '</pre>' +
      '<div class="bulletin-acts">' +
      '<button type="button" class="btn btn-primary btn-sm" id="bul-copy">' + icon('fileText') + 'Copy bulletin text</button>' +
      '<button type="button" class="btn btn-sm" id="bul-dl">' + icon('download') + 'Download .txt</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="bul-done" style="margin-left:auto">Close</button></div></div>';
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    wrap.querySelector('#bul-close').addEventListener('click', close);
    wrap.querySelector('#bul-done').addEventListener('click', close);
    wrap.querySelector('#bul-copy').addEventListener('click', () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => U.toast('Bulletin copied to clipboard')).catch(() => U.toast('Select text above to copy'));
      } else {
        U.toast('Select text above to copy');
      }
    });
    wrap.querySelector('#bul-dl').addEventListener('click', () => {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'landslide-triage-bulletin-' + ((D.case && D.case.id) || 'global') + '.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      U.toast('Downloaded offline bulletin .txt');
    });
  }

  // ---- History Mode: Observed vs Predicted Quantitative Evaluation Card ---
  function evaluationBox() {
    if (state.P.mode !== 'history' || U.isCitizen()) return '';
    const sc = U.SCEN[state.P.scenario];
    if (!sc) return '';
    const ev = sc.eval;
    if (!ev) {
      if (!sc.declared) return '';
      return '<div class="p-sec"><div class="happened">' + icon('flag') + '<div><b>What happened' + (sc.date ? ', ' + fmt.date(sc.date) : '') + '</b><p>' + esc(sc.declared) + '</p></div></div></div>';
    }
    const score = ev.score !== null && ev.score !== undefined ? ev.score : 100;
    const scoreCol = score >= 90 ? '#0b6a1c' : score >= 75 ? '#7a4d00' : '#a3191b';
    let h = '<div class="p-sec"><div class="eval-card">' +
      '<div class="eval-head"><span>' + icon('check') + 'Observed vs. Model Evaluation</span><b class="eval-score" style="color:' + scoreCol + '">' + score + '% match</b></div>' +
      '<div class="eval-cols">' +
      '<div class="eval-col"><span>Actual event' + (sc.date ? ' · ' + fmt.shortDate(sc.date) : '') + '</span><p>' + esc(ev.observed) + '</p></div>' +
      '<div class="eval-col eval-pred"><span>Our model predicted</span><p>' + esc(ev.predicted) + '</p></div>' +
      '</div>';
    if (ev.bars && ev.bars.length) {
      h += '<div class="eval-bars">' + ev.bars.map(([lbl, pct, valTxt]) => {
        const isLowerBetter = /false/i.test(lbl);
        const col = isLowerBetter ? (pct <= 10 ? '#0aac23' : '#dc3c3d') : (pct >= 90 ? '#0aac23' : pct >= 70 ? '#f59e0b' : '#dc3c3d');
        const fillW = isLowerBetter ? Math.max(4, pct) : Math.max(4, pct);
        return gaugeRow(lbl, valTxt, fillW, col);
      }).join('') + '</div>';
    }
    h += '</div></div>';
    return h;
  }

  // ---- insights: Level 1 (Global / Regional) ------------------------------
  function kpi(cls, label, value, sub) {
    const dot = cls === 'red' ? '<span class="chipdot">3</span>' : cls === 'amber' ? '<span class="chipdot">2</span>' : cls === 'green' ? '<span class="chipdot">1</span>' : '<span class="chipdot">' + icon('users') + '</span>';
    return '<div class="kpi kpi-' + cls + '"><div class="kpi-label">' + dot + label + '</div><div class="kpi-value">' + value + '</div>' + (sub ? '<div class="kpi-sub">' + sub + '</div>' : '') + '</div>';
  }

  function cellDetail(i) {
    const C = D.cells, sc = R.screen, c = U.CLS_BY_CODE[sc.cls[i]], P = state.P;
    const pilot = i === M.PILOT_INDEX;
    const terrain = (C.terrain && C.terrain[i]) || 'natural_slope';
    const pred = M.predictOutcome(terrain, sc.rain[i], sc.ant14[i], sc.dry[i], sc.ft[i], sc.melt[i], M.effExtras(P), P, C.lat[i]);
    const fcDaily = P.mode === 'forecast' && D.forecastDaily && D.forecastDaily.cells ? D.forecastDaily.cells[C.id[i]] : null;
    const dailyPreds = fcDaily ? M.predictDailyForecast(terrain, fcDaily, C.susc[i], sc.exposure[i], P, C.lat[i]) : null;

    let h = '<div class="detail"><button class="icon-btn detail-close" type="button" data-close="cell" aria-label="Close">' + icon('close') + '</button>' +
      '<h3 class="dt">' + esc(C.near[i]) + '</h3><div class="dt-sub">' + U.badge(c) + '<code>' + C.id[i] + '</code>' +
      (C.elev && C.elev[i] ? '<span class="tag">' + Math.round(C.elev[i]) + ' m</span>' : '') +
      '<span class="tag">Risk ' + sc.risk[i].toFixed(2) + '</span>' +
      (pilot ? '<span class="tag">' + icon('mountain') + esc(U.NAMES.pilot) + '</span>' : '') + '</div>';
    if (U.isCitizen()) {
      h += '<div class="citizen-msg c-' + c.toLowerCase() + '">' + CELL_SAY[c] + '</div>';
    } else {
      h += predictionBlock(pred, dailyPreds, { rain: sc.rain[i], ant14: sc.ant14[i], hazard: sc.hazard[i] });
      const evN = (C.events && C.events[i]) || 0, fatN = (C.fatalities && C.fatalities[i]) || 0;
      h += '<div class="cell-facts">' + fmt.int(evN) + ' past slide' + (evN === 1 ? '' : 's') + (fatN ? ' (' + fmt.int(fatN) + ' deaths)' : '') +
        ' · ground ' + C.susc[i].toFixed(1) + '/5 · ' + fmt.people(C.pop[i]) + ' people' +
        (sc.ft[i] ? ' · freeze-thaw' : '') + (sc.melt[i] ? ' · snowmelt' : '') + '</div>';
      const liveBtn = P.mode === 'forecast'
        ? '<button class="btn btn-sm" type="button" data-live-cell="' + i + '">' + icon(state.blackout ? 'wifiOff' : 'pin') + (state.blackout ? 'Cached 7-day forecast' : 'Live hourly API') + '</button>'
        : '';
      const pilotBtn = pilot ? '<button class="btn btn-sm btn-primary" type="button" data-go-pilot>' + icon('mountain') + 'Open corridor' + icon('chevron') + '</button>' : '';
      if (liveBtn || pilotBtn) h += '<div style="margin-top:9px;display:flex;gap:8px;flex-wrap:wrap">' + liveBtn + pilotBtn + '</div>';
    }
    return h + '</div>';
  }

  function renderEurope(box) {
    const e = R.europe, sc = R.screen, C = D.cells, mb = U.modeBadge(state.P);
    let h = '<div class="p-head"><div><h2>' + icon('globe') + esc(U.NAMES.regionLevel) + '</h2><p><span class="mode-tag ' + mb.cls + '">' + mb.tag + '</span> ' + esc(U.scenarioLine(state.P)) + '</p></div><button class="icon-btn ins-close" type="button" data-close-ins aria-label="Close">' + icon('close') + '</button></div>';
    h += '<div class="p-sec"><div class="ins-kpis">' + kpi('red', 'Act now', e.red, 'cells') + kpi('amber', 'Inspect', e.amber, 'cells') +
      kpi('plain', 'People', fmt.people(e.pRed), 'in act-now') + '</div></div>';
    h += evaluationBox();
    if (state.blackout && M.hasCorridorGauge(state.P)) {
      h += '<div class="p-sec"><div class="corridor-note">' + icon('radio') + '<div><b>Local gauge on ' + esc(U.NAMES.pilot) + '</b> (' + Math.round(state.P.gaugeRain) + ' mm/72 h on <code>' + esc(D.region.pilot_cell) + '</code>). Other regions stay on cached forecast. <button type="button" class="reset-link" data-go-pilot>Open corridor →</button></div></div></div>';
    }
    if (state.livePoint) h += livePointCard();
    if (state.selCell !== null) h += '<div class="p-sec">' + cellDetail(state.selCell) + '</div>';
    const hot = R.hot.slice(0, 30);
    h += '<div class="p-sec"><h3>Hotspots <span style="text-transform:none;letter-spacing:0;font-weight:600">' + R.hot.length + ' cells</span></h3>';
    if (!hot.length) {
      h += '<div class="empty">' + icon('check') + 'No hotspots under these conditions.</div>';
    } else {
      h += '<ul class="list">' + hot.map((i, k) => {
        const c = U.CLS_BY_CODE[sc.cls[i]];
        const t = (C.terrain && C.terrain[i]) || 'natural_slope';
        const pred = M.predictOutcome(t, sc.rain[i], sc.ant14[i], sc.dry[i], sc.ft[i], sc.melt[i], M.effExtras(state.P), state.P, C.lat[i]);
        return '<li><button class="li' + (state.selCell === i ? ' on' : '') + '" type="button" data-cell="' + i + '">' +
          '<span class="li-rank">' + (k + 1) + '</span><span class="li-main"><span class="li-t">' + esc(C.near[i]) + (i === M.PILOT_INDEX ? ' · corridor' : '') + '</span>' +
          '<span class="li-s">' + (U.isCitizen() ? C.id[i] : fmt.mm(sc.rain[i]) + ' · ' + esc(pred ? pred.top_category_label : '') + ' · ' + fmt.people(C.pop[i])) + '</span></span>' +
          '<span class="li-r">' + U.badge(c, { small: true }) + (U.isCitizen() ? '' : '<span>risk ' + sc.risk[i].toFixed(2) + '</span>') + '</span></button></li>';
      }).join('') + '</ul>';
      if (R.hot.length > hot.length) h += '<p class="ins-sub">Showing top ' + hot.length + ' of ' + R.hot.length + '.</p>';
    }
    h += '</div>';
    box.innerHTML = h;
    LST.charts.bindForecastCharts(box);
  }

  // ---- insights: Level 2 (Pilot Corridor / Valley) ------------------------
  const EV_ICON = { zone: 'layers', rainfall: 'rain', pattern: 'activity', movement: 'move', borehole: 'drill', landslide: 'slide', inspection: 'clipboard' };
  function evidenceList(r) {
    return '<ul class="ev">' + r.evidence.filter(ev => ev.kind !== 'inspection' || U.canSeeInspections()).map(ev => {
      const src = D.sources[ev.layer];
      return '<li><span class="ev-ic">' + icon(EV_ICON[ev.kind] || 'link') + '</span><div><b>' + esc(ev.label) + '</b> · ' + esc(ev.value) +
        '<div class="ev-src">' + esc(src ? src.dataset : ev.layer) +
        (ev.shared_under ? '<span class="tag tag-lock">' + icon('lock') + 'policy</span>' : '') +
        (ev.url ? '<a href="' + esc(ev.url) + '" target="_blank" rel="noopener">source ' + icon('external') + '</a>' : '') + '</div></div></li>';
    }).join('') + '</ul>';
  }
  function confBar(c) {
    const n = Math.round(c * 10);
    let s = '<span class="conf" aria-label="confidence ' + Math.round(c * 100) + ' %">';
    for (let k = 0; k < 10; k++) s += '<i class="' + (k < n ? 'on' : '') + '"></i>';
    return s + '</span>';
  }
  function actionsHtml(r) {
    const acts = M.immediateActions(r.asset, { cls: U.shownClass(r.id) }, R.stormRain);
    const ok = acts.filter(a => a.allowed), no = acts.filter(a => !a.allowed);
    let h = '<h4>' + icon('check') + 'Do now</h4><ul class="acts">' + ok.map(a => '<li class="ok">' + icon('check') + '<span>' + esc(a.name) + '</span></li>').join('') + '</ul>';
    if (no.length) h += '<h4>' + icon('shield') + 'Blocked by guardrails</h4><ul class="acts">' + no.map(a => '<li class="no">' + icon('close') + '<span><s>' + esc(a.name) + '</s> <span class="tag tag-rule" title="' + esc(D.rules[a.rule]) + '">' + a.rule + '</span></span></li>').join('') + '</ul>';
    return h;
  }
  function assetDetail(id, compact) {
    const r = R.byId[id], a = r.asset, c = U.shownClass(id);
    const pilotDaily = state.P.mode === 'forecast' && D.forecastDaily
      ? (D.forecastDaily.pilot || (D.forecastDaily.cells && D.forecastDaily.cells[D.region.pilot_cell]))
      : null;
    const [lat] = M.midpoint(a);
    const z = D.zones.find(x => x.zone_id === r.zone);
    const dailyPreds = pilotDaily && z ? M.predictDailyForecast(a.terrain || z.terrain || 'natural_slope', pilotDaily, z.susceptibility, r.exposure, state.P, lat) : null;

    let h = '<div class="detail"><button class="icon-btn detail-close" type="button" data-close="asset" aria-label="Close">' + icon('close') + '</button>' +
      '<h3 class="dt">' + esc(a.name) + '</h3><div class="dt-sub">' + U.badge(c) + '<span class="tag">' + icon(U.assetIcon(a)) + U.TYPE[a.type].label + '</span>' +
      '<span class="tag">Risk ' + r.risk.toFixed(2) + '</span><span class="tag">Conf ' + fmt.pct(r.confidence) + '</span>' +
      (a.population ? '<span class="tag">' + icon('users') + fmt.int(a.population) + '</span>' : '') + '</div>';
    if (state.showAfter && c !== r.cls) h += '<p class="p-note">' + icon('euro') + ' Level ' + U.CLS[r.cls].n + ' → ' + U.CLS[c].n + ' after plan.</p>';
    if (!fullAccess(a)) {
      h += '<div class="citizen-msg c-' + c.toLowerCase() + '">' + esc(M.citizenMessage(a.type, c)) + '</div>';
      return h + '</div>';
    }
    if (r.prediction) h += predictionBlock(r.prediction, dailyPreds, { rain: r.rain, ant14: r.ant14, hazard: r.hazard });
    h += '<h4>Why</h4><ul class="reasons">' + r.reasons.filter(x => U.canSeeInspections() || !/^Operator inspection/.test(x)).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    h += actionsHtml(r);
    if (!compact) h += '<h4>' + icon('link') + 'Evidence</h4>' + evidenceList(r);
    return h + '</div>';
  }

  function renderPilot(box) {
    const p = R.pilot, t = R.triage, mb = U.modeBadge(state.P);
    const shown = c => t.filter(r => U.shownClass(r.id) === c && U.visibleAsset(r.asset));
    let h = '<div class="p-head"><div><h2>' + icon('mountain') + esc(U.NAMES.pilot) + '</h2><p><span class="mode-tag ' + mb.cls + '">' + mb.tag + '</span> ' + esc(U.scenarioLine(state.P)) + (state.showAfter ? ' · after plan' : '') + '</p></div><button class="icon-btn ins-close" type="button" data-close-ins aria-label="Close">' + icon('close') + '</button></div>';
    const red = shown('RED').length, amber = shown('AMBER').length;
    h += '<div class="p-sec"><div class="ins-kpis">' + kpi('red', 'Act now', red, 'assets') + kpi('amber', 'Inspect', amber, 'assets') +
      kpi('plain', 'People', fmt.int(p.people), 'at level 2–3') + '</div></div>';
    h += evaluationBox() + movementBox();
    if (state.livePoint) h += livePointCard();
    if (state.selAsset && R.byId[state.selAsset]) h += '<div class="p-sec">' + assetDetail(state.selAsset) + '</div>';
    h += '<div class="p-sec"><h3>Alerts</h3>';
    ['RED', 'AMBER', 'GREEN'].forEach(c => {
      const rows = shown(c);
      if (!rows.length) return;
      h += '<div class="group-h">' + U.badge(c, { small: true }) + '<span>' + rows.length + '</span></div><ul class="list">' + rows.map(r => {
        const a = r.asset;
        const predSub = r.prediction ? r.prediction.top_category_label + ' (' + r.prediction.top_size_label + ')' : '';
        const sub = U.isCitizen() || !fullAccess(a) ? M.citizenMessage(a.type, c) : (predSub || (M.immediateActions(a, { cls: c }, R.stormRain).find(x => x.allowed) || {}).name);
        return '<li><button class="li' + (state.selAsset === r.id ? ' on' : '') + '" type="button" data-asset="' + r.id + '">' +
          '<span class="li-ic c-' + c.toLowerCase() + '">' + icon(U.assetIcon(a)) + '</span><span class="li-main"><span class="li-t">' + esc(a.name) + '</span><span class="li-s">' + esc(sub || '') + '</span></span>' +
          '<span class="li-r">' + (fullAccess(a) ? '<span>risk ' + r.risk.toFixed(2) + '</span>' + U.bar(r.risk, 'rk') : '') + '</span></button></li>';
      }).join('') + '</ul>';
    });
    h += '</div>';
    if (!U.isCitizen()) {
      const pl = R.plan;
      h += '<div class="p-sec"><h3>Budget</h3><div class="teaser"><div><div class="ins-sub" style="margin:0">With ' + fmt.eur(state.budget) + ', act-now assets go</div>' +
        '<div class="big">' + pl.red_before + icon('arrow') + pl.red_after + '</div></div><a class="btn btn-sm" style="margin-left:auto" href="#/assets/planner">' + icon('euro') + 'Planner</a></div>' +
        '<label class="switch" style="margin-top:10px"><input type="checkbox" id="ins-after"' + (state.showAfter ? ' checked' : '') + '><span></span>Show after the plan</label></div>';
    }
    box.innerHTML = h;
    LST.charts.bindForecastCharts(box);
    const af = $('#ins-after');
    if (af) af.onchange = e => U.set({ showAfter: e.target.checked }, { recompute: false });
  }

  function movementBox() {
    if (!(D.compartments || []).length || U.isCitizen()) return '';
    const sid = state.P.scenario === 'custom' ? M.BASE : state.P.scenario;
    const seen = (D.compState || {})[sid] || {};
    const rows = D.compartments.map(c => {
      const mv = seen[c.compartment_id];
      if (!mv) {
        const sc = U.SCEN[sid] || {};
        const before = (D.movement || []).some(r => r.compartment_id === c.compartment_id && (!sc.date || r.date <= sc.date));
        return '<li><span class="mv-name">' + esc(c.name) + '</span><span class="muted">' + (before ? 'no reading in prior 12 m' : 'no reading on date') + '</span></li>';
      }
      const h = mv.hazard, cls = h >= state.P.redHazard ? 'RED' : h >= state.P.amberHazard ? 'AMBER' : 'GREEN';
      return '<li><span class="mv-name">' + esc(c.name) + '</span><span>' + U.badge(cls, { small: true }) + ' <b>' + esc(mv.reported || mv.velocity_m_per_day + ' m/day') + '</b>' +
        (mv.stage ? ' · ' + esc(mv.stage) + ' (x=' + mv.x.toFixed(1) + ')' : '') + '</span></li>';
    });
    return '<div class="p-sec"><h3>' + icon('move') + 'Measured movement</h3><ul class="mv-list">' + rows.join('') + '</ul></div>';
  }

  function renderInsights() {
    const box = $('#insights');
    const st = box.scrollTop;
    if (state.level === 'europe') renderEurope(box); else renderPilot(box);
    box.scrollTop = st;
  }

  function bindInsights() {
    $('#insights').addEventListener('click', e => {
      const lc = e.target.closest('[data-live-cell]');
      if (lc) {
        const i = Number(lc.dataset.liveCell), C = D.cells;
        inspectPoint(C.lat[i] + M.STEP / 2, C.lon[i] + M.STEP / 2);
        return;
      }
      const cell = e.target.closest('[data-cell]');
      if (cell) { const i = Number(cell.dataset.cell); U.set({ selCell: i, livePoint: null }, { recompute: false }); LST.map.flyToCell(i); return; }
      const as = e.target.closest('[data-asset]');
      if (as) { U.set({ selAsset: as.dataset.asset, livePoint: null }, { recompute: false }); LST.map.flyToAsset(as.dataset.asset); $('#insights').scrollTo({ top: 0, behavior: 'smooth' }); return; }
      const cl = e.target.closest('[data-close]');
      if (cl) {
        const what = cl.dataset.close;
        U.set(what === 'cell' ? { selCell: null } : what === 'live' ? { livePoint: null } : { selAsset: null }, { recompute: false });
        return;
      }
      if (e.target.closest('[data-go-pilot]')) LST.app.goPilot();
      if (e.target.closest('[data-close-ins]')) document.body.classList.remove('ins-open');
    });
  }

  function init() {
    if (built) return;
    built = true;
    buildSim();
    buildTools();
    bindInsights();
    LST.map.init($('#map'));
  }
  function render() {
    if (!built) return;
    syncSim();
    syncTools();
    renderLegend();
    renderInsights();
    LST.map.refresh();
  }

  LST.pages = LST.pages || {};
  LST.pages.map = { init, render, fullAccess, assetDetail, evidenceList, actionsHtml, confBar, predictionBlock, inspectPoint, showBulletin, CELL_SAY };
})();
