/* Assets & actions page: ranked corridor triage table with predicted failure types,
 * dynamic gauges, safety guardrails (G1–G5), and traceable RDF evidence.
 */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui, D = window.LST_DATA;
  const { state, R, icon, esc, fmt } = U;
  const $ = U.$;
  let built = false;
  const view = { cls: 'all', type: 'all', q: '', sort: 'level', dir: 1, open: new Set() };
  const TYPES = [['all', 'All types'], ['road_segment', 'Roads'], ['bridge', 'Bridges'], ['railway_segment', 'Railway'], ['settlement', 'Settlements'], ['building', 'Buildings']];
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
    $('#as-kpis').innerHTML =
      '<div class="kpi kpi-red"><div class="kpi-label"><span class="chipdot">3</span>Act now</div><div class="kpi-value">' + cnt('RED') + '</div><div class="kpi-sub">close, evacuate or secure</div></div>' +
      '<div class="kpi kpi-amber"><div class="kpi-label"><span class="chipdot">2</span>Inspect</div><div class="kpi-value">' + cnt('AMBER') + '</div><div class="kpi-sub">within 48 hours</div></div>' +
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
      '<th>Predicted outcome &amp; drivers</th><th>Next step (G1–G5)</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>';
    list.forEach(r => {
      const a = r.asset, c = U.shownClass(r.id), open = view.open.has(r.id), f = full(a);
      const next = (M.immediateActions(a, { cls: c }, R.stormRain).find(x => x.allowed) || {}).name || '';
      h += '<tr class="row' + (open ? ' open' : '') + '" data-id="' + r.id + '" tabindex="0" aria-expanded="' + open + '">' +
        '<td>' + U.badge(c, { small: true }) + '</td>' +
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

  function init() {
    if (built) return;
    built = true;
    $('#as-toolbar').addEventListener('click', e => {
      const c = e.target.closest('[data-cls]');
      if (c) { view.cls = c.dataset.cls; render(); }
    });
    $('#as-toolbar').addEventListener('change', e => {
      if (e.target.id === 'as-type') { view.type = e.target.value; render(); }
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
    $('#as-to-map').addEventListener('click', e => { e.preventDefault(); LST.app.goPilot(); });
    const ab = $('#as-bulletin');
    if (ab) ab.addEventListener('click', () => {
      if (LST.pages.map && LST.pages.map.showBulletin) LST.pages.map.showBulletin();
    });
  }

  function renderRoleHeader() {
    const rm = U.roleMeta();
    const title = $('#as-title'), lead = $('#as-lead');
    if (state.role === 'road_operator') {
      if (title) title.textContent = 'Roads, bridges & closures';
      if (lead) lead.innerHTML = 'Transport network view for <b>' + esc(U.NAMES.pilot) + '</b>: roads, bridges &amp; railways carry full engineering triage, closure &amp; culvert actions (G2/G3). Settlements appear at alert level only.';
    } else if (state.role === 'citizen') {
      if (title) title.textContent = 'Local safety alerts';
      if (lead) lead.innerHTML = 'Plain-language road and neighbourhood safety advisories for <b>' + esc(U.NAMES.pilot) + '</b>. Always follow local government instructions in an emergency.';
    } else {
      if (title) title.textContent = 'Assets & actions';
      if (lead) lead.innerHTML = 'Every road, bridge, railway and settlement in <b>' + esc(U.NAMES.pilot) + '</b>, ranked with its predicted landslide mechanism, scale, guardrail-checked actions (G1–G5), and traceable RDF evidence.';
    }
    let wrap = $('#as-role-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'as-role-wrap';
      wrap.className = 'as-role-wrap';
      const kpisEl = $('#as-kpis');
      if (kpisEl && kpisEl.parentNode) kpisEl.parentNode.insertBefore(wrap, kpisEl);
    }
    wrap.innerHTML = '<div class="role-banner"><div class="rb-head"><span class="rb-title">' + icon(rm.icon) + esc(rm.label) + '</span><span class="rb-tag">' + esc(rm.short) + '</span></div>' +
      '<ul class="rb-tips">' + rm.tips.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul></div>';
  }

  function render() {
    const ab = $('#as-bulletin');
    if (ab) ab.hidden = !(state.blackout || state.role === 'authority');
    const eb = $('#as-eyebrow');
    if (eb) {
      const mb = U.modeBadge(state.P);
      eb.innerHTML = '<span class="mode-tag ' + mb.cls + '">' + mb.tag + '</span> · Level 2 · ' + esc(D.pilot.name) + ' · ' + esc(U.scenarioLine(state.P));
    }
    renderRoleHeader();
    kpis();
    const q = document.activeElement && document.activeElement.id === 'as-q';
    toolbar();
    if (q) { const el = $('#as-q'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    table();
  }

  LST.pages = LST.pages || {};
  LST.pages.assets = { init, render };
})();
