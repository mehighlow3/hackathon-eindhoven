/* Overview page: live forecast situation, inferred terrain-weather highlights, scenario picker. */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui, D = window.LST_DATA;
  const { state, R, icon, esc, fmt } = U;
  const $ = U.$;
  let built = false, proj = null, cache = { key: '', data: null };
  const IS_GLOBAL = (D.region.bbox[3] - D.region.bbox[1]) > 140;

  function laea(lat, lon) {
    const f0 = 52 * Math.PI / 180, l0 = 10 * Math.PI / 180, f = lat * Math.PI / 180, l = lon * Math.PI / 180;
    const k = Math.sqrt(2 / (1 + Math.sin(f0) * Math.sin(f) + Math.cos(f0) * Math.cos(f) * Math.cos(l - l0)));
    return [k * Math.cos(f) * Math.sin(l - l0), -k * (Math.cos(f0) * Math.sin(f) - Math.sin(f0) * Math.cos(f) * Math.cos(l - l0))];
  }
  function projectPt(lat, lon) {
    if (IS_GLOBAL) return [lon * Math.PI / 180, -lat * Math.PI / 180];
    return laea(lat, lon);
  }

  function drawDots() {
    const cv = $('#ov-dots');
    if (!cv || !cv.clientWidth) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); proj = null; }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const C = D.cells, n = M.NC, S = M.STEP;
    if (!proj) {
      const pts = new Float64Array(n * 2);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < n; i++) {
        const p = projectPt(C.lat[i] + S / 2, C.lon[i] + S / 2);
        pts[2 * i] = p[0]; pts[2 * i + 1] = p[1];
        x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
      }
      const pad = 16, sc = Math.min((W - 2 * pad) / Math.max(1e-6, x1 - x0), (H - 2 * pad) / Math.max(1e-6, y1 - y0));
      const ox = (W - (x1 - x0) * sc) / 2, oy = (H - (y1 - y0) * sc) / 2;
      const r = IS_GLOBAL ? Math.max(2.1, Math.min(3.5, W / 180)) : Math.max(2.6, sc * (S * Math.PI / 180) * 0.36);
      proj = { pts, x0, y0, sc, ox, oy, r };
    }
    const { pts, x0, y0, sc, ox, oy, r } = proj, cls = R.screen.cls;
    const col = ['#bcc8d7', U.CLS.AMBER.color, U.CLS.RED.color];
    for (let pass = 0; pass < 3; pass++) {
      g.fillStyle = col[pass];
      g.beginPath();
      for (let i = 0; i < n; i++) {
        if (cls[i] !== pass) continue;
        const x = ox + (pts[2 * i] - x0) * sc, y = oy + (pts[2 * i + 1] - y0) * sc;
        const rr = pass === 2 ? r * 1.55 : pass === 1 ? r * 1.25 : r;
        g.moveTo(x + rr, y); g.arc(x, y, rr, 0, Math.PI * 2);
      }
      g.fill();
    }
    const i = M.PILOT_INDEX, px = ox + (pts[2 * i] - x0) * sc, py = oy + (pts[2 * i + 1] - y0) * sc;
    g.strokeStyle = '#12355b'; g.lineWidth = 2;
    g.beginPath(); g.arc(px, py, Math.max(7, r * 2.8), 0, Math.PI * 2); g.stroke();
    g.font = '600 11.5px Inter, system-ui, sans-serif'; g.textBaseline = 'middle';
    const rightSide = px < W * 0.45;
    g.textAlign = rightSide ? 'left' : 'right';
    const name = U.NAMES.pilot, tx = rightSide ? px + Math.max(11, r * 3 + 5) : px - Math.max(11, r * 3 + 5);
    const tw = g.measureText(name).width;
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.fillRect(rightSide ? tx - 4 : tx - tw - 4, py - 8, tw + 8, 16);
    g.fillStyle = '#12355b'; g.fillText(name, tx, py);
    g.textAlign = 'left';
  }

  function presetCounts() {
    const P = state.P;
    const key = JSON.stringify(Object.assign({}, P, { scenario: '' }));
    if (cache.key === key) return cache.data;
    const out = {};
    D.scenarios.forEach(s => {
      const Q = Object.assign({}, P, { scenario: s.id, storm: P.storm });
      const sc = M.screen(Q);
      let red = 0, amber = 0;
      for (let i = 0; i < M.NC; i++) { if (sc.cls[i] === 2) red++; else if (sc.cls[i] === 1) amber++; }
      const t = M.triage(Q);
      out[s.id] = { red, amber, pRed: t.filter(r => r.cls === 'RED').length };
    });
    cache = { key, data: out };
    return out;
  }

  function renderPatternHighlights() {
    const box = $('#ov-pattern-grid');
    const pat = D.pattern;
    if (!box || !pat || !pat.calibration) return;
    const cal = pat.calibration, meta = pat.meta, tp = pat.terrains;
    const rainMax = pat.weather_response.rain72_curve[pat.weather_response.rain72_curve.length - 1];
    const antMax = pat.weather_response.ant14_curve[pat.weather_response.ant14_curve.length - 1];
    const burned = tp.burned_area, mine = tp.mine, road = tp.above_road, nat = tp.natural_slope;
    const cards = [
      {
        ic: 'rain',
        stat: rainMax.relative_risk.toFixed(1) + '×',
        title: 'Extreme 72 h rain lift',
        body: 'In ' + fmt.int(meta.weather_matched_events) + ' weather-matched landslides across ' + fmt.int(meta.weather_station_days) +
          ' station-days, ≥260 mm/72 h raises daily landslide rate to ' + rainMax.relative_risk.toFixed(1) + '× baseline (median trigger ' + cal.rain_median_mm + ' mm; full trigger ' + cal.rain_full_mm + ' mm).',
      },
      {
        ic: 'drop',
        stat: antMax.relative_risk.toFixed(1) + '×',
        title: '14-day wet ground & drought',
        body: 'Saturated ground (≥180 mm in prior 14 d) lifts landslide rate to ' + antMax.relative_risk.toFixed(1) + '× baseline; storms after ≥' +
          cal.drought_days + ' dry days show ' + cal.drought_storm_rr.toFixed(1) + '× lift.',
      },
      {
        ic: 'activity',
        stat: Math.round(burned.category_probs.debris_flow * 100) + '%',
        title: 'Terrain shifts failure type',
        body: 'Burned slopes react with debris flows (' + Math.round(burned.category_probs.debris_flow * 100) + '%), bluffs with rockfalls (' +
          Math.round(tp.bluff.category_probs.rock_fall * 100) + '%), riverbanks with collapses (' + Math.round(tp.above_river.category_probs.riverbank_collapse * 100) + '%), and freeze-thaw lifts rockfalls ' + cal.freeze_thaw_rock_rr + '×.',
      },
      {
        ic: 'alert',
        stat: Math.round(mine.fatal_rate * 100) + '%',
        title: 'Consequence varies by setting',
        body: 'Mine slopes (' + Math.round(mine.fatal_rate * 100) + '% fatal, ' + Math.round(mine.human_geo_share * 100) + '% human/geological) and natural slopes (' +
          Math.round(nat.fatal_rate * 100) + '% fatal, ' + fmt.int(nat.total_fatalities) + ' deaths) pose far higher lethality than road cuts (' + Math.round(road.fatal_rate * 100) + '% fatal, ' + fmt.int(road.n) + ' events).',
      },
    ];
    box.innerHTML = cards.map(c =>
      '<div class="card pat-card"><div class="pat-top"><span class="pillar-ic">' + icon(c.ic) + '</span><b class="pat-stat">' + esc(c.stat) + '</b></div>' +
      '<h3>' + esc(c.title) + '</h3><p>' + esc(c.body) + '</p></div>'
    ).join('');
  }

  function caseBrief() {
    const b = (D.case || {}).brief;
    if (!b) return;
    let h = '<div class="case-brief card"><div class="cb-head"><p class="eyebrow">' + esc(D.case.name) + (D.case.country ? ' · ' + esc(D.case.country) : '') + '</p>' +
      '<h2>' + esc(b.title) + '</h2><p class="lead">' + esc(b.lead) + '</p></div><div class="cb-grid">';
    if (b.facts) h += '<div><h3>' + icon('info') + 'The real dataset</h3><ul class="cb-list">' + b.facts.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div>';
    if (b.adds) h += '<div><h3>' + icon('check') + 'What the predictive model adds</h3><ul class="cb-list cb-adds">' + b.adds.map(x => '<li><b>' + esc(x[0]) + '.</b> ' + esc(x[1]) + '</li>').join('') + '</ul></div>';
    h += '</div>';
    if (b.caution) h += '<p class="cb-caution">' + icon('alert') + '<span>' + esc(b.caution) + '</span></p>';
    if (b.sources) h += '<p class="cb-sources">Sources: ' + b.sources.map(x => '<a href="' + esc(x[1]) + '" target="_blank" rel="noopener">' + esc(x[0]) + '</a>').join(' · ') + '</p>';
    h += '</div>';
    $('#ov-case').innerHTML = h;
    $('#ov-case-wrap').hidden = false;
  }

  function init() {
    if (built) return;
    built = true;
    $('#ov-n-cells').textContent = fmt.int(M.NC);
    $('#ov-n-assets').textContent = fmt.int(D.assets.length);
    $('#ov-lead-region').textContent = IS_GLOBAL ? 'active global and European landslide corridors' : ('the ' + U.NAMES.region);
    $('#ov-n-region').textContent = IS_GLOBAL ? 'global landslide corridors' : ('the ' + U.NAMES.region);
    $('#ov-n-pilot').textContent = U.NAMES.pilot;
    if (D.pattern && D.pattern.meta) {
      const evEl = $('#ov-n-events');
      if (evEl) evEl.textContent = fmt.int(D.pattern.meta.catalog_events);
    }
    $('#ov-lead-move').hidden = !(D.compartments || []).length;
    caseBrief();
    renderPatternHighlights();
    $('#ov-scen-cards').addEventListener('click', e => {
      const b = e.target.closest('[data-s]');
      if (!b) return;
      const sid = b.dataset.s;
      if (sid === 'custom') {
        U.setMode('whatif', 'custom');
        location.hash = '#/map';
        LST.app.goEurope();
      } else {
        const kind = (U.SCEN[sid] && U.SCEN[sid].kind) || 'forecast';
        U.setMode(kind, sid);
      }
    });
    $('#ov-dots').addEventListener('click', () => { location.hash = '#/map'; });
    $('#ov-dots').style.cursor = 'pointer';
    window.addEventListener('resize', () => { proj = null; if (LST.app.current() === 'overview') drawDots(); });
  }

  function render() {
    const e = R.europe, P = state.P;
    const mb = U.modeBadge(P);
    const eb = $('#ov-mode-eyebrow');
    if (eb) eb.innerHTML = '<span class="mode-tag ' + mb.cls + '">' + mb.tag + '</span>';
    $('#ov-scen-title').textContent = U.scenarioLine(P);
    $('#ov-kpis').innerHTML =
      '<div class="kpi kpi-red"><div class="kpi-label"><span class="chipdot">3</span>Act now</div><div class="kpi-value">' + e.red + '</div><div class="kpi-sub">cells · ' + fmt.people(e.pRed) + ' people</div></div>' +
      '<div class="kpi kpi-amber"><div class="kpi-label"><span class="chipdot">2</span>Inspect</div><div class="kpi-value">' + e.amber + '</div><div class="kpi-sub">cells · ' + fmt.people(e.pAmber) + ' people</div></div>' +
      '<div class="kpi kpi-plain"><div class="kpi-label"><span class="chipdot">' + icon('mountain') + '</span>' + esc(U.NAMES.pilot) + '</div><div class="kpi-value">' + R.pilot.red + '<span style="font-size:15px;color:var(--ink-3);font-weight:600"> / ' + D.assets.length + '</span></div><div class="kpi-sub">assets to act on now</div></div>';
    $('#ov-dots-legend').innerHTML = U.badge('RED', { small: true }) + U.badge('AMBER', { small: true });
    const counts = presetCounts();
    const cards = D.scenarios.map(s => {
      const c = counts[s.id], sc = U.SCEN[s.id], on = P.mode === sc.kind && P.scenario === s.id;
      const kTag = sc.kind === 'forecast' ? '<span class="mode-tag mb-forecast">Live forecast</span>' : '<span class="mode-tag mb-history">Historical replay</span>';
      return '<button class="scen-card' + (on ? ' on' : '') + '" type="button" data-s="' + s.id + '" aria-pressed="' + on + '">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><span class="sc-ic">' + icon(sc.icon) + '</span>' + kTag + '</div><h3>' + esc(sc.label) + '</h3>' + (sc.date ? '<p class="sc-date">' + fmt.date(sc.date) + '</p>' : '') + '<p>' + esc(sc.desc) + '</p>' +
        '<div class="sc-stats">' + (c.red ? '<span class="lvl lvl-red lvl-sm"><b>3</b>' + c.red + ' cells</span>' : '') + (c.amber ? '<span class="lvl lvl-amber lvl-sm"><b>2</b>' + c.amber + ' cells</span>' : '') +
        (!c.red && !c.amber ? '<span class="lvl lvl-green lvl-sm"><b>1</b>all calm</span>' : '') + '</div>' + (on ? '<span class="sc-on">' + icon('check') + ' Showing now</span>' : '') + '</button>';
    });
    const on = P.mode === 'whatif';
    cards.push('<button class="scen-card' + (on ? ' on' : '') + '" type="button" data-s="custom" aria-pressed="' + on + '"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><span class="sc-ic">' + icon('target') + '</span><span class="mode-tag mb-whatif">What-If sim</span></div><h3>What-If stress test</h3>' +
      '<p>Drag a custom storm anywhere on the map, test +1.5/+3 °C rainfall, soil wetness, earthquakes, or wildfire burn scars.</p><div class="sc-stats"><span class="tag">' + icon('map') + 'opens simulator</span></div>' + (on ? '<span class="sc-on">' + icon('check') + ' Showing now</span>' : '') + '</button>');
    $('#ov-scen-cards').innerHTML = cards.join('');
    drawDots();
  }

  LST.pages = LST.pages || {};
  LST.pages.overview = { init, render };
})();
