/* Pattern & Method page: empirical weather-terrain inference, reaction matrices, forecast sandbox, model check. */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui, D = window.LST_DATA;
  const { state, R, icon, esc, fmt } = U;
  const $ = U.$;
  const K = M.K;
  let built = false, check = null, empMode = 'rain72';

  const RULE_EXAMPLE = {
    G1: 'A road is never told to evacuate; a settlement at level 2 is told to prepare, not to leave.',
    G2: 'A village cannot be "closed to traffic"; that action is for roads, bridges and railways.',
    G3: 'During an active storm the tool proposes securing and inspecting, and delays construction works.',
    G4: 'Controlled blasting or aggressive toe excavation cuts hazard cheaply on paper, so an unguarded optimiser picks it. G4 blocks it everywhere.',
    G5: 'Rockfall drapery fits a road cut, not a settlement; a debris basin fits a settlement, not a road.',
  };

  function patternTables() {
    const pat = D.pattern;
    if (!pat) return;
    const m = pat.meta, c = pat.calibration;
    const summaryEl = $('#me-pattern-summary');
    if (summaryEl) {
      summaryEl.innerHTML =
        '<div class="kpis kpis-4" style="margin:14px 0 18px">' +
        '<div class="kpi"><div class="kpi-label">' + icon('database') + 'Catalog events</div><div class="kpi-value">' + fmt.int(m.catalog_events) + '</div><div class="kpi-sub">' + m.catalog_years[0] + '–' + m.catalog_years[1] + ' · ' + fmt.int(m.catalog_fatalities) + ' fatalities</div></div>' +
        '<div class="kpi"><div class="kpi-label">' + icon('rain') + 'Weather-matched</div><div class="kpi-value">' + fmt.int(m.weather_matched_events) + '</div><div class="kpi-sub">across ' + fmt.int(m.weather_station_days) + ' MERRA-2 days</div></div>' +
        '<div class="kpi"><div class="kpi-label">' + icon('activity') + 'Inferred 72 h trigger</div><div class="kpi-value">' + c.rain_median_mm + ' / ' + c.rain_full_mm + ' mm</div><div class="kpi-sub">median / P90 full trigger</div></div>' +
        '<div class="kpi"><div class="kpi-label">' + icon('drop') + 'Saturation &amp; drought</div><div class="kpi-value">×' + c.ant14_max_amp + ' / ×' + c.drought_amp + '</div><div class="kpi-sub">wet ground / ' + c.drought_days + 'd drought-storm (' + c.drought_storm_rr + '× RR)</div></div></div>';
    }

    // Terrain reaction matrix
    const tTbl = $('#me-terrains');
    if (tTbl && pat.terrains) {
      const cats = pat.labels.categories;
      const rows = Object.values(pat.terrains).filter(t => t.setting !== 'default').sort((a, b) => b.n - a.n);
      tTbl.innerHTML = '<thead><tr><th>Terrain setting</th><th class="num">Events</th><th class="num">Median 72 h rain</th><th class="num">Weather / Non-weather</th><th>Most likely failure</th><th class="num">Large+</th><th class="num">Fatal rate</th></tr></thead><tbody>' +
        rows.map(t => {
          const top2 = Object.entries(t.category_probs).sort((a, b) => b[1] - a[1]).slice(0, 2);
          const nonW = Math.round((t.human_geo_share + t.spontaneous_share) * 100);
          return '<tr><td><b>' + esc(t.label) + '</b><br><small class="muted">sensitivity ×' + t.sensitivity.toFixed(2) + '</small></td>' +
            '<td class="num">' + fmt.int(t.n) + '</td>' +
            '<td class="num">' + t.rain72_median.toFixed(0) + ' mm</td>' +
            '<td class="num">' + Math.round(t.weather_share * 100) + '% / ' + nonW + '%</td>' +
            '<td>' + top2.map(([k, p]) => '<span class="tag" style="margin:1px 3px 1px 0">' + esc(cats[k] || k) + ' ' + Math.round(p * 100) + '%</span>').join('') + '</td>' +
            '<td class="num">' + Math.round(t.large_rate * 100) + '%</td>' +
            '<td class="num"><b>' + Math.round(t.fatal_rate * 100) + '%</b></td></tr>';
        }).join('') + '</tbody>';
    }

    // Cause -> consequence matrix
    const cTbl = $('#me-causes');
    if (cTbl && pat.causes) {
      const cats = pat.labels.categories;
      const rows = Object.values(pat.causes).sort((a, b) => b.n - a.n);
      cTbl.innerHTML = '<thead><tr><th>Cause / trigger</th><th>Kind</th><th class="num">Events</th><th>Primary consequence</th><th class="num">Large+</th><th class="num">Fatal rate</th><th class="num">Deaths</th></tr></thead><tbody>' +
        rows.map(r => {
          const top2 = Object.entries(r.category_probs).sort((a, b) => b[1] - a[1]).slice(0, 2);
          const gTag = r.group === 'weather' ? '<span class="tag">weather</span>' : r.group === 'spontaneous' ? '<span class="tag tag-example">spontaneous</span>' : '<span class="tag tag-rule">human / geo</span>';
          return '<tr><td><b>' + esc(r.label) + '</b></td><td>' + gTag + '</td><td class="num">' + fmt.int(r.n) + '</td>' +
            '<td>' + top2.map(([k, p]) => '<span class="tag" style="margin:1px 3px 1px 0">' + esc(cats[k] || k) + ' ' + Math.round(p * 100) + '%</span>').join('') + '</td>' +
            '<td class="num">' + Math.round(r.large_rate * 100) + '%</td>' +
            '<td class="num"><b>' + Math.round(r.fatal_rate * 100) + '%</b></td>' +
            '<td class="num">' + fmt.int(r.total_fatalities) + '</td></tr>';
        }).join('') + '</tbody>';
    }
  }

  function buildSandbox() {
    const box = $('#me-sandbox');
    const pat = D.pattern;
    if (!box || !pat) return;
    const terrains = Object.values(pat.terrains).filter(t => t.setting !== 'default');
    box.innerHTML =
      '<div class="sb-grid"><div class="sb-controls">' +
      '<div class="ctl"><div class="ctl-top"><label for="sb-terrain">Terrain setting</label></div>' +
      '<select id="sb-terrain" style="width:100%">' + terrains.map(t => '<option value="' + esc(t.setting) + '">' + esc(t.label) + '</option>').join('') + '</select></div>' +
      '<div class="ctl"><div class="ctl-top"><label for="sb-rain">Forecast 72 h rain</label><output id="sb-rain-out">65 mm</output></div>' +
      '<input type="range" id="sb-rain" min="0" max="280" step="5" value="65"></div>' +
      '<div class="ctl"><div class="ctl-top"><label for="sb-ant">Prior 14-day rain (wetness)</label><output id="sb-ant-out">90 mm</output></div>' +
      '<input type="range" id="sb-ant" min="0" max="260" step="10" value="90"></div>' +
      '<div class="ctl"><div class="ctl-top"><label for="sb-dry">Dry days before storm</label><output id="sb-dry-out">2 days</output></div>' +
      '<input type="range" id="sb-dry" min="0" max="50" step="1" value="2"></div>' +
      '<div class="sb-checks">' +
      '<label class="switch"><input type="checkbox" id="sb-ft"><span></span>Freeze–thaw</label>' +
      '<label class="switch"><input type="checkbox" id="sb-melt"><span></span>Snowmelt</label>' +
      '<label class="switch"><input type="checkbox" id="sb-eq"><span></span>Earthquake</label>' +
      '<label class="switch"><input type="checkbox" id="sb-burn"><span></span>Burn scar</label>' +
      '<label class="switch"><input type="checkbox" id="sb-con"><span></span>Construction</label>' +
      '<label class="switch"><input type="checkbox" id="sb-mine"><span></span>Mining</label>' +
      '</div></div><div id="sb-out"></div></div>';

    const update = () => {
      const terrain = $('#sb-terrain').value;
      const rain = Number($('#sb-rain').value);
      const ant = Number($('#sb-ant').value);
      const dry = Number($('#sb-dry').value);
      $('#sb-rain-out').textContent = rain + ' mm';
      $('#sb-ant-out').textContent = ant + ' mm';
      $('#sb-dry-out').textContent = dry + ' days';
      const extras = [];
      if ($('#sb-eq').checked) extras.push('earthquake');
      if ($('#sb-burn').checked) extras.push('wildfire_burn');
      if ($('#sb-con').checked) extras.push('construction');
      if ($('#sb-mine').checked) extras.push('mining');
      const ft = $('#sb-ft').checked ? 2 : 0;
      const melt = $('#sb-melt').checked ? 1 : 0;
      const Q = Object.assign({}, state.P, { extraCauses: extras, terrainOverride: '' });
      const pred = M.predictOutcome(terrain, rain, ant, dry, ft, melt, extras, Q, 45.0);
      const hz = M.zoneHazard(4, rain, dry, Q, { ant14: ant, ft, melt, terrain, lat: 45.0 });
      const rk = M.pyRound(hz * 0.8, 3);
      const cls = M.classify(hz, rk, Q);
      $('#sb-out').innerHTML =
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">' + U.badge(cls) +
        '<span class="muted">Susceptibility 4/5 slope · Hazard <b>' + hz.toFixed(2) + '</b> · Risk <b>' + rk.toFixed(2) + '</b></span></div>' +
        LST.pages.map.predictionBlock(pred, null, { rain, ant14: ant, hazard: hz });
    };
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    update();
  }

  function factors() {
    const S = K.SOIL_FACTOR;
    const cal = (D.pattern && D.pattern.calibration) || {};
    $('#me-factors').innerHTML = '<thead><tr><th>Evidence</th><th>Where from</th><th class="num">Effect on hazard</th></tr></thead><tbody>' +
      '<tr><td>Prior 14-day soil saturation (≥' + (cal.ant14_wet_mm || 133) + ' mm)</td><td>NASA POWER / Open-Meteo observed past 14 d</td><td class="num">amplifies rain trigger up to ×' + (cal.ant14_max_amp || 1.41) + '</td></tr>' +
      '<tr><td>Freeze–thaw cycling / active snowmelt</td><td>Open-Meteo Tmin/Tmax &amp; snowfall</td><td class="num">+' + (cal.freeze_thaw_bonus || 0.05).toFixed(2) + ' / +' + (cal.snowmelt_bonus || 0.06).toFixed(2) + ' hazard</td></tr>' +
      '<tr><td>A past landslide within ' + K.HISTORY_RADIUS_KM + ' km</td><td>NASA GLC / StorMe inventory</td><td class="num">+' + K.HISTORY_BONUS.toFixed(2) + '</td></tr>' +
      '<tr><td>Soil at the nearest borehole within ' + K.BOREHOLE_RADIUS_KM + ' km</td><td>Geological survey record (URL link)</td><td class="num">colluvium ×' + S.colluvium.toFixed(2) + ' · clay ×' + S.clay.toFixed(2) + ' · bedrock ×' + S.bedrock.toFixed(2) + '</td></tr>' +
      '<tr><td>Upslope neighbouring zone (runout)</td><td>Adjacent DEM slope zones</td><td class="num">neighbour hazard ×' + K.NEIGHBOUR_WEIGHT.toFixed(2) + ', if higher</td></tr></tbody>';
  }

  function rules() {
    $('#me-rules-body').innerHTML = Object.entries(D.rules).map(([k, v]) => '<div class="rule card"><span class="tag tag-rule">' + k + '</span><div><p>' + esc(v) + '</p><small>' + esc(RULE_EXAMPLE[k] || '') + '</small></div></div>').join('');
  }

  function measures() {
    const cat = { drainage: 'drainage', structural: 'structural', nature_based: 'nature-based', monitoring: 'monitoring', excavation: 'excavation', resettlement: 'resettlement' };
    $('#me-measures').innerHTML = '<thead><tr><th>Measure</th><th>Fits</th><th>Kind</th><th class="num">Cost</th><th class="num">Cuts hazard by</th></tr></thead><tbody>' +
      D.measures.map(m => '<tr><td><b>' + esc(m.name) + '</b>' + (m.category === 'excavation' ? ' <span class="tag tag-rule" title="' + esc(D.rules.G4) + '">blocked: G4</span>' : '') + '</td>' +
        '<td>' + m.applies_to.map(t => t === 'any' ? 'any asset' : U.TYPE[t].label.toLowerCase()).join(', ') + '</td><td>' + cat[m.category] + '</td><td class="num">' + fmt.eur(m.cost_eur) + (m.cost_source ? '<br><small class="muted">' + esc(m.cost_source) + '</small>' : '') + '</td><td class="num">' + Math.round(m.hazard_reduction * 100) + ' %</td></tr>').join('') + '</tbody>';
  }

  const THR_SLIDERS = [
    { id: 'mt-thr', key: 'rainThreshold', label: 'Full trigger at', min: 70, max: 240, step: 5, out: v => v + ' mm / 72 h' },
    { id: 'mt-dd', key: 'droughtDays', label: 'Drought counts from', min: 10, max: 50, step: 1, out: v => v + ' dry days' },
    { id: 'mt-amp', key: 'droughtAmp', label: 'Drought amplifier', min: 1, max: 2.2, step: 0.05, out: v => '×' + Number(v).toFixed(2) },
    { id: 'mt-rh', key: 'redHazard', label: 'Act now: hazard ≥', min: 0.3, max: 0.95, step: 0.01, out: v => Number(v).toFixed(2) },
    { id: 'mt-rr', key: 'redRisk', label: 'Act now: risk ≥', min: 0.2, max: 0.9, step: 0.01, out: v => Number(v).toFixed(2) },
    { id: 'mt-ah', key: 'amberHazard', label: 'Inspect: hazard ≥', min: 0.2, max: 0.9, step: 0.01, out: v => Number(v).toFixed(2) },
    { id: 'mt-ar', key: 'amberRisk', label: 'Inspect: risk ≥', min: 0.1, max: 0.8, step: 0.01, out: v => Number(v).toFixed(2) },
  ];

  function buildThresholds() {
    const box = $('#me-thresholds');
    if (!box) return;
    box.innerHTML =
      '<div class="chart-head"><div><h3>Calibrated model thresholds</h3>' +
      '<p class="muted" style="font-size:13px;margin:2px 0 0">Defaults are inferred from 3,901 NASA GLC × NASA POWER events. Adjusting these updates the curves, matrix, and map live.</p></div>' +
      '<button type="button" class="btn btn-sm" id="mt-reset">' + icon('reset') + 'Restore inferred defaults</button></div>' +
      '<div class="thr-panel">' +
      THR_SLIDERS.map(o =>
        '<div class="ctl"><div class="ctl-top"><label for="' + o.id + '">' + o.label + '</label><output id="' + o.id + '-out"></output></div>' +
        '<input type="range" id="' + o.id + '" min="' + o.min + '" max="' + o.max + '" step="' + o.step + '"></div>'
      ).join('') + '</div>';
    THR_SLIDERS.forEach(o => {
      const el = $('#' + o.id);
      if (!el) return;
      el.addEventListener('input', () => {
        U.set({ P: { [o.key]: Number(el.value) } });
      });
    });
    $('#mt-reset').addEventListener('click', () => {
      const d = M.defaults();
      U.set({ P: { rainThreshold: d.rainThreshold, droughtDays: d.droughtDays, droughtAmp: d.droughtAmp, redHazard: d.redHazard, redRisk: d.redRisk, amberHazard: d.amberHazard, amberRisk: d.amberRisk } });
      U.toast('Restored inferred NASA GLC thresholds');
    });
  }

  function syncThresholds() {
    THR_SLIDERS.forEach(o => {
      const el = $('#' + o.id), out = $('#' + o.id + '-out');
      if (!el) return;
      const v = state.P[o.key];
      if (document.activeElement !== el) el.value = v;
      el.style.setProperty('--fill', Math.max(0, Math.min(100, (Number(el.value) - o.min) / (o.max - o.min) * 100)) + '%');
      if (out) out.textContent = o.out(v);
    });
  }

  function values() {
    const P = state.P, set = (cls, v) => U.$$('.' + cls).forEach(e => { e.textContent = v; });
    set('v-thr', P.rainThreshold); set('v-dd', P.droughtDays); set('v-amp', P.droughtAmp.toFixed(2));
    set('v-rh', P.redHazard.toFixed(2)); set('v-rr', P.redRisk.toFixed(2)); set('v-ah', P.amberHazard.toFixed(2)); set('v-ar', P.amberRisk.toFixed(2));
    syncThresholds();
  }

  function modelCheck() {
    if (!check) {
      const t0 = performance.now();
      check = M.selfCheck();
      check.ms = Math.round(performance.now() - t0);
      if (check.fails.length) console.warn('[model check]', check.fails);
    }
    const ok = !check.fails.length;
    $('#me-check-body').innerHTML = '<div class="card check-ok' + (ok ? '' : ' check-bad') + '"><span class="big-ic">' + icon(ok ? 'check' : 'alert') + '</span><div>' +
      '<h3>' + (ok ? 'Browser model and predictive pattern match Python exactly' : 'The browser and Python pipeline disagree') + '</h3>' +
      '<p>' + check.passed + ' of ' + check.total + ' checks pass (' + check.ms + ' ms): every cell, every asset triage score, predicted landslide category, active cause, and budget plan at ' + K.BUDGET_STEPS.length + ' budgets.</p>' +
      (ok ? '' : '<ul class="reasons" style="margin-top:8px">' + check.fails.slice(0, 6).map(f => '<li>' + esc(f) + '</li>').join('') + '</ul>') + '</div></div>';
  }

  function charts() {
    if (D.pattern) LST.charts.empiricalResponseChart($('#ch-empirical'), D.pattern, empMode);
    const wet = $('#ch-hazard-wet'), dry = $('#ch-hazard-dry');
    LST.charts.hazardCurves($('#ch-hazard'), state.P, wet && wet.checked, dry && dry.checked);
    LST.charts.riskMatrix($('#ch-matrix'), R.triage, state.P, r => U.shownClass(r.id));
  }

  function init() {
    if (built) return;
    built = true;
    patternTables();
    buildSandbox();
    buildThresholds();
    factors();
    rules();
    measures();
    const empSeg = $('#emp-seg');
    if (empSeg) empSeg.addEventListener('click', e => {
      const b = e.target.closest('button[data-em]');
      if (!b) return;
      empMode = b.dataset.em;
      U.$$('#emp-seg button').forEach(x => x.classList.toggle('on', x.dataset.em === empMode));
      if (D.pattern) LST.charts.empiricalResponseChart($('#ch-empirical'), D.pattern, empMode);
    });
    const wet = $('#ch-hazard-wet'), dry = $('#ch-hazard-dry');
    if (wet) wet.addEventListener('change', charts);
    if (dry) dry.addEventListener('change', charts);
    let t = 0;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (LST.app.current() === 'method') charts(); }, 150); });
  }
  function render() {
    values();
    charts();
    modelCheck();
  }

  LST.pages = LST.pages || {};
  LST.pages.method = { init, render };
})();
