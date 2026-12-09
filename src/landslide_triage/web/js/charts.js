/* SVG charts: empirical weather-response curves, 7-day forecast sparklines, hazard curves, risk matrix. */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui;
  const GROUND = ['#d8a171', '#be844f', '#a16933', '#854f15', '#492702'];

  function frame(el, h, m) {
    const w = Math.max(320, el.clientWidth || 640);
    return { w, h, m, iw: w - m.l - m.r, ih: h - m.t - m.b };
  }
  function tipFor(el) {
    let t = el.querySelector('.chart-tip');
    if (!t) { t = document.createElement('div'); t.className = 'chart-tip'; el.appendChild(t); }
    return t;
  }
  function placeTip(el, t, x, y) {
    t.style.display = 'block';
    const w = t.offsetWidth, cw = el.clientWidth;
    t.style.left = Math.min(cw - w - 4, Math.max(4, x + 14)) + 'px';
    t.style.top = Math.max(0, y - 10) + 'px';
  }

  // ---- 1. Empirical Relative Risk curve inferred from NASA GLC x NASA POWER ----
  function empiricalResponseChart(el, pat, mode) {
    if (!pat || !pat.weather_response) return;
    const rows = mode === 'ant14' ? pat.weather_response.ant14_curve : pat.weather_response.rain72_curve;
    const F = frame(el, 300, { l: 54, r: 22, t: 20, b: 48 });
    const maxRR = Math.max(4, ...rows.map(r => r.relative_risk)) * 1.12;
    const bw = F.iw / rows.length;
    const Y = v => F.m.t + (1 - v / maxRR) * F.ih;
    let s = '<svg viewBox="0 0 ' + F.w + ' ' + F.h + '" role="img" aria-label="Empirical landslide relative risk by rainfall">';
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(f * maxRR * 10) / 10);
    s += '<g class="grid">' + ticks.map(v => '<line x1="' + F.m.l + '" x2="' + (F.m.l + F.iw) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/>').join('') + '</g>';
    // 1.0x baseline reference line (label right-aligned above low bins or top-left? Right side is clear above short/tall bars!)
    if (1.0 < maxRR) {
      s += '<line x1="' + F.m.l + '" x2="' + (F.m.l + F.iw) + '" y1="' + Y(1) + '" y2="' + Y(1) + '" stroke="#48566a" stroke-dasharray="4 3" stroke-width="1.2"/>' +
        '<text class="lbl" x="' + (F.m.l + 4) + '" y="' + (F.m.t + 10) + '" fill="#48566a">dashed line = 1.0× baseline daily rate</text>';
    }
    rows.forEach((r, i) => {
      const x = F.m.l + i * bw + bw * 0.14;
      const w = bw * 0.72;
      const y = Y(r.relative_risk);
      const h = Math.max(2, Y(0) - y);
      const col = r.relative_risk >= 10 ? '#dc3c3d' : r.relative_risk >= 2.5 ? '#fbb315' : '#1f6feb';
      s += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) +
        '" rx="5" fill="' + col + '" opacity="0.88" data-i="' + i + '" style="cursor:pointer"/>';
      s += '<text class="lbl" x="' + (x + w / 2).toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle" fill="#142033">' + r.relative_risk.toFixed(1) + '×</text>';
      s += '<text class="ax" x="' + (x + w / 2).toFixed(1) + '" y="' + (Y(0) + 16).toFixed(1) + '" text-anchor="middle" font-size="11" fill="#48566a">' + r.bin + '</text>';
    });
    s += '<g class="ax">' + ticks.map(v => '<text x="' + (F.m.l - 8) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v.toFixed(0) + '×</text>').join('') +
      '<line x1="' + F.m.l + '" x2="' + (F.m.l + F.iw) + '" y1="' + Y(0) + '" y2="' + Y(0) + '"/></g>';
    s += '<text class="axt" x="' + (F.m.l + F.iw / 2) + '" y="' + (F.h - 6) + '" text-anchor="middle">' +
      (mode === 'ant14' ? 'Prior 14-day antecedent rainfall (mm)' : '72-hour cumulative rainfall (mm)') + '</text>';
    s += '<text class="axt" transform="translate(14 ' + (F.m.t + F.ih / 2) + ') rotate(-90)" text-anchor="middle">Relative landslide risk (× baseline)</text></svg>';
    el.innerHTML = s;
    const svg = el.querySelector('svg'), tip = tipFor(el);
    svg.querySelectorAll('rect[data-i]').forEach(rect => {
      rect.addEventListener('mouseenter', ev => {
        const r = rows[+rect.dataset.i], box = svg.getBoundingClientRect();
        rect.setAttribute('opacity', '1');
        tip.innerHTML = '<b>' + r.bin + ' mm</b><br>Relative risk: <b>' + r.relative_risk.toFixed(2) + '× baseline</b><br>' +
          U.fmt.int(r.events) + ' landslides across ' + U.fmt.int(r.baseline_days) + ' station-days<br>' +
          'Rate: ' + r.rate_per_10k.toFixed(1) + ' per 10,000 days';
        placeTip(el, tip, ev.clientX - box.left, ev.clientY - box.top);
      });
      rect.addEventListener('mouseleave', () => { rect.setAttribute('opacity', '0.88'); tip.style.display = 'none'; });
    });
  }

  // ---- 2. Compact inline 7-day forecast trajectory SVG --------------------
  function forecastSparkline(dailyPreds) {
    if (!dailyPreds || !dailyPreds.length) return '';
    const W = 310, H = 96, ml = 28, mr = 10, mt = 14, mb = 22;
    const iw = W - ml - mr, ih = H - mt - mb;
    const n = dailyPreds.length;
    const maxRain = Math.max(40, ...dailyPreds.map(d => d.rain_mm));
    const bw = iw / n;
    const yH = h => mt + (1 - Math.min(1, h)) * ih;
    const yR = r => mt + (1 - Math.min(1, r / maxRain)) * ih;

    let s = '<svg class="fc-spark" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="7-day forecast rainfall and predicted landslide hazard">';
    // Level guide lines
    s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + yH(0.65) + '" y2="' + yH(0.65) + '" stroke="#dc3c3d" stroke-opacity=".35" stroke-dasharray="3 2"/>';
    s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + yH(0.45) + '" y2="' + yH(0.45) + '" stroke="#fbb315" stroke-opacity=".45" stroke-dasharray="3 2"/>';
    // Daily rainfall bars
    dailyPreds.forEach((d, i) => {
      const x = ml + i * bw + bw * 0.2;
      const w = bw * 0.6;
      const y = yR(d.rain_mm);
      const h = Math.max(1, mt + ih - y);
      s += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2.5" fill="#9dc8f7" opacity=".75"><title>' +
        U.esc(d.date + ': ' + d.rain_mm + ' mm/24h (' + d.rain_72h_mm + ' mm/72h), hazard ' + d.hazard.toFixed(2)) + '</title></rect>';
      const dayLbl = d.date.slice(5);
      s += '<text x="' + (ml + (i + 0.5) * bw).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="9.5" fill="#6f7b8c">' + dayLbl + '</text>';
    });
    // Predicted hazard polyline
    let path = '';
    dailyPreds.forEach((d, i) => {
      const cx = ml + (i + 0.5) * bw, cy = yH(d.hazard);
      path += (i ? 'L' : 'M') + cx.toFixed(1) + ' ' + cy.toFixed(1);
    });
    s += '<path d="' + path + '" fill="none" stroke="#12355b" stroke-width="2" stroke-linejoin="round"/>';
    dailyPreds.forEach((d, i) => {
      const cx = ml + (i + 0.5) * bw, cy = yH(d.hazard);
      const col = U.CLS[d.cls] ? U.CLS[d.cls].color : '#0aac23';
      s += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.6" fill="' + col + '" stroke="#fff" stroke-width="1.3"><title>' +
        U.esc(d.date + ': hazard ' + d.hazard.toFixed(2) + ' (' + d.cls + '), rain ' + d.rain_mm + ' mm/d, 72h ' + d.rain_72h_mm + ' mm') + '</title></circle>';
    });
    s += '<text x="2" y="' + (mt + 5) + '" font-size="9" fill="#6f7b8c">1.0</text>';
    s += '<text x="2" y="' + (mt + ih) + '" font-size="9" fill="#6f7b8c">0</text>';
    s += '</svg>';
    return s;
  }

  // ---- 3. Hazard by rain, one line per ground class -----------------------
  function hazardCurves(el, P, wetGround, drought) {
    const F = frame(el, 320, { l: 46, r: 74, t: 16, b: 42 });
    const xMax = 260, X = v => F.m.l + v / xMax * F.iw, Y = v => F.m.t + (1 - v) * F.ih;
    const dry = drought ? Math.max(P.droughtDays, 30) : 4;
    const ant14 = wetGround ? 150 : 20;
    let s = '<svg viewBox="0 0 ' + F.w + ' ' + F.h + '" role="img" aria-label="Hazard by 72-hour rain for ground classes 1 to 5">';
    s += '<rect x="' + F.m.l + '" y="' + Y(1) + '" width="' + F.iw + '" height="' + (Y(P.redHazard) - Y(1)) + '" fill="#fdeded"/>';
    s += '<rect x="' + F.m.l + '" y="' + Y(P.redHazard) + '" width="' + F.iw + '" height="' + (Y(P.amberHazard) - Y(P.redHazard)) + '" fill="#fff5d9"/>';
    s += '<g class="grid">' + [0, 0.25, 0.5, 0.75, 1].map(v => '<line x1="' + F.m.l + '" x2="' + (F.m.l + F.iw) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/>').join('') + '</g>';
    s += '<g class="ax">' + [0, 0.25, 0.5, 0.75, 1].map(v => '<text x="' + (F.m.l - 8) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v.toFixed(2) + '</text>').join('') +
      [0, 50, 100, 150, 200, 250].map(v => '<text x="' + X(v) + '" y="' + (F.m.t + F.ih + 17) + '" text-anchor="middle">' + v + '</text>').join('') +
      '<line x1="' + F.m.l + '" x2="' + (F.m.l + F.iw) + '" y1="' + Y(0) + '" y2="' + Y(0) + '"/></g>';
    s += '<text class="axt" x="' + (F.m.l + F.iw / 2) + '" y="' + (F.h - 4) + '" text-anchor="middle">Rain in 72 hours (mm)</text>';
    s += '<text class="axt" transform="translate(12 ' + (F.m.t + F.ih / 2) + ') rotate(-90)" text-anchor="middle">Hazard</text>';
    const thr = (v, col, label) => '<line x1="' + F.m.l + '" x2="' + (F.m.l + F.iw) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="' + col + '" stroke-width="1.5" stroke-dasharray="5 4"/>' +
      '<text class="lbl" x="' + (F.m.l + 6) + '" y="' + (Y(v) - 5) + '" fill="' + col + '">' + label + '</text>';
    s += thr(P.redHazard, '#a3191b', 'Act now from ' + P.redHazard.toFixed(2)) + thr(P.amberHazard, '#7a4d00', 'Inspect from ' + P.amberHazard.toFixed(2));
    s += '<line x1="' + X(P.rainThreshold) + '" x2="' + X(P.rainThreshold) + '" y1="' + Y(1) + '" y2="' + Y(0) + '" stroke="#48566a" stroke-width="1.2" stroke-dasharray="3 3"/>' +
      '<text class="lbl" x="' + (X(P.rainThreshold) + 5) + '" y="' + (Y(0) - 8) + '" fill="#48566a">inferred full trigger ' + P.rainThreshold + ' mm</text>';
    const ends = [];
    for (let c = 1; c <= 5; c++) {
      let d = '';
      for (let r = 0; r <= xMax; r += 2) {
        const hz = M.zoneHazard(c, r, dry, P, { ant14, terrain: 'natural_slope' });
        d += (r ? 'L' : 'M') + X(r).toFixed(1) + ' ' + Y(hz).toFixed(1);
      }
      s += '<path d="' + d + '" fill="none" stroke="' + GROUND[c - 1] + '" stroke-width="2" stroke-linejoin="round"/>';
      ends.push({ c, y: Y(M.zoneHazard(c, xMax, dry, P, { ant14, terrain: 'natural_slope' })) });
    }
    ends.sort((a, b) => a.y - b.y);
    for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 13) ends[k].y = ends[k - 1].y + 13;
    ends.forEach(e => { s += '<text class="lbl" x="' + (F.m.l + F.iw + 6) + '" y="' + (e.y + 4) + '" fill="#48566a">class ' + e.c + '</text>'; });
    s += '<line class="xh" x1="0" x2="0" y1="' + Y(1) + '" y2="' + Y(0) + '" stroke="#142033" stroke-width="1" visibility="hidden"/>';
    s += '<rect class="hit" x="' + F.m.l + '" y="' + F.m.t + '" width="' + F.iw + '" height="' + F.ih + '" fill="transparent"/></svg>';
    el.innerHTML = s;
    const svg = el.querySelector('svg'), xh = svg.querySelector('.xh'), tip = tipFor(el);
    const hit = svg.querySelector('.hit');
    hit.addEventListener('mousemove', ev => {
      const box = svg.getBoundingClientRect(), k = F.w / box.width;
      const px = (ev.clientX - box.left) * k;
      const rain = Math.max(0, Math.min(xMax, Math.round((px - F.m.l) / F.iw * xMax)));
      xh.setAttribute('x1', X(rain)); xh.setAttribute('x2', X(rain)); xh.setAttribute('visibility', 'visible');
      let h = '<b>' + rain + ' mm in 72 h</b>' + (wetGround ? ' · 150 mm wet ground' : '') + (drought ? ' · after drought' : '');
      for (let c = 5; c >= 1; c--) {
        const hz = M.zoneHazard(c, rain, dry, P, { ant14, terrain: 'natural_slope' });
        const lv = hz >= P.redHazard ? 'RED' : hz >= P.amberHazard ? 'AMBER' : 'GREEN';
        h += '<div style="display:flex;gap:8px;align-items:center;margin-top:3px"><i style="width:12px;height:3px;border-radius:2px;background:' + GROUND[c - 1] + '"></i>class ' + c +
          '<b style="margin-left:auto">' + hz.toFixed(2) + '</b>' + (lv !== 'GREEN' ? U.badge(lv, { small: true }) : '') + '</div>';
      }
      tip.innerHTML = h;
      placeTip(el, tip, X(rain) / k, (ev.clientY - box.top));
    });
    hit.addEventListener('mouseleave', () => { xh.setAttribute('visibility', 'hidden'); tip.style.display = 'none'; });
  }

  // ---- 4. Asset hazard vs risk matrix -------------------------------------
  function riskMatrix(el, results, P, label) {
    const F = frame(el, 360, { l: 48, r: 20, t: 14, b: 44 });
    const X = v => F.m.l + v * F.iw, Y = v => F.m.t + (1 - v) * F.ih;
    let s = '<svg viewBox="0 0 ' + F.w + ' ' + F.h + '" role="img" aria-label="Assets by hazard and risk, with the areas of the three levels">';
    s += '<rect x="' + X(0) + '" y="' + Y(1) + '" width="' + F.iw + '" height="' + F.ih + '" fill="#e6f6e9"/>';
    s += '<rect x="' + X(P.amberHazard) + '" y="' + Y(1) + '" width="' + (X(1) - X(P.amberHazard)) + '" height="' + F.ih + '" fill="#fff5d9"/>';
    s += '<rect x="' + X(0) + '" y="' + Y(1) + '" width="' + F.iw + '" height="' + (Y(P.amberRisk) - Y(1)) + '" fill="#fff5d9"/>';
    s += '<rect x="' + X(P.redHazard) + '" y="' + Y(1) + '" width="' + (X(1) - X(P.redHazard)) + '" height="' + (Y(P.redRisk) - Y(1)) + '" fill="#fdeded"/>';
    s += '<g class="grid">' + [0.25, 0.5, 0.75].map(v => '<line x1="' + X(v) + '" x2="' + X(v) + '" y1="' + Y(0) + '" y2="' + Y(1) + '" stroke-opacity=".6"/><line x1="' + X(0) + '" x2="' + X(1) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke-opacity=".6"/>').join('') + '</g>';
    s += '<line x1="' + X(0) + '" y1="' + Y(0) + '" x2="' + X(1) + '" y2="' + Y(1) + '" stroke="#9aa7b8" stroke-dasharray="4 4"/>';
    s += '<text class="lbl" x="' + (X(0.56)) + '" y="' + (Y(0.6) - 6) + '" fill="#6f7b8c" transform="rotate(-' + (Math.atan(F.ih / F.iw) * 180 / Math.PI).toFixed(1) + ' ' + X(0.56) + ' ' + (Y(0.6) - 6) + ')">risk = hazard (full exposure)</text>';
    s += '<text class="lbl" x="' + (X(1) - 6) + '" y="' + (Y(1) + 16) + '" text-anchor="end" fill="#a3191b">3 · Act now</text>';
    s += '<text class="lbl" x="' + (X(P.amberHazard) + 6) + '" y="' + (Y(0) - 8) + '" fill="#7a4d00">2 · Inspect</text>';
    s += '<text class="lbl" x="' + (X(0) + 6) + '" y="' + (Y(0) - 8) + '" fill="#0b6a1c">1 · Monitor</text>';
    s += '<g class="ax">' + [0, 0.25, 0.5, 0.75, 1].map(v => '<text x="' + X(v) + '" y="' + (Y(0) + 17) + '" text-anchor="middle">' + v.toFixed(2) + '</text><text x="' + (X(0) - 8) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v.toFixed(2) + '</text>').join('') +
      '<line x1="' + X(0) + '" x2="' + X(1) + '" y1="' + Y(0) + '" y2="' + Y(0) + '"/></g>';
    s += '<text class="axt" x="' + (F.m.l + F.iw / 2) + '" y="' + (F.h - 4) + '" text-anchor="middle">Hazard</text>';
    s += '<text class="axt" transform="translate(12 ' + (F.m.t + F.ih / 2) + ') rotate(-90)" text-anchor="middle">Risk = hazard × exposure</text>';
    const pts = results.map(r => ({ r, x: X(r.hazard), y: Y(r.risk), c: label ? label(r) : r.cls }));
    pts.forEach((p, i) => {
      s += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="6.5" fill="' + U.CLS[p.c].color + '" stroke="#fff" stroke-width="2" data-i="' + i + '"/>';
    });
    const placed = [];
    pts.filter(p => p.c === 'RED').sort((a, b) => a.y - b.y).forEach(p => {
      const ly = p.y + 4;
      if (placed.some(q => Math.abs(q - ly) < 13)) return;
      placed.push(ly);
      const left = p.x > F.m.l + F.iw * 0.72;
      s += '<text class="lbl" x="' + (p.x + (left ? -10 : 10)) + '" y="' + ly + '" text-anchor="' + (left ? 'end' : 'start') + '" fill="#142033">' + U.esc(p.r.asset.name.replace(/, segment (\d)/, ' $1')) + '</text>';
    });
    s += '</svg>';
    el.innerHTML = s;
    const tip = tipFor(el), svg = el.querySelector('svg');
    svg.querySelectorAll('circle[data-i]').forEach(c => {
      c.style.cursor = 'pointer';
      c.addEventListener('mouseenter', () => {
        const p = pts[+c.dataset.i], box = svg.getBoundingClientRect(), k = box.width / F.w;
        c.setAttribute('r', '8.5');
        const pred = p.r.prediction ? '<br>Predicted: <b>' + U.esc(p.r.prediction.top_category_label) + '</b> (' + U.esc(p.r.prediction.top_size_label) + ')' : '';
        tip.innerHTML = '<b>' + U.esc(p.r.asset.name) + '</b><div style="margin:4px 0">' + U.badge(p.c, { small: true }) + '</div>hazard <b>' + p.r.hazard.toFixed(2) + '</b> · risk <b>' + p.r.risk.toFixed(2) + '</b>' + pred;
        placeTip(el, tip, p.x * k, p.y * k);
      });
      c.addEventListener('mouseleave', () => { c.setAttribute('r', '6.5'); tip.style.display = 'none'; });
    });
  }

  LST.charts = { empiricalResponseChart, forecastSparkline, hazardCurves, riskMatrix, GROUND };
})();
