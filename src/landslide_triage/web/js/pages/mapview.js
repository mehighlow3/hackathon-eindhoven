/* Live map page: clean 3-mode sidebar (Live Forecast | History | What-If + Blackout),
 * right-hand forecast/triage insights, legend, and map tools.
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
    return '<div class="ctl" style="margin-top:12px"><div class="ctl-top"><label>7-day forecast scrubber</label><output id="fc-day-out"></output></div>' +
      '<div class="fc-days" id="fc-days" role="group" aria-label="Forecast day">' +
      rows.slice(0, 7).map((r, i) =>
        '<button type="button" class="fc-day" data-day="' + i + '" title="' + esc(r.date) + ': ' + Math.round(r.rain_72h_mm) + ' mm rolling 72 h">' +
        '<b>D' + (i + 1) + '</b><span>' + esc(fmt.shortDate(r.date).replace(/\s+/, ' ')) + '</span><small>' + Math.round(r.rain_72h_mm) + ' mm</small></button>'
      ).join('') + '</div></div>';
  }

  function whatIfBaseOptions() {
    return '<option value="custom">Custom draggable storm (on map)</option>' +
      D.scenarios.map(s => '<option value="' + esc(s.id) + '">Scale: ' + esc(U.SCEN[s.id].label) + '</option>').join('');
  }

  function buildSim() {
    const s = byId;
    const isGlobal = LST.map.IS_GLOBAL;
    const fScens = U.FORECAST_SCENS;
    const hScens = U.HISTORY_SCENS;

    $('#sim').innerHTML =
      '<div class="p-head mode-head">' +
      '<div class="mode-tabs" id="mode-tabs" role="tablist" aria-label="Operating mode">' +
      '<button type="button" role="tab" data-mode="forecast">' + icon('rain') + '<span>Live</span></button>' +
      '<button type="button" role="tab" data-mode="history">' + icon('flag') + '<span>History</span></button>' +
      '<button type="button" role="tab" data-mode="whatif">' + icon('sliders') + '<span>What-If</span></button>' +
      '</div></div>' +

      (isGlobal ? '<div class="p-sec p-sec-tight"><div class="seg" id="reg-seg" style="width:100%">' +
        [['world', 'World'], ['europe', 'Europe'], ['americas', 'Americas'], ['asia', 'Asia']].map(r => '<button type="button" data-reg="' + r[0] + '">' + r[1] + '</button>').join('') + '</div></div>' : '') +

      // ---- PANE 1: LIVE FORECAST (strictly read-only Open-Meteo / cache) ---
      '<div id="pane-forecast">' +
      '<div class="p-sec"><h3>Open-Meteo forecast <span class="mode-tag mb-forecast">Read-only</span></h3>' +
      '<div class="opts" id="fc-scen">' +
      fScens.map(x => {
        const sc = U.SCEN[x.id];
        return '<button class="opt" type="button" data-s="' + x.id + '"><span class="opt-t">' + icon(sc.icon) + esc(sc.short) + '</span><span class="opt-s">' + esc(sc.sub) + '</span></button>';
      }).join('') + '</div>' +
      forecastDaysHtml() +
      '<p class="scen-desc" id="fc-desc"></p>' +
      '<button class="btn btn-sm btn-block" id="btn-pin-mode" type="button" style="margin-top:10px">' + icon('pin') + 'Inspect any coordinate (Live Open-Meteo)</button>' +
      '</div>' +

      // Blackout local corridor sensor input — ONLY visible in Blackout Mode!
      '<div class="p-sec bo-active" id="sim-blackout" hidden><h3>' + icon('radio') + ' Local corridor sensors <button class="reset-link" type="button" id="gauge-clear">Use cached</button></h3>' +
      '<p class="p-note" style="margin-top:0" id="bo-status"></p>' +
      '<div class="ctl" style="margin-top:8px"><div class="ctl-top"><label for="s-gauge">Local gauge / VHF rain</label><output id="s-gauge-out"></output></div>' +
      '<input type="range" id="s-gauge" min="0" max="280" step="5" value="0">' +
      '<div class="ctl-scale"><span>0 mm</span><span>140 mm</span><span>280 mm</span></div></div>' +
      '<div class="bo-presets" id="bo-presets">' +
      '<button type="button" class="bo-btn" data-g="75" data-src="Barometer drop −6 hPa / 3 h">Barometer −6 hPa<small>~75 mm/72 h</small></button>' +
      '<button type="button" class="bo-btn" data-g="140" data-src="VHF regional storm broadcast">VHF radio warning<small>~140 mm/72 h</small></button>' +
      '<button type="button" class="bo-btn" data-g="p75" data-src="Seasonal P75 climatology">Seasonal P75<small>inferred archive</small></button>' +
      '<button type="button" class="bo-btn" data-g="p90" data-src="Seasonal P90 severe envelope">Seasonal P90<small>severe storm</small></button>' +
      '</div>' +
      '<button class="btn btn-sm btn-block" id="btn-bulletin" type="button" style="margin-top:9px">' + icon('fileText') + 'Export Radio / SMS Bulletin</button></div>' +

      '<div class="p-sec"><div class="mode-lock-note">' + icon('lock') + '<span>Forecast rainfall and soil moisture come straight from Open-Meteo and cannot be manually altered here. <button type="button" class="reset-link" data-go-mode="whatif">Stress-test in What-If →</button></span></div></div>' +
      '</div>' +

      // ---- PANE 2: HISTORICAL REPLAY (strictly read-only past disasters) ---
      '<div id="pane-history" hidden>' +
      '<div class="p-sec"><h3>Verified historical events <span class="mode-tag mb-history">Read-only</span></h3>' +
      '<div class="hist-list" id="hi-scen">' +
      hScens.map(x => {
        const sc = U.SCEN[x.id];
        return '<button class="opt opt-row" type="button" data-s="' + x.id + '"><span class="opt-t">' + icon(sc.icon) + esc(sc.short) +
          (sc.date ? '<small class="opt-date">' + esc(fmt.date(sc.date)) + '</small>' : '') + '</span>' +
          '<span class="opt-s">' + esc(sc.sub) + '</span></button>';
      }).join('') + '</div>' +
      '<p class="scen-desc" id="hi-desc"></p>' +
      '</div>' +
      '<div class="p-sec"><div class="mode-lock-note">' + icon('lock') + '<span>Historical replays are locked to recorded storm and velocity data (no 2026 forecast overlays). <button type="button" class="reset-link" data-go-mode="whatif">Simulate alternatives in What-If →</button></span></div></div>' +
      '</div>' +

      // ---- PANE 3: WHAT-IF SIMULATOR (hypothetical stress-test controls) ---
      '<div id="pane-whatif" hidden>' +
      '<div class="p-sec"><div class="sim-banner"><span>' + icon('sliders') + '<b>Hypothetical simulator</b> — stress-test storms, climate, soil and non-weather causes without modifying forecasts or history.</span>' +
      '<button class="btn btn-sm btn-ghost" id="sim-reset" type="button" title="Reset simulator">' + icon('reset') + 'Reset</button></div>' +
      '<div class="ctl" style="margin-top:10px"><div class="ctl-top"><label for="wi-base">Weather driver</label></div>' +
      '<select id="wi-base" style="width:100%">' + whatIfBaseOptions() + '</select></div>' +
      '</div>' +
      '<div class="p-sec" id="sim-custom"><h3>Custom storm on map</h3>' + slider(s['s-peak']) + slider(s['s-radius']) +
      '<p class="p-note">Drag the blue storm marker on the map. <button class="reset-link" type="button" id="storm-here">Move to map centre</button></p></div>' +
      '<div class="p-sec" id="sim-scale"><h3>Rainfall &amp; climate</h3>' + slider(s['s-scale']) +
      '<div class="ctl"><div class="ctl-top"><label>Warmer climate</label><output id="clim-out"></output></div>' +
      '<div class="seg" id="clim-seg">' + [[0, 'Today'], [1.5, '+1.5 °C'], [2, '+2 °C'], [3, '+3 °C']].map(c => '<button type="button" data-c="' + c[0] + '">' + c[1] + '</button>').join('') + '</div>' +
      '<p class="p-note">Clausius–Clapeyron stress test (+7 % extreme rainfall per °C).</p></div></div>' +
      '<div class="p-sec"><h3>Soil moisture &amp; terrain <button class="reset-link" type="button" id="ground-reset">As base</button></h3>' +
      slider(s['s-ant14']) + slider(s['s-dry']) +
      '<div class="ctl"><div class="ctl-top"><label for="sim-terrain">Terrain override</label></div>' +
      '<select id="sim-terrain" style="width:100%">' + terrainOptionsHtml() + '</select></div>' +
      '<p class="p-note" id="dry-note"></p></div>' +
      '<div class="p-sec"><h3>Other causes &amp; stressors <button class="reset-link" type="button" id="cause-clear">Clear</button></h3>' +
      '<div class="cause-list" id="sim-causes">' + extraCausesHtml() + '</div></div>' +
      '<div class="p-sec" id="sim-share"><h3>Data space</h3><label class="switch"><input type="checkbox" id="sim-shared"><span></span>Use road operator inspections</label>' +
      '<div class="policy-box">' + icon('lock') + ' Shared under <b>policy-inspections-safety</b>: purpose <i>landslide safety triage</i>. <a href="#/data/ds-space">Details</a></div></div>' +
      '<div class="p-sec"><p class="p-note" style="margin-top:0">Looking for the 7 calibrated trigger &amp; risk thresholds? They live on <a href="#/method/me-hazard">Pattern &amp; method</a> alongside the hazard curves.</p></div>' +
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

    const regSeg = $('#reg-seg');
    if (regSeg) regSeg.addEventListener('click', e => {
      const b = e.target.closest('button[data-reg]');
      if (b) LST.map.flyToRegion(b.dataset.reg);
    });

    // Live forecast scenario pills & 7-day day scrubber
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

    // History scenario list
    $('#hi-scen').addEventListener('click', e => {
      const b = e.target.closest('button[data-s]');
      if (b) U.setMode('history', b.dataset.s);
    });

    // Pin mode (Live / Cached offline)
    $('#btn-pin-mode').addEventListener('click', () => {
      const next = !state.pinMode;
      U.set({ pinMode: next }, { recompute: false });
      U.toast(next
        ? (state.blackout ? 'Click anywhere on the map to inspect the nearest cached 7-day forecast offline' : 'Click anywhere on the map to fetch its live 7-day Open-Meteo forecast')
        : 'Coordinate inspect mode off');
    });

    // Blackout corridor-scoped sensor inputs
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

    // What-If simulator controls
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
    if (out) out.textContent = isNull ? 'as base · ' + o.out(Math.round(v)) : o.out(Number(el.value));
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
    U.$$('#fc-scen .opt').forEach(b => b.classList.toggle('on', b.dataset.s === P.scenario && (P.forecastDay === null || P.forecastDay === undefined)));
    U.$$('#fc-days .fc-day').forEach(b => b.classList.toggle('on', P.forecastDay === Number(b.dataset.day)));
    const dayOut = $('#fc-day-out');
    if (dayOut) {
      const dates = M.forecastDayDates();
      dayOut.textContent = (P.forecastDay !== null && P.forecastDay !== undefined && dates[P.forecastDay])
        ? ('Day ' + (P.forecastDay + 1) + ' · ' + fmt.date(dates[P.forecastDay]))
        : 'window preset';
    }
    const fcDesc = $('#fc-desc');
    if (fcDesc) fcDesc.textContent = (U.SCEN[P.scenario] || {}).desc || '';

    const pinBtn = $('#btn-pin-mode');
    if (pinBtn) {
      pinBtn.classList.toggle('btn-accent', state.pinMode);
      pinBtn.innerHTML = icon('pin') + (state.pinMode
        ? 'Click anywhere on map… (Cancel)'
        : (state.blackout ? 'Inspect any coordinate (Cached offline)' : 'Inspect any coordinate (Live Open-Meteo)'));
    }

    // Blackout corridor panel — strictly hidden when online!
    const boSec = $('#sim-blackout');
    if (boSec) boSec.hidden = !state.blackout;
    const fm = (D.meta && D.meta.forecastMeta) || {};
    const boStatus = $('#bo-status');
    if (boStatus) {
      const win = fm.forecast_start ? (fm.forecast_start + ' → ' + (fm.forecast_end || '')) : 'cached on disk';
      boStatus.innerHTML = '<b>Scoped to ' + esc(U.NAMES.pilot) + '</b> (cell <code>' + esc(D.region.pilot_cell) + '</code>) — other regions stay on cached 7-day buffer (' + esc(win) + '). Confidence drops −10 % on manual input.';
    }
    const gEl = $('#s-gauge'), gOut = $('#s-gauge-out'), gClr = $('#gauge-clear');
    const hasG = M.hasCorridorGauge(P);
    if (gEl) {
      const gv = hasG ? P.gaugeRain : 0;
      if (document.activeElement !== gEl) gEl.value = gv;
      gEl.style.setProperty('--fill', Math.max(0, Math.min(100, gv / 280 * 100)) + '%');
    }
    if (gOut) gOut.textContent = hasG ? (Math.round(P.gaugeRain) + ' mm/72 h') : 'off · using cache';
    if (gClr) gClr.hidden = !hasG;

    // History pane sync
    U.$$('#hi-scen .opt').forEach(b => b.classList.toggle('on', b.dataset.s === P.scenario));
    const hiDesc = $('#hi-desc');
    if (hiDesc) hiDesc.textContent = (U.SCEN[P.scenario] || {}).desc || '';

    // What-If pane sync
    const wiBase = $('#wi-base');
    if (wiBase) wiBase.value = P.scenario;
    $('#sim-custom').hidden = P.scenario !== 'custom';
    $('#sim-scale').hidden = P.scenario === 'custom';
    SLIDERS.forEach(paintSlider);
    U.$$('#clim-seg button').forEach(b => b.classList.toggle('on', Number(b.dataset.c) === P.climate));
    $('#clim-out').textContent = P.climate ? '+' + Math.round(M.CLIMATE_PER_DEGREE * P.climate * 100) + ' % rain' : 'no change';
    $('#ground-reset').hidden = P.dryDays === null && P.ant14 === null && !P.terrainOverride;
    $('#sim-terrain').value = P.terrainOverride || '';
    const ec = P.extraCauses || [];
    U.$$('#sim-causes input[data-cause]').forEach(cb => { cb.checked = ec.indexOf(cb.dataset.cause) >= 0; });
    $('#cause-clear').hidden = !ec.length;
    const cal = D.pattern && D.pattern.calibration;
    $('#dry-note').innerHTML = 'Saturated ground (≥' + (cal ? cal.ant14_wet_mm : 133) + ' mm in 14 d) amplifies rain up to <b>×' + (cal ? cal.ant14_max_amp : 1.41) +
      '</b>; ≥<b>' + P.droughtDays + '</b> dry days before a ≥40 mm storm counts <b>×' + P.droughtAmp.toFixed(2) + '</b>.';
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
    let html = '';
    if (state.level === 'europe') {
      const N = U.NAMES;
      html = state.selCell === null ? '<span>' + esc(N.region) + '</span><span class="muted" style="font-weight:500">· click a cell</span>'
        : '<button type="button" data-go="clear">' + esc(N.region) + '</button>' + icon('chevron') + '<span>' + esc(C.near[state.selCell]) + '</span>';
    } else {
      html = '<button type="button" data-go="europe">' + esc(U.NAMES.region) + '</button>' + icon('chevron') + '<button type="button" data-go="cell">' + D.region.pilot_cell + '</button>' + icon('chevron') + '<span>' + esc(U.NAMES.pilot) + '</span>';
    }
    const cr = $('#crumbs');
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
  const HOT_DOTS = '<div class="lg-sym"><span><span class="sym-dot" style="background:' + U.CLS.RED.color + '"></span>Act now</span><span><span class="sym-dot" style="background:' + U.CLS.AMBER.color + '"></span>Inspect</span><span class="muted">hotspot dots</span></div>';
  const LG_MORE = '<a class="lg-more" href="#/method/me-pattern">How terrain &amp; forecast are inferred' + icon('arrow') + '</a>';

  function renderLegend() {
    const P = state.P;
    let h = '';
    if (state.level === 'europe') {
      const e = R.europe;
      h += legendHead('lg-mode', [['class', 'Level'], ['hazard', 'Hazard'], ['rain', 'Rain'], ['ground', 'Ground'], ['people', 'People']], state.colorBy, 'Colour cells by') + '<div class="lg-body">';
      if (state.colorBy === 'class') {
        h += classGrid({ RED: e.red, AMBER: e.amber, GREEN: M.NC - e.red - e.amber }, 'cells') +
          '<p class="lg-note">' + (LST.map.IS_GLOBAL ? 'Active 1° NASA GLC cells worldwide.' : 'Real 0.5° DEM + NASA GLC cells.') + '</p>';
      } else if (state.colorBy === 'hazard') {
        h += '<p class="lg-cap">Predicted hazard, 0 to 1</p>' + ramp('hazard', [[0, '0'], [0.25, '0.25'], [0.5, '0.5'], [0.75, '0.75'], [1, '1']], [[P.amberHazard, 'Inspect'], [P.redHazard, 'Act now']]) +
          '<p class="lg-note">Inferred terrain-weather trigger + active causes.</p>' + HOT_DOTS;
      } else if (state.colorBy === 'rain') {
        h += '<p class="lg-cap">72-hour rainfall (mm)</p>' + ramp('rain', [[0, '0'], [60, '60'], [120, '120'], [220, '220'], [300, '300 mm']], [[P.rainThreshold, 'Full trigger']]) +
          '<p class="lg-note">Mark: inferred full trigger at ' + P.rainThreshold + ' mm.</p>' + HOT_DOTS;
      } else if (state.colorBy === 'ground') {
        h += '<p class="lg-cap">Ground susceptibility, 1 to 5</p>' + ramp('ground', [[1, '1'], [3, '3'], [5, '5 prone']]) +
          '<p class="lg-note">Derived from NASA GLC event density + DEM relief.</p>' + HOT_DOTS;
      } else {
        h += '<p class="lg-cap">Exposed population</p>' + ramp('people', [[3, '1k'], [4, '10k'], [5, '100k'], [6, '1M'], [7, '10M']]) +
          '<p class="lg-note">Catalog census admin population (log scale).</p>' + HOT_DOTS;
      }
      h += LG_MORE + '</div>';
    } else {
      const t = R.triage, cnt = c => t.filter(r => U.shownClass(r.id) === c).length;
      const hasMove = (D.compartments || []).length > 0;
      const zl = { hazard: 'Slope zones: hazard, 0 to 1', rain: 'Slope zones: rain in 72 hours', ground: 'Slope zones: susceptibility 1 to 5', move: 'Slope zones: measured movement hazard' };
      const modes = [['hazard', 'Hazard'], ['rain', 'Rain'], ['ground', 'Ground']].concat(hasMove ? [['move', 'Movement']] : []);
      h += legendHead('lg-zmode', modes, state.zoneColorBy, 'Colour slope zones by') + '<div class="lg-body">';
      h += '<p class="lg-cap">' + zl[state.zoneColorBy] + '</p>';
      if (state.zoneColorBy === 'hazard' || state.zoneColorBy === 'move') h += ramp('hazard', [[0, '0'], [0.5, '0.5'], [1, '1']], [[P.amberHazard, 'Inspect'], [P.redHazard, 'Act now']]);
      else if (state.zoneColorBy === 'rain') h += ramp('rain', [[0, '0'], [120, '120'], [300, '300 mm']], [[P.rainThreshold, 'Full trigger']]);
      else h += ramp('ground', [[1, '1'], [3, '3'], [5, '5 prone']]);
      h += '<p class="lg-cap" style="margin-top:9px">Assets' + (state.showAfter ? ', after the plan' : '') + '</p>' + classGrid({ RED: cnt('RED'), AMBER: cnt('AMBER'), GREEN: cnt('GREEN') });
      h += '<div class="lg-sym"><span><span class="sym-line"></span>road</span>' + (D.assets.some(a => a.type === 'railway_segment') ? '<span><span class="sym-line sym-rail"></span>railway</span>' : '') +
        '<span><span class="sym-dot"></span>place</span>' + (D.landslides.length ? '<span><span class="sym-tri"></span>past slide</span>' : '') +
        (D.boreholes.length ? '<span><span class="sym-sq"></span>borehole</span>' : '') + (hasMove ? '<span><span class="sym-comp"></span>moving slope</span>' : '') + '</div>' + LG_MORE + '</div>';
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

  // ---- reusable predictive pattern & 7-day forecast card ------------------
  function predictionBlock(pred, dailyPreds) {
    if (!pred) return '';
    const labels = (D.pattern && D.pattern.labels && D.pattern.labels.categories) || {};
    const top4 = Object.entries(pred.category_probs).sort((a, b) => b[1] - a[1]).slice(0, 4);
    let h = '<div class="pred-box">';
    h += '<div class="pred-head"><span>' + icon('activity') + 'Terrain reaction &amp; outcome</span><span class="tag">' + pred.relative_risk.toFixed(1) + '× baseline</span></div>';
    h += '<p class="pred-narr">' + esc(pred.narrative) + '</p>';
    h += '<div class="pred-tags"><span class="tag">' + esc(pred.terrain_label) + '</span><span class="tag">Cause: ' + esc(pred.active_cause_label) + '</span>' +
      '<span class="tag">Scale: ' + esc(pred.top_size_label) + '</span><span class="tag">Fatal risk: ' + Math.round(pred.fatal_risk * 100) + '%</span></div>';
    h += '<div class="prob-bars">' + top4.map(([k, p]) =>
      '<div class="prob-row"><span>' + esc(labels[k] || k) + '</span><div class="prob-track"><i style="width:' + Math.round(p * 100) + '%"></i></div><b>' + Math.round(p * 100) + '%</b></div>'
    ).join('') + '</div>';
    if (dailyPreds && dailyPreds.length) {
      const peak = dailyPreds.reduce((m, d) => (d.hazard > m.hazard ? d : m), dailyPreds[0]);
      h += '<div class="fc-wrap"><div class="fc-head"><span>7-day Open-Meteo trajectory</span><b>Peak ' + fmt.shortDate(peak.date) + ' (' + peak.rain_72h_mm.toFixed(0) + ' mm/72 h)</b></div>' +
        LST.charts.forecastSparkline(dailyPreds) + '</div>';
    }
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
      '<h3 class="dt">' + icon(lp.offline ? 'wifiOff' : 'pin') + (lp.offline ? ' Cached Offline Forecast' : ' Live Open-Meteo Forecast') + '</h3>' +
      '<div class="dt-sub"><code>' + lp.lat.toFixed(3) + '°, ' + lp.lon.toFixed(3) + '°</code>' +
      (lp.elevation_m !== undefined ? '<span class="tag">' + lp.elevation_m + ' m elev</span>' : '') +
      (lp.offline ? '<span class="tag tag-example">Offline fallback · ' + esc(lp.cachedPlace) + ' (' + lp.cachedDistKm + ' km)</span>' : '<span class="tag">Near ' + esc(lp.nearPlace) + '</span>') + '</div>';
    if (lp.loading) {
      h += '<p class="muted">Querying Open-Meteo Forecast API (14-day past + 7-day forecast)…</p></div></div>';
      return h;
    }
    if (lp.error || !lp.daily || !lp.daily.length) {
      h += '<p class="warn">' + icon('alert') + '<span>No forecast data available for this point: ' + esc(lp.error || 'empty cache') + '</span></p></div></div>';
      return h;
    }
    const dailyPreds = M.predictDailyForecast(lp.terrain, lp.daily, lp.susc, 0.72, state.P, lp.lat);
    const peak = dailyPreds.reduce((m, d) => (d.hazard > m.hazard ? d : m), dailyPreds[0]);
    h += '<div class="dt-sub" style="margin-top:4px">' + U.badge(peak.cls) + '<span class="muted">Peak on ' + fmt.date(peak.date) + '</span></div>';
    h += '<div class="metrics"><div class="metric"><span>Peak hazard</span><b>' + peak.hazard.toFixed(2) + '</b></div>' +
      '<div class="metric"><span>Peak 72 h rain</span><b>' + fmt.mm(peak.rain_72h_mm) + '</b></div>' +
      '<div class="metric"><span>Prior 14 d</span><b>' + fmt.mm(peak.ant_14d_mm) + '</b></div></div>';
    h += predictionBlock(peak.pred, dailyPreds);
    h += lp.offline
      ? '<p class="p-note">Running 100% offline using cached 7-day buffer from nearest cell <code>' + esc(lp.cachedCell) + '</code> (synced ' + esc(String(lp.fetched_at).slice(0, 10)) + ').</p></div></div>'
      : '<p class="p-note">Live fetch from <code>api.open-meteo.com</code> at ' + esc(lp.fetched_at.slice(11, 16)) + ' UTC.</p></div></div>';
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
    // Only show the 2026 7-day Open-Meteo trajectory when in Live Forecast mode (never under Historical replays!)
    const fcDaily = P.mode === 'forecast' && D.forecastDaily && D.forecastDaily.cells ? D.forecastDaily.cells[C.id[i]] : null;
    const dailyPreds = fcDaily ? M.predictDailyForecast(terrain, fcDaily, C.susc[i], sc.exposure[i], P, C.lat[i]) : null;

    let h = '<div class="detail"><button class="icon-btn detail-close" type="button" data-close="cell" aria-label="Close">' + icon('close') + '</button>' +
      '<h3 class="dt">' + esc(C.near[i]) + '</h3><div class="dt-sub">' + U.badge(c) + '<code>' + C.id[i] + '</code>' +
      (C.elev && C.elev[i] ? '<span class="tag">' + Math.round(C.elev[i]) + ' m</span>' : '') +
      (pilot ? '<span class="tag">' + icon('mountain') + esc(U.NAMES.pilot) + '</span>' : '') + '</div>';
    if (U.isCitizen()) {
      h += '<div class="citizen-msg c-' + c.toLowerCase() + '">' + CELL_SAY[c] + '</div>';
    } else {
      h += '<div class="metrics"><div class="metric"><span>Hazard</span><b>' + sc.hazard[i].toFixed(2) + '</b></div>' +
        '<div class="metric"><span>Risk</span><b>' + sc.risk[i].toFixed(2) + '</b></div>' +
        '<div class="metric"><span>Rain 72 h</span><b>' + fmt.mm(sc.rain[i]) + '</b></div></div>';
      h += predictionBlock(pred, dailyPreds);
      const evN = (C.events && C.events[i]) || 0, fatN = (C.fatalities && C.fatalities[i]) || 0;
      h += '<h4>Catalog history &amp; ground</h4><ul class="reasons">' +
        '<li>' + fmt.int(evN) + ' recorded NASA GLC event' + (evN === 1 ? '' : 's') + (fatN ? ' (' + fmt.int(fatN) + ' fatalities)' : '') + '; ground class ' + C.susc[i].toFixed(1) + '/5</li>' +
        '<li>Prior 14-day rain: ' + fmt.mm(sc.ant14[i]) + ' · ' + Math.round(sc.dry[i]) + ' dry days before' +
        (sc.ft[i] ? ' · ' + sc.ft[i] + ' freeze-thaw day(s)' : '') + (sc.melt[i] ? ' · snowmelt active' : '') + '</li>' +
        '<li>' + fmt.people(C.pop[i]) + ' exposed population (exposure ' + sc.exposure[i].toFixed(2) + ')</li></ul>';
      const liveBtn = P.mode === 'forecast'
        ? '<button class="btn btn-sm" type="button" data-live-cell="' + i + '">' + icon(state.blackout ? 'wifiOff' : 'pin') + (state.blackout ? 'Inspect cached 7-day forecast' : 'Refresh live API here') + '</button>'
        : '';
      const pilotBtn = pilot ? '<button class="btn btn-sm btn-primary" type="button" data-go-pilot>' + icon('mountain') + 'Open corridor triage' + icon('chevron') + '</button>' : '';
      if (liveBtn || pilotBtn) h += '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' + liveBtn + pilotBtn + '</div>';
    }
    return h + '</div>';
  }

  function renderEurope(box) {
    const e = R.europe, sc = R.screen, C = D.cells, mb = U.modeBadge(state.P);
    let h = '<div class="p-head"><div><h2>' + icon('globe') + esc(U.NAMES.regionLevel) + '</h2><p><span class="mode-tag ' + mb.cls + '">' + mb.tag + '</span> ' + esc(U.scenarioLine(state.P)) + ' · ' + fmt.int(M.NC) + ' cells</p></div><button class="icon-btn ins-close" type="button" data-close-ins aria-label="Close">' + icon('close') + '</button></div>';
    h += '<div class="p-sec"><div class="ins-kpis">' + kpi('red', 'Act now', e.red, 'cells') + kpi('amber', 'Inspect', e.amber, 'cells') +
      kpi('plain', 'People', fmt.people(e.pRed), 'in act-now cells') + '</div></div>';
    if (state.blackout && M.hasCorridorGauge(state.P)) {
      h += '<div class="p-sec"><div class="corridor-note">' + icon('radio') + '<div><b>Local gauge active on ' + esc(U.NAMES.pilot) + '</b> (' + Math.round(state.P.gaugeRain) + ' mm/72 h on cell <code>' + esc(D.region.pilot_cell) + '</code>). Other regions stay on cached forecast. <button type="button" class="reset-link" data-go-pilot>Open corridor →</button></div></div></div>';
    }
    if (state.livePoint) h += livePointCard();
    if (state.selCell !== null) h += '<div class="p-sec">' + cellDetail(state.selCell) + '</div>';
    const hot = R.hot.slice(0, 30);
    h += '<div class="p-sec"><h3>Hotspots <span style="text-transform:none;letter-spacing:0;font-weight:600">' + R.hot.length + ' cells</span></h3>';
    if (!hot.length) {
      h += '<div class="empty">' + icon('check') + 'No hotspots under these conditions. Every cell is at level 1.</div>';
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
      if (R.hot.length > hot.length) h += '<p class="ins-sub">Showing top ' + hot.length + ' of ' + R.hot.length + '. Click any cell on the map for details.</p>';
    }
    h += '</div>';
    box.innerHTML = h;
  }

  // ---- insights: Level 2 (Pilot Corridor / Valley) ------------------------
  const EV_ICON = { zone: 'layers', rainfall: 'rain', pattern: 'activity', movement: 'move', borehole: 'drill', landslide: 'slide', inspection: 'clipboard' };
  function evidenceList(r) {
    return '<ul class="ev">' + r.evidence.filter(ev => ev.kind !== 'inspection' || U.canSeeInspections()).map(ev => {
      const src = D.sources[ev.layer];
      return '<li><span class="ev-ic">' + icon(EV_ICON[ev.kind] || 'link') + '</span><div><b>' + esc(ev.label) + '</b> · ' + esc(ev.value) +
        '<div class="ev-src">' + esc(src ? src.dataset : ev.layer) +
        (ev.shared_under ? '<span class="tag tag-lock">' + icon('lock') + 'shared under policy</span>' : '') +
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
    if (no.length) h += '<h4>' + icon('shield') + 'Blocked by guardrails</h4><ul class="acts">' + no.map(a => '<li class="no">' + icon('close') + '<span><s>' + esc(a.name) + '</s> <span class="tag tag-rule" title="' + esc(D.rules[a.rule]) + '">' + a.rule + '</span><br><small>' + esc(D.rules[a.rule]) + '</small></span></li>').join('') + '</ul>';
    return h;
  }
  function assetDetail(id, compact) {
    const r = R.byId[id], a = r.asset, c = U.shownClass(id);
    // Only attach the 2026 7-day Open-Meteo trajectory when in Live Forecast mode!
    const pilotDaily = state.P.mode === 'forecast' && D.forecastDaily
      ? (D.forecastDaily.pilot || (D.forecastDaily.cells && D.forecastDaily.cells[D.region.pilot_cell]))
      : null;
    const [lat] = M.midpoint(a);
    const z = D.zones.find(x => x.zone_id === r.zone);
    const dailyPreds = pilotDaily && z ? M.predictDailyForecast(a.terrain || z.terrain || 'natural_slope', pilotDaily, z.susceptibility, r.exposure, state.P, lat) : null;

    let h = '<div class="detail"><button class="icon-btn detail-close" type="button" data-close="asset" aria-label="Close">' + icon('close') + '</button>' +
      '<h3 class="dt">' + esc(a.name) + '</h3><div class="dt-sub">' + U.badge(c) + '<span class="tag">' + icon(U.assetIcon(a)) + U.TYPE[a.type].label + '</span>' +
      (a.population ? '<span class="tag">' + icon('users') + fmt.int(a.population) + '</span>' : '') + '</div>';
    if (state.showAfter && c !== r.cls) h += '<p class="p-note">' + icon('euro') + ' Level ' + U.CLS[r.cls].n + ' before the plan, level ' + U.CLS[c].n + ' after it.</p>';
    if (!fullAccess(a)) {
      h += '<div class="citizen-msg c-' + c.toLowerCase() + '">' + esc(M.citizenMessage(a.type, c)) + '</div>';
      if (state.role === 'road_operator') h += '<p class="p-note">The transport operator sees settlements and buildings by level only (role policy).</p>';
      return h + '</div>';
    }
    h += '<div class="metrics"><div class="metric"><span>Hazard</span><b>' + r.hazard.toFixed(2) + '</b></div><div class="metric"><span>Risk</span><b>' + r.risk.toFixed(2) + '</b></div><div class="metric"><span>Confidence</span><b>' + fmt.pct(r.confidence) + '</b></div></div>';
    if (r.prediction) h += predictionBlock(r.prediction, dailyPreds);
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
    h += happened() + movementBox();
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
    const af = $('#ins-after');
    if (af) af.onchange = e => U.set({ showAfter: e.target.checked }, { recompute: false });
  }

  function happened() {
    if (state.P.mode !== 'history') return '';
    const sc = U.SCEN[state.P.scenario];
    if (!sc || !sc.declared || U.isCitizen()) return '';
    return '<div class="p-sec"><div class="happened">' + icon('flag') + '<div><b>What happened' + (sc.date ? ', ' + fmt.date(sc.date) : '') + '</b><p>' + esc(sc.declared) + '</p></div></div></div>';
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
        return '<li><span class="mv-name">' + esc(c.name) + '</span><span class="muted">' + (before ? 'no reading in the 12 months before' : 'no published reading on this date') + '</span></li>';
      }
      const h = mv.hazard, cls = h >= state.P.redHazard ? 'RED' : h >= state.P.amberHazard ? 'AMBER' : 'GREEN';
      return '<li><span class="mv-name">' + esc(c.name) + '</span><span>' + U.badge(cls, { small: true }) + ' <b>' + esc(mv.reported || mv.velocity_m_per_day + ' m/day') + '</b>, ' + esc(mv.class_name) +
        (mv.stage ? '; ' + esc(mv.stage) + ' (x = ' + mv.x.toFixed(2) + ')' : '') + '<br><small class="muted">' + fmt.date(mv.date) + ' · ' + esc(mv.source) + (mv.url ? ' · <a href="' + esc(mv.url) + '" target="_blank" rel="noopener">source ' + icon('external') + '</a>' : '') + '</small></span></li>';
    });
    return '<div class="p-sec"><h3>' + icon('move') + 'Measured movement</h3><ul class="mv-list">' + rows.join('') + '</ul>' +
      '<p class="ins-sub">Cruden &amp; Varnes (1996) + Cascini et al. (2022) power-law trend. <a href="#/method/me-move">How</a></p></div>';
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
