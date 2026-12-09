/* Assets & actions page: triage table with predicted failure types and budget planner. */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui, D = window.LST_DATA;
  const { state, R, icon, esc, fmt } = U;
  const $ = U.$;
  let built = false;
  const view = { cls: 'all', type: 'all', q: '', sort: 'level', dir: 1, open: new Set() };
  const TYPES = [['all', 'All types'], ['road_segment', 'Roads'], ['bridge', 'Bridges'], ['railway_segment', 'Railway'], ['settlement', 'Settlements'], ['building', 'Buildings']];
  const isBlast = p => p.category === 'excavation';
  const LEVEL_ORDER = { RED: 0, AMBER: 1, GREEN: 2 };

  const full = a => LST.pages.map.fullAccess(a);

  function drivers(r) {
    const tags = [];
    if (r.prediction) {
      tags.push(r.prediction.top_category_label + ' (' + Math.round(r.prediction.category_probs[r.prediction.top_category] * 100) + '%)');
      tags.push(r.prediction.active_cause_label);
    }
    if (r.movement) tags.push(r.movement.name + ': ' + (r.movement.stage || r.movement.class_name));
    tags.push(Math.round(r.rain) + ' mm/72 h');
    if (r.ant14 >= 60) tags.push(Math.round(r.ant14) + ' mm wet');
    if (r.drought) tags.push(Math.round(r.dry) + ' dry d');
    const n = r.evidence.filter(ev => ev.kind === 'landslide').length;
    if (n) tags.push(n + ' past slide' + (n > 1 ? 's' : ''));
    return tags;
  }

  function rows() {
    let list = R.triage.filter(r => U.visibleAsset(r.asset));
    if (view.cls !== 'all') list = list.filter(r => U.shownClass(r.id) === view.cls);
    if (view.type !== 'all') list = list.filter(r => r.asset.type === view.type);
    if (view.q) { const q = view.q.toLowerCase(); list = list.filter(r => r.asset.name.toLowerCase().includes(q) || r.id.toLowerCase() === q); }
    const key = view.sort, d = view.dir;
    const val = r => key === 'level' ? LEVEL_ORDER[U.shownClass(r.id)] * 10 - r.risk : key === 'name' ? r.asset.name : r[key];
    list = list.slice().sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * d;
    });
    return list;
  }

  function kpis() {
    const t = R.triage.filter(r => U.visibleAsset(r.asset)), cnt = c => t.filter(r => U.shownClass(r.id) === c).length;
    const people = t.filter(r => U.shownClass(r.id) !== 'GREEN').reduce((s, r) => s + r.asset.population, 0);
    const after = state.showAfter ? ' · after the plan' : '';
    $('#as-kpis').innerHTML =
      '<div class="kpi kpi-red"><div class="kpi-label"><span class="chipdot">3</span>Act now' + after + '</div><div class="kpi-value">' + cnt('RED') + '</div><div class="kpi-sub">close, evacuate or secure</div></div>' +
      '<div class="kpi kpi-amber"><div class="kpi-label"><span class="chipdot">2</span>Inspect' + after + '</div><div class="kpi-value">' + cnt('AMBER') + '</div><div class="kpi-sub">within 48 hours</div></div>' +
      '<div class="kpi kpi-green"><div class="kpi-label"><span class="chipdot">1</span>Monitor</div><div class="kpi-value">' + cnt('GREEN') + '</div><div class="kpi-sub">routine</div></div>' +
      '<div class="kpi kpi-plain"><div class="kpi-label"><span class="chipdot">' + icon('users') + '</span>People affected</div><div class="kpi-value">' + fmt.int(people) + '</div><div class="kpi-sub">in places at level 2 or 3</div></div>';
  }

  function toolbar() {
    const t = R.triage.filter(r => U.visibleAsset(r.asset)), cnt = c => c === 'all' ? t.length : t.filter(r => U.shownClass(r.id) === c).length;
    const cls = [['all', 'All'], ['RED', 'Act now'], ['AMBER', 'Inspect'], ['GREEN', 'Monitor']];
    const types = TYPES.filter(x => x[0] === 'all' || t.some(r => r.asset.type === x[0]));
    $('#as-toolbar').innerHTML =
      '<div class="chips" role="group" aria-label="Filter by level">' + cls.map(c => '<button type="button" class="chip' + (view.cls === c[0] ? ' on' : '') + '" data-cls="' + c[0] + '">' +
        (c[0] !== 'all' ? '<span class="cdot" style="background:' + U.CLS[c[0]].color + '"></span>' : '') + c[1] + ' <span class="n">' + cnt(c[0]) + '</span></button>').join('') + '</div>' +
      '<select id="as-type" aria-label="Filter by type">' + types.map(x => '<option value="' + x[0] + '"' + (view.type === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select>' +
      '<div class="search">' + icon('search') + '<input type="search" id="as-q" placeholder="Search assets" value="' + esc(view.q) + '" aria-label="Search assets"></div>';
  }

  function th(key, label, cls) {
    const on = view.sort === key;
    return '<th class="' + (cls || '') + '"><button type="button" data-sort="' + key + '" aria-sort="' + (on ? (view.dir > 0 ? 'ascending' : 'descending') : 'none') + '">' + label +
      (on ? icon('chevronDown', '') : '') + '</button></th>';
  }

  function drawer(r) {
    const a = r.asset;
    if (!full(a)) return '<tr class="drawer"><td colspan="8"><div class="citizen-msg c-' + U.shownClass(r.id).toLowerCase() + '" style="margin-top:12px">' + esc(M.citizenMessage(a.type, U.shownClass(r.id))) + '</div><p class="p-note">The transport operator sees settlements and buildings by level only.</p></td></tr>';
    const mp = LST.pages.map;
    return '<tr class="drawer"><td colspan="8">' +
      (r.prediction ? mp.predictionBlock(r.prediction, null, { rain: r.rain, ant14: r.ant14, hazard: r.hazard }) : '') +
      '<div class="drawer-grid">' +
      '<div><h4>Why</h4><ul class="reasons">' + r.reasons.filter(x => U.canSeeInspections() || !/^Operator inspection/.test(x)).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
      '<p class="p-note" style="margin-top:10px">Exposure ' + r.exposure.toFixed(2) + ' · confidence ' + fmt.pct(r.confidence) + ' · zone ' + r.zone + '</p></div>' +
      '<div>' + mp.actionsHtml(r) + '</div>' +
      '<div><h4>Evidence</h4>' + mp.evidenceList(r) + '</div></div>' +
      '<div style="margin-top:12px"><button class="btn btn-sm" type="button" data-show="' + r.id + '">' + icon('map') + 'Show on the map</button></div></td></tr>';
  }

  function table() {
    const list = rows();
    if (U.isCitizen()) {
      $('#as-table').innerHTML = list.length ? '<div class="board">' + list.map(r => {
        const c = U.shownClass(r.id), a = r.asset;
        return '<div class="board-card"><span class="li-ic c-' + c.toLowerCase() + '">' + icon(U.assetIcon(a)) + '</span><div><h4>' + esc(a.name) + '</h4>' + U.badge(c, { small: true }) +
          '<p>' + esc(M.citizenMessage(a.type, c)) + '</p></div></div>';
      }).join('') + '</div>' : '<div class="empty">Nothing matches these filters.</div>';
      return;
    }
    let h = '<table class="tbl"><thead><tr>' + th('level', 'Level') + th('name', 'Asset') + th('hazard', 'Hazard', 'num') + th('risk', 'Risk', 'num') + th('confidence', 'Confidence', 'num') +
      '<th>Predicted outcome &amp; drivers</th><th>Next step</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>';
    list.forEach(r => {
      const a = r.asset, c = U.shownClass(r.id), open = view.open.has(r.id), f = full(a);
      const next = (M.immediateActions(a, { cls: c }, R.stormRain).find(x => x.allowed) || {}).name || '';
      const changed = state.showAfter && c !== r.cls ? '<div class="chg">' + icon('euro') + 'was level ' + U.CLS[r.cls].n + '</div>' : '';
      h += '<tr class="row' + (open ? ' open' : '') + '" data-id="' + r.id + '" tabindex="0" aria-expanded="' + open + '">' +
        '<td>' + U.badge(c, { small: true }) + changed + '</td>' +
        '<td><div class="asset-cell"><span class="li-ic c-' + c.toLowerCase() + '">' + icon(U.assetIcon(a)) + '</span><div><b>' + esc(a.name) + '</b><small>' + U.TYPE[a.type].label + ' · ' + esc(a.owner) + (a.population ? ' · ' + fmt.int(a.population) + ' people' : '') + '</small></div></div></td>' +
        (f ? '<td class="num">' + r.hazard.toFixed(2) + U.bar(r.hazard, 'hz') + '<div class="grade-note" title="Hazard grade, Luo et al. (2024)">' + M.hazardGrade(r.hazard).label + '</div></td><td class="num">' + r.risk.toFixed(2) + U.bar(r.risk, 'rk') + '</td><td class="num">' + LST.pages.map.confBar(r.confidence) + '</td>'
          : '<td class="num muted">–</td><td class="num muted">–</td><td class="num muted">–</td>') +
        '<td class="why">' + (f ? drivers(r).map(x => '<span class="tag" style="margin:1px 3px 1px 0">' + esc(x) + '</span>').join('') : '<span class="muted">level only</span>') + '</td>' +
        '<td>' + esc(next) + '</td><td>' + icon(open ? 'chevronDown' : 'chevron') + '</td></tr>';
      if (open) h += drawer(r);
    });
    h += '</tbody></table>';
    if (!list.length) h += '<div class="empty">Nothing matches these filters.</div>';
    $('#as-table').innerHTML = h;
  }

  function budgetMax() {
    const steps = M.K.BUDGET_STEPS;
    return steps[steps.length - 1] || 3000000;
  }

  function planner() {
    const box = $('#planner');
    if (U.isCitizen()) {
      box.innerHTML = '<h2 id="pl-title">' + icon('euro') + 'Budget planner</h2><p>The planner is for civil protection staff and transport operators. Switch "View as" in the header to see it.</p>';
      return;
    }
    const pl = R.plan, ug = R.unguarded, b = state.budget;
    const removed = pl.risk_before ? (pl.risk_before - pl.risk_after) / pl.risk_before : 0;
    const assets = M.ASSET;
    const blasts = ug.picks.filter(isBlast);
    const bmax = budgetMax(), bstep = Math.max(M.K.UNIT, Math.round(bmax / 300 / M.K.UNIT) * M.K.UNIT);
    let h = '<div class="pl-head"><div><h2 id="pl-title">' + icon('euro') + 'Budget planner</h2><p>Exact multiple-choice knapsack across guardrail-compliant measures (one main measure + one monitoring measure per asset).</p></div>' +
      '<a class="link-arrow" href="#/method/me-plan">How the planner decides' + icon('arrow') + '</a></div>' +
      '<div class="pl-grid"><div class="pl-controls">' +
      '<div class="ctl-top"><label for="pl-budget">Budget</label><span class="budget-val" id="pl-val">' + fmt.eur(b) + '</span></div>' +
      '<input type="range" id="pl-budget" min="0" max="' + bmax + '" step="' + bstep + '" value="' + b + '" style="--fill:' + (b / bmax * 100) + '%" aria-label="Budget">' +
      '<div class="ctl-scale"><span>€0</span><span>' + fmt.eur(bmax / 2) + '</span><span>' + fmt.eur(bmax) + '</span></div>' +
      (D.case && D.case.budget_note ? '<p class="p-note">' + esc(D.case.budget_note) + '</p>' : '') +
      '<div class="ba"><div class="box"><span>Act now, before</span><b>' + pl.red_before + '</b></div><span class="arrow">' + icon('arrow') + '</span><div class="box"><span>after the plan</span><b>' + pl.red_after + '</b></div></div>' +
      '<div class="risk-bar" title="Total risk kept and removed"><div class="kept" style="width:' + (100 - removed * 100).toFixed(1) + '%"></div><div class="removed" style="width:' + (removed * 100).toFixed(1) + '%"></div></div>' +
      '<div class="risk-cap"><span>Total risk ' + pl.risk_before.toFixed(2) + ' → ' + pl.risk_after.toFixed(2) + '</span><b>' + fmt.pct(removed) + ' removed</b></div>' +
      '<div style="display:grid;gap:10px;margin-top:14px">' +
      '<label class="switch"><input type="checkbox" id="pl-after"' + (state.showAfter ? ' checked' : '') + '><span></span>Show the map and table after the plan</label>' +
      '<label class="switch"><input type="checkbox" id="pl-guard"' + (state.guardrails ? ' checked' : '') + '><span></span>' + (state.guardrails ? 'Guardrails on: rules G1–G5 check every measure' : 'Guardrails off') + '</label></div>';
    if (!state.guardrails && blasts.length) {
      h += '<div class="warn">' + icon('alert') + '<div><b>Guardrails are off.</b> The optimiser now picks <b>controlled blasting / toe excavation</b> on ' + blasts.length + ' unstable slope' + (blasts.length === 1 ? '' : 's') +
        ' because it is cheap. Rule G4 blocks it everywhere.</div></div>';
    } else if (blasts.length) {
      h += '<div class="good">' + icon('shield') + '<div>Without rule G4, the optimiser would blast ' + blasts.length + ' unstable slope' + (blasts.length === 1 ? '' : 's') + ' to save money. Guardrails keep that off the list.</div></div>';
    }
    h += '</div><div class="pl-measures">';
    const byAsset = {};
    pl.picks.forEach(p => { (byAsset[p.asset_id] = byAsset[p.asset_id] || []).push(p); });
    const ids = Object.keys(byAsset);
    h += '<h3>Chosen measures <span class="muted" style="font-weight:500">· ' + fmt.eur(pl.spent) + ' of ' + fmt.eur(b) + '</span></h3>';
    const before = id => (R.byId[id] || {}).cls, after = id => pl.after[id] || before(id);
    h += ids.length ? '<ul class="pick-list">' + ids.map(id => {
      const a = assets[id], sum = byAsset[id].reduce((s, p) => s + p.cost, 0), b0 = before(id), b1 = after(id);
      return '<li class="pick' + (byAsset[id].some(isBlast) ? ' bad' : '') + '"><div class="pick-head"><span class="li-ic c-' + String(b1).toLowerCase() + '">' + icon(U.assetIcon(a)) + '</span>' +
        '<div class="pick-name"><b>' + esc(a.name) + '</b><span class="pick-lv">' + U.badge(b0, { small: true }) + (b1 !== b0 ? icon('arrow') + U.badge(b1, { small: true }) : '<small>stays</small>') + '</span></div><b class="pick-sum">' + fmt.eur(sum) + '</b></div>' +
        '<ul>' + byAsset[id].map(p => '<li' + (isBlast(p) ? ' class="bad"' : '') + '><span>' + esc(p.name) + '</span><span>' + fmt.eur(p.cost) + '</span></li>').join('') + '</ul></li>';
    }).join('') + '</ul>'
      : '<p class="muted" style="font-size:13px">No measures: ' + (b ? 'nothing at level 2 or 3 to fix.' : 'move the slider to set a budget.') + '</p>';
    h += '</div></div>';
    box.innerHTML = h;
  }

  function init() {
    if (built) return;
    built = true;
    $('#as-toolbar').addEventListener('click', e => {
      const c = e.target.closest('[data-cls]');
      if (c) { view.cls = c.dataset.cls; render(); }
    });
    $('#as-toolbar').addEventListener('change', e => {
      if (e.target.id === 'as-type') { view.type = e.target.value; render(); }
      if (e.target.id === 'as-after') U.set({ showAfter: e.target.checked }, { recompute: false });
    });
    $('#as-toolbar').addEventListener('input', e => {
      if (e.target.id === 'as-q') { view.q = e.target.value; table(); }
    });
    $('#as-table').addEventListener('click', e => {
      const s = e.target.closest('[data-sort]');
      if (s) { const k = s.dataset.sort; view.dir = view.sort === k ? -view.dir : (k === 'name' || k === 'level' ? 1 : -1); view.sort = k; table(); return; }
      const sh = e.target.closest('[data-show]');
      if (sh) { U.set({ selAsset: sh.dataset.show }, { recompute: false }); LST.app.goPilot(); return; }
      const row = e.target.closest('tr.row');
      if (row) { const id = row.dataset.id; view.open.has(id) ? view.open.delete(id) : view.open.add(id); table(); }
    });
    $('#as-table').addEventListener('keydown', e => {
      const row = e.target.closest('tr.row');
      if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); row.click(); }
    });
    $('#planner').addEventListener('input', e => {
      if (e.target.id === 'pl-budget') {
        const v = Number(e.target.value), bmax = budgetMax();
        e.target.style.setProperty('--fill', (v / bmax * 100) + '%');
        $('#pl-val').textContent = fmt.eur(v);
        U.set({ budget: v });
      }
    });
    $('#planner').addEventListener('change', e => {
      if (e.target.id === 'pl-after') U.set({ showAfter: e.target.checked }, { recompute: false });
      if (e.target.id === 'pl-guard') U.set({ guardrails: e.target.checked });
    });
    $('#as-to-map').addEventListener('click', e => { e.preventDefault(); LST.app.goPilot(); });
    const ab = $('#as-bulletin');
    if (ab) ab.addEventListener('click', () => {
      if (LST.pages.map && LST.pages.map.showBulletin) LST.pages.map.showBulletin();
    });
  }

  function render() {
    const ab = $('#as-bulletin');
    if (ab) ab.hidden = !state.blackout;
    const eb = $('#as-eyebrow');
    if (eb) {
      const mb = U.modeBadge(state.P);
      eb.innerHTML = '<span class="mode-tag ' + mb.cls + '">' + mb.tag + '</span> · Level 2 · ' + esc(D.pilot.name) + ' · ' + esc(U.scenarioLine(state.P));
    }
    kpis();
    const q = document.activeElement && document.activeElement.id === 'as-q';
    toolbar();
    if (q) { const el = $('#as-q'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    table();
    const active = document.activeElement && document.activeElement.id === 'pl-budget';
    if (!active) planner();
    else {
      const keep = $('#pl-budget');
      planner();
      const fresh = $('#pl-budget');
      fresh.replaceWith(keep);
      keep.focus();
    }
  }

  LST.pages = LST.pages || {};
  LST.pages.assets = { init, render };
})();
