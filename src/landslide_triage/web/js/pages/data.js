/* Data & sources page: real catalogue, data-space policy, knowledge graph, SPARQL, downloads. */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui, D = window.LST_DATA;
  const { state, R, icon, esc, fmt } = U;
  const $ = U.$;
  let built = false, qTab = 'europe_hotspots';

  const LAYER = {
    europe_cells: { icon: 'globe', what: 'Active screening cells derived from NASA Global Landslide Catalog + Open-Meteo Copernicus DEM.' },
    europe_rain: { icon: 'rain', what: 'Live Open-Meteo 7-day forecast, 14-day antecedent rainfall, dry spells, freeze-thaw & historical storm peaks.' },
    pattern: { icon: 'activity', what: 'Inferred terrain-weather-cause-consequence predictive model trained on 11,033 catalog events × NASA POWER history.' },
    forecast_daily: { icon: 'rain', what: '7-day daily Open-Meteo weather trajectories for every cell and pilot corridor.' },
    zones: { icon: 'layers', what: 'Susceptibility class (1–5), terrain setting and slope for ' + D.zones.length + ' zones in ' + U.NAMES.pilot + '.' },
    scenarios: { icon: 'rain', what: 'Spatially resolved 72 h rain, 14 d wetness, dry days, freeze-thaw and snowmelt per zone.' },
    assets: { icon: 'road', what: 'Roads, bridges, railways, settlements and buildings to triage, with criticality and exposure.' },
    boreholes: { icon: 'drill', what: 'Geotechnical borehole records linked by URL to survey registries when available.' },
    landslides: { icon: 'slide', what: 'Real historical landslide events with dates, causes, terrain settings and source links.' },
    inspections: { icon: 'clipboard', what: 'Restricted transport operator inspections. Shared only through the data space under ODRL policy.' },
    measures: { icon: 'shield', what: 'Geotechnical reference measures catalogue used to validate safety guardrails G4 and G5.' },
    compartments: { icon: 'move', what: 'Moving slope compartments and the zones each reaches.' },
    movement: { icon: 'move', what: 'Published velocity readings per compartment (Cruden & Varnes / Cascini trend).' },
  };
  const GROUPS = [
    ['Level 1 · ' + U.NAMES.regionLevel, 'globe', ['europe_cells', 'europe_rain', 'forecast_daily']],
    ['Inferred Predictive Pattern', 'activity', ['pattern']],
    ['Level 2 · ' + U.NAMES.pilot, 'mountain', ['zones', 'scenarios', 'assets', 'boreholes', 'landslides', 'measures']],
    ['Level 2 · Measured movement', 'move', ['compartments', 'movement']],
    ['Restricted · through the data space', 'lock', ['inspections']],
  ];
  const preset = () => (state.P.scenario === 'custom' ? M.defaults().scenario : state.P.scenario);
  const short = v => String(v).replace('https://example.org/landslide-triage/id/', 'id:').replace('https://example.org/landslide-triage/def#', 'lst:');

  function sources() {
    let h = '';
    GROUPS.forEach(([title, ic, layers]) => {
      if (!layers.some(k => D.sources[k])) return;
      h += '<p class="src-group">' + icon(ic) + esc(title) + '</p><div class="src-list">';
      layers.forEach(k => {
        const s = D.sources[k], L = LAYER[k] || { icon: 'database', what: s.dataset };
        if (!s) return;
        h += '<div class="src card"><span class="src-ic' + (k === 'inspections' ? ' lock' : '') + '">' + icon(L.icon) + '</span>' +
          '<div><h3>' + esc(s.dataset) + '<span class="tag tag-real">real</span></h3><p>' + esc(L.what) + '</p>' +
          '<p class="src-meta">' + esc(s.publisher) + ' · ' + esc(s.date) + ' · ' + esc(s.licence) + ' · <code>' + esc(s.path) + '</code></p></div>' +
          (s.real_candidate ? '<div class="next-src"><b>' + icon('arrow') + ' Next upgrade</b><br>' + esc(s.real_candidate) + '</div>' : '<div class="next-src"><b>' + icon('check') + ' Active real source</b><br>Loaded directly into the pipeline &amp; RDF graph.</div>') +
          '</div>';
      });
      h += '</div>';
    });
    h += '<div class="callout" style="margin-top:16px"><div class="callout-ic" style="color:var(--accent)">' + icon('info') + '</div><div><h3>Refresh weather &amp; rebuild anytime</h3>' +
      '<p>Run <code>python -m landslide_triage refresh-forecast</code> to pull fresh 7-day forecasts &amp; 14-day observed weather from Open-Meteo, or <code>python -m landslide_triage fetch-history</code> to re-infer the NASA GLC × NASA POWER predictive pattern.</p></div></div>';
    $('#ds-sources-body').innerHTML = h;
  }

  function space() {
    const p = D.policies[0];
    const on = M.triage(state.P, { shared: true }), off = M.triage(state.P, { shared: false });
    const offBy = Object.fromEntries(off.map(r => [r.id, r]));
    const diffs = on.filter(r => { const o = offBy[r.id]; return r.cls !== o.cls || r.hazard !== o.hazard || r.confidence !== o.confidence; });
    const count = (list, c) => list.filter(r => r.cls === c).length;
    const tally = list => '<span class="effect-tally">' + U.badge('RED', { small: true }) + '<b>' + count(list, 'RED') + '</b>' + U.badge('AMBER', { small: true }) + '<b>' + count(list, 'AMBER') + '</b></span>';
    let h = '<div class="card odrl"><h3 style="margin-bottom:2px">' + icon('lock') + ' Usage policy <code>' + esc(p.uid) + '</code></h3><p class="muted" style="font-size:13px;margin:0">An ODRL agreement, also stored in the knowledge graph.</p>' +
      '<div class="odrl-flow"><div class="party"><span>Assigner</span><b>' + esc(p.assigner) + '</b></div><div class="odrl-arrow">' + icon('arrow') + 'may use</div><div class="party"><span>Assignee</span><b>' + esc(p.assignee) + '</b></div></div>' +
      '<dl class="kv"><dt>Data</dt><dd>' + esc(D.sources[p.target].dataset) + '</dd><dt>Action</dt><dd>' + esc(p.action) + '</dd><dt>Purpose</dt><dd>' + esc(p.constraint.purpose) + '</dd><dt>Valid until</dt><dd>' + fmt.date(p.constraint.until) + '</dd>' +
      '<dt>Duty</dt><dd>' + esc(p.duty) + '</dd><dt>Prohibited</dt><dd>' + esc(p.prohibition) + '</dd></dl></div>';
    h += '<div class="card effect"><h3>Data-space sharing status</h3><p class="muted" style="font-size:13px">Scenario: ' + esc(U.scenarioLine(state.P)) + '. Compares triage with and without restricted operator inspection reports.</p>';
    h += '<div class="effect-sum"><div><span>Open data only</span>' + tally(off) + '</div><div><span>With data space</span>' + tally(on) + '</div></div>';
    if (!D.inspections.length) {
      h += '<p class="p-note">Policy <code>' + esc(p.uid) + '</code> is active and ready for a road-operator EDC connector — zero mock inspections are bundled in this real-data build. Once an operator shares crack/drainage logs under this policy, hazard and confidence lift automatically.</p>';
    } else if (!diffs.length) {
      h += '<p class="empty">No difference in this simulation.</p>';
    } else {
      diffs.forEach(r => {
        const o = offBy[r.id], what = [];
        if (r.hazard !== o.hazard) what.push('hazard ' + o.hazard.toFixed(2) + ' → ' + r.hazard.toFixed(2));
        if (r.confidence !== o.confidence) what.push('confidence ' + fmt.pct(o.confidence) + ' → ' + fmt.pct(r.confidence));
        h += '<div class="effect-row"><span><b>' + esc(r.asset.name) + '</b><br><small class="muted">' + what.join(' · ') + '</small></span>' +
          U.badge(o.cls, { small: true }) + icon('arrow') + U.badge(r.cls, { small: true }) + '</div>';
      });
    }
    h += '</div>';
    h += '<div class="roles" style="grid-column:1/-1"><h3 style="margin-bottom:10px">Who sees what</h3><div class="role-cards">' +
      Object.entries(D.roles).map(([k, r]) => '<div class="card role-card' + (state.role === k ? ' on' : '') + '"><h3>' + icon(k === 'citizen' ? 'users' : k === 'road_operator' ? 'road' : 'shield') + esc(r.label) +
        (state.role === k ? '<span class="tag" style="margin-left:auto">you</span>' : '') + '</h3><p>' + esc(r.sees) + '</p></div>').join('') + '</div></div>';
    $('#ds-space-body').innerHTML = h;
  }

  function provSvg(r) {
    const evs = r.evidence.filter(e => e.kind !== 'inspection' || U.canSeeInspections());
    const W = 860, rowH = 50, T = 58, H = Math.max(240, evs.length * rowH + T + 4);
    const cx = [20, 300, 600], bw = [210, 240, 240];
    const ry = i => T + i * rowH;
    const midY = T + Math.max(0, evs.length - 1) * rowH / 2;
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Provenance of one triage result">';
    s += '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#9fb0c6"/></marker></defs>';
    const node = (x, y, w, title, sub, fill, stroke) => '<g><rect x="' + x + '" y="' + (y - 18) + '" width="' + w + '" height="38" rx="9" fill="' + fill + '" stroke="' + stroke + '"/>' +
      '<text x="' + (x + 10) + '" y="' + (y - 2) + '" font-size="12.5" font-weight="650" fill="#142033" font-family="Inter, system-ui">' + esc(title.length > 29 ? title.slice(0, 27) + '…' : title) + '</text>' +
      '<text x="' + (x + 10) + '" y="' + (y + 13) + '" font-size="11" fill="#6f7b8c" font-family="Inter, system-ui">' + esc(sub.length > 36 ? sub.slice(0, 34) + '…' : sub) + '</text></g>';
    const link = (x1, y1, x2, y2) => {
      const mx = (x1 + x2) / 2;
      return '<path d="M' + x1 + ' ' + y1 + ' C' + mx + ' ' + y1 + ' ' + mx + ' ' + y2 + ' ' + (x2 - 2) + ' ' + y2 + '" fill="none" stroke="#9fb0c6" stroke-width="1.4" marker-end="url(#ah)"/>';
    };
    const datasets = [];
    evs.forEach(e => { if (datasets.indexOf(e.layer) < 0) datasets.push(e.layer); });
    const dy = k => T + k * (evs.length * rowH / Math.max(1, datasets.length)) + (evs.length * rowH / Math.max(1, datasets.length) - rowH) / 2;
    const head = (x, title, pred) => '<text x="' + x + '" y="16" font-size="10.5" font-weight="700" letter-spacing=".06em" fill="#6f7b8c" font-family="Inter, system-ui">' + title + '</text>' +
      (pred ? '<text x="' + x + '" y="31" font-size="11" fill="#2a5db0" font-family="ui-monospace, Consolas, monospace">' + pred + '</text>' : '');
    s += head(cx[0], 'TRIAGE RESULT', '') + head(cx[1], 'RECORDS & PATTERN DERIVED FROM', '← prov:qualifiedDerivation') + head(cx[2], 'REAL DATASETS', '← prov:wasDerivedFrom');
    evs.forEach((e, i) => { s += link(cx[0] + bw[0], midY, cx[1], ry(i)); });
    evs.forEach((e, i) => {
      const k = datasets.indexOf(e.layer);
      s += link(cx[1] + bw[1], ry(i), cx[2], dy(k));
    });
    s += node(cx[0], midY, bw[0], 'Result · ' + r.asset.name.replace(/, segment (\d)/, ' $1'), 'level ' + U.CLS[r.cls].n + ' · hazard ' + r.hazard.toFixed(2) + ' · risk ' + r.risk.toFixed(2), '#e9f1fe', '#9cc0f5');
    evs.forEach((e, i) => {
      const fill = e.shared_under ? '#f1ecfe' : e.kind === 'pattern' ? '#e6f6e9' : '#ffffff';
      const stroke = e.shared_under ? '#c6b6f5' : e.kind === 'pattern' ? '#95d9a2' : '#d0d8e2';
      s += node(cx[1], ry(i), bw[1], e.label, e.value, fill, stroke);
    });
    datasets.forEach((l, k) => {
      const src = D.sources[l];
      s += node(cx[2], dy(k), bw[2], 'dataset/' + l, src ? src.publisher : l, '#f8fafc', '#d0d8e2');
    });
    return s + '</svg>';
  }

  // The lst: ontology (graph/lst.ttl): built from the file at build time, see ontology.summary().
  function ontologyCard() {
    const O = D.ontology;
    if (!O) return '';
    const code = c => '<code>' + esc(c) + '</code>';
    const term = t => '<span class="onto-term">' + (t.label === 'values of' ? 'Values in' : esc(t.label)) + (t.codes.length ? ' ' + t.codes.map(code).join(' ') : '') + '</span>';
    const cols = O.branches.map(b => '<div class="onto-col"><h4>' + esc(b.name) + '</h4><div class="onto-paper">Paper: “' + esc(b.paper) + '”</div>' +
      b.subs.map((s, i) => '<div class="onto-sub" style="margin-left:' + (s.depth * 14) + 'px"><b>' + esc(s.name) + '</b>' +
        (s.terms.length ? s.terms.map(term).join('') : (b.subs[i + 1] && b.subs[i + 1].depth > s.depth) ? '<span class="onto-none">see below</span>' : '<span class="onto-none">no data mapped yet</span>') + '</div>').join('') + '</div>').join('');
    const groups = [['promotes', 'Raise hazard', 'positive promotion', 'onto-up'], ['inhibits', 'Lower hazard', 'negative inhibition', 'onto-down'], ['influences', 'Either way', 'influence', 'onto-either']];
    const rules = groups.map(g => {
      const rs = O.rules.filter(r => r.rule === g[0]);
      return rs.length ? '<div class="onto-rule"><span class="onto-rule-name">' + g[1] + ' <small>(' + g[2] + ')</small></span><span class="onto-tags">' +
        rs.map(r => '<span class="tag ' + g[3] + '"' + (r.role ? ' title="' + r.role + ' factor"' : '') + '>' + esc(r.factor) + (r.role ? ' <small>' + r.role[0].toUpperCase() + '</small>' : '') + '</span>').join('') + '</span></div>' : '';
    }).join('');
    const byPaper = {};
    O.aligned.forEach(a => { (byPaper[a.paper] = byPaper[a.paper] || []).push(a.ours); });
    const aligned = Object.entries(byPaper).map(([p, ours]) => '<li><b>' + esc(p) + '</b> ← ' + ours.map(code).join(' ') + '</li>').join('');
    return '<div class="card onto"><div class="chart-head"><h3>Ontology: lst: terms aligned with the landslide ontology of Luo et al. (2024)</h3>' +
      '<a class="btn btn-sm" href="' + O.file + '" download>' + icon('download') + 'lst.ttl</a></div>' +
      '<p class="chart-note">OWL ontology v' + esc(O.version) + ': ' + O.classes + ' classes, ' + O.properties + ' properties, ' + fmt.int(O.triples) +
      ' triples. It defines every lst: term in these graphs under the same IRIs, and every published graph includes it with what its rules infer. The triage does not read it, so scores and query results are unchanged.</p>' +
      '<div class="onto-cols">' + cols + '</div>' +
      '<h4 class="onto-h">Rules the triage applies (paper Table 1)</h4>' + rules +
      '<p class="chart-note">T = triggering factor, I = intrinsic factor (paper Table 1). Each rule is checked against the code by tests/test_ontology.py.</p>' +
      '<h4 class="onto-h">Reasoning rules run on every published graph</h4><ul class="onto-aligned">' + O.reasoning.map(x => '<li>' + code(x.file) + ' ' + esc(x.does) + '</li>').join('') + '</ul>' +
      '<h4 class="onto-h">Our classes as paper concepts</h4><ul class="onto-aligned">' + aligned + '</ul>' +
      '<p class="chart-note">Source: ' + esc(O.source) + '</p></div>';
  }

  function graph() {
    const L = D.linked;
    const vocab = [['GeoSPARQL', 'zones, cells, assets'], ['SOSA', 'weather & velocity observations'], ['PROV-O', 'derivation & pattern lineage'], ['ODRL', 'data-space usage policy'], ['DCTERMS', 'dataset metadata'], ['lst:', 'predicted type, size & cause'], ['OWL', 'lst: ontology, after Luo et al. 2024']];
    // Fixed: fall back cleanly to the first triaged asset instead of hardcoded 'H2'
    const fallbackId = R.triage.length ? R.triage[0].id : '';
    const id = state.selAsset && R.byId[state.selAsset] ? state.selAsset : fallbackId;
    const r = R.byId[id];
    let h = '<div class="vocab">' + vocab.map(v => '<span><b>' + v[0] + '</b>' + v[1] + '</span>').join('') + '</div>';
    h += '<div class="kpis kpis-3" style="margin-bottom:14px">' + D.scenarios.map(s =>
      '<div class="kpi"><div class="kpi-label">' + icon(U.SCEN[s.id].icon) + esc(U.SCEN[s.id].label) + '</div><div class="kpi-value">' + fmt.int(L[s.id].triples.shared) + '</div><div class="kpi-sub">RDF triples (' + fmt.int(L[s.id].triples.open) + ' open-only) · ' + fmt.int(L[s.id].published.shared) + ' in the published file, with ontology and inferences</div></div>'
    ).join('') + '</div>';
    h += ontologyCard();
    if (r) {
      h += '<div class="card prov"><div class="chart-head"><h3>Provenance of one result: ' + esc(r.asset.name) + '</h3><select id="ds-prov-asset" aria-label="Asset">' +
        R.triage.slice().sort((a, b) => a.asset.name.localeCompare(b.asset.name)).map(x => '<option value="' + x.id + '"' + (x.id === id ? ' selected' : '') + '>' + esc(x.asset.name) + '</option>').join('') + '</select></div>' +
        provSvg(r) + '<p class="chart-note">Each result traces to its susceptibility zone, Open-Meteo weather observation, inferred predictive pattern (green), past catalog landslides, and real publisher.</p></div>';
    }
    $('#ds-graph-body').innerHTML = h;
  }

  function highlight(q) {
    return esc(q).split('\n').map(line => {
      if (/^\s*#/.test(line)) return '<span class="cm">' + line + '</span>';
      return line.replace(/(\?[A-Za-z]+)/g, '<span class="var">$1</span>')
        .replace(/\b(PREFIX|SELECT|WHERE|OPTIONAL|FILTER|GROUP BY|ORDER BY|LIMIT|DESC|AS|COUNT|GROUP_CONCAT|IF|DISTINCT|separator)\b/g, '<span class="kw">$1</span>')
        .replace(/(&quot;[^&]*&quot;)/g, '<span class="str">$1</span>');
    }).join('\n');
  }

  function sparql() {
    const sid = preset(), L = D.linked[sid];
    U.$$('#page-data .scen-name').forEach(e => { e.textContent = '“' + U.SCEN[sid].label + '”'; });
    const tabs = [['europe_hotspots', U.NAMES.region + ' hotspots'], ['red_assets', 'Act-now assets'], ['evidence', 'Evidence per result']];
    const rows = L[qTab] || [];
    const cols = rows.length ? Object.keys(rows[0]) : [];
    const shown = rows.slice(0, 40);
    let h = '<div class="card card-flush"><div class="qtabs" role="tablist">' + tabs.map(t => '<button type="button" role="tab" data-q="' + t[0] + '" class="' + (qTab === t[0] ? 'on' : '') + '" aria-selected="' + (qTab === t[0]) + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="qpane"><pre class="code">' + highlight(D.queries[qTab]) + '</pre><div class="qres">' +
      (rows.length ? '<table class="tbl"><thead><tr>' + cols.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
        shown.map(row => '<tr>' + cols.map(c => '<td>' + esc(short(row[c])).slice(0, 80) + '</td>').join('') + '</tr>').join('') + '</tbody></table>'
        : '<div class="empty">The query returns no rows in this scenario.</div>') + '</div></div>' +
      '<div class="qmeta"><span>' + rows.length + ' row' + (rows.length === 1 ? '' : 's') + (rows.length > shown.length ? ', first ' + shown.length + ' shown' : '') + ' · graph of ' + fmt.int(L.triples.shared) + ' triples</span>' +
      '<span>Run it yourself: <code>python -m landslide_triage query ' + qTab + ' --scenario ' + sid + '</code></span></div></div>';
    $('#ds-sparql-body').innerHTML = h;
  }

  function downloads() {
    const files = [['graph/lst.ttl', 'Ontology of the lst: terms, aligned with Luo et al. (2024)', 'Turtle (OWL)', 'graph']];
    D.scenarios.forEach(s => ['shared', 'open-only'].forEach(m => files.push(['graph/' + s.id + '_' + m + '.ttl', U.SCEN[s.id].label + ' · ' + (m === 'shared' ? 'full graph' : 'open data only'), 'Turtle (RDF)', 'graph'])));
    Object.entries(D.sources).forEach(([k, s]) => {
      const name = s.path.split('/').pop();
      const kind = name.endsWith('.json') ? 'JSON · real' : 'CSV · real';
      files.push(['data/csv/' + name, s.dataset, kind, 'download']);
    });
    $('#ds-downloads-body').innerHTML = '<p>The ontology that defines the terms in the graphs (OWL), every scenario knowledge graph (Turtle RDF), the inferred predictive pattern JSON, and every real input CSV.</p><div class="dl-list">' +
      files.map(f => '<a class="card dl" href="' + f[0] + '" download>' + icon(f[3]) + '<span><b>' + esc(f[0].split('/').pop()) + '</b><small>' + esc(f[1]) + ' · ' + f[2] + '</small></span></a>').join('') + '</div>';
  }

  function init() {
    if (built) return;
    built = true;
    sources();
    downloads();
    $('#ds-sparql-body').addEventListener('click', e => {
      const b = e.target.closest('[data-q]');
      if (b) { qTab = b.dataset.q; sparql(); }
    });
    $('#ds-graph-body').addEventListener('change', e => {
      if (e.target.id === 'ds-prov-asset') U.set({ selAsset: e.target.value }, { recompute: false });
    });
  }
  function render() {
    space();
    graph();
    sparql();
  }

  LST.pages = LST.pages || {};
  LST.pages.data = { init, render };
})();
