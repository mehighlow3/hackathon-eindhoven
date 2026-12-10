"""Tests for the built static website in build/site/ and Python <-> JS model parity.

Run from the repository root:  python -m pytest
"""
import json
import re
import shutil
import subprocess

import pytest

from landslide_triage import triage as T
from landslide_triage.ontology import ONTOLOGY_PATH
from landslide_triage.website import build

NODE = shutil.which("node")

RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const [bundle, model] = process.argv.slice(2);
const ctx = { console, Math, JSON, Date };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(bundle, 'utf8'), ctx);
vm.runInContext(fs.readFileSync(model, 'utf8'), ctx);
const r = ctx.LST.model.selfCheck();
process.stdout.write(JSON.stringify({ total: r.total, passed: r.passed, fails: r.fails.slice(0, 10) }));
"""


def read_bundle(site):
    text = (site / "data" / "bundle.js").read_text(encoding="utf-8")
    start = text.index("window.LST_DATA = ") + len("window.LST_DATA = ")
    return json.loads(text[start:].rstrip().rstrip(";"))


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    out = tmp_path_factory.mktemp("site")
    build(out_dir=out)
    return out


@pytest.fixture(scope="module")
def bundle(site):
    return read_bundle(site)


def test_build_writes_every_page_real_data_and_graphs(site, bundle):
    html = (site / "index.html").read_text(encoding="utf-8")
    for page in ("overview", "map", "assets", "data", "method"):
        assert f'id="page-{page}"' in html
    assert not bundle["meta"]["example"]
    assert bundle["meta"]["exampleLayers"] == []
    assert bundle["pattern"]["meta"]["catalog_events"] >= 11_000
    assert len(list((site / "graph").glob("*_shared.ttl"))) == 3
    assert len(list((site / "graph").glob("*_open-only.ttl"))) == 3
    assert (site / "graph" / "lst.ttl").read_bytes() == ONTOLOGY_PATH.read_bytes()
    assert len(bundle["ontology"]["branches"]) == 3 and bundle["ontology"]["rules"]


def test_published_graphs_carry_the_ontology_and_its_inferences(site, bundle):
    from rdflib import Graph, Namespace
    lst = Namespace("https://example.org/landslide-triage/def#")
    sid = bundle["scenarios"][0]["id"]
    g = Graph().parse(site / "graph" / f"{sid}_shared.ttl", format="turtle")
    assert (lst.HazardGrade, None, None) in g
    assert len(set(g.subjects(lst.hazardGrade, None))) == len(set(g.subjects(lst.hazard, None))) > 0
    assert len(g) == bundle["linked"][sid]["published"]["shared"]
    assert list((site / "data" / "csv").glob("*.csv"))


def test_index_only_links_files_that_exist(site):
    html = (site / "index.html").read_text(encoding="utf-8")
    # Zero external CDN dependencies — site must boot cleanly in a global Internet blackout.
    external = re.findall(r'<(?:script|link)[^>]+(?:src|href)="https?://', html)
    assert external == [], f"External CDN links break offline blackout mode: {external}"
    local = re.findall(r'<script src="(?!https?:)([^"]+)"', html) + re.findall(r'<link rel="stylesheet" href="(?!https?:)([^"]+)"', html)
    assert local
    for path in local:
        assert (site / path.split("?v=")[0]).exists(), path
    assert all("?v=" in path for path in local)
    for vendored in (
        "vendor/maplibre-gl.js",
        "vendor/maplibre-gl.css",
        "vendor/europe_basemap.js",
        "vendor/glyphs/Noto Sans Regular/0-255.pbf",
        "vendor/glyphs/Noto Sans Bold/0-255.pbf",
        "img/grip-logo.png",
    ):
        assert (site / vendored).exists(), f"Missing vendored offline asset: {vendored}"
    # Budget-cut & Europe-only offline-fallback assertions
    assert 'id="planner"' not in html
    assert 'id="me-sandbox-sec"' not in html
    map_js = (site / "js" / "map.js").read_text(encoding="utf-8")
    assert "downloadedEuropeStyle" in map_js and "MAX_EUROPE_BOUNDS" in map_js


def test_a_threshold_changed_in_python_reaches_the_browser(tmp_path, monkeypatch):
    monkeypatch.setattr(T, "RAIN_THRESHOLD_MM", 123.0)
    monkeypatch.setattr(T, "RED_HAZARD", 0.66)
    monkeypatch.setattr(T, "SOIL_FACTOR", {**T.SOIL_FACTOR, "clay": 1.12})
    k = read_bundle(build(out_dir=tmp_path).parent)["constants"]
    assert k["RAIN_THRESHOLD_MM"] == 123.0
    assert k["RED_HAZARD"] == 0.66
    assert k["SOIL_FACTOR"]["clay"] == 1.12


def test_bundle_holds_the_reference_results(bundle):
    cells = len(bundle["cells"]["id"])
    assert 150 <= cells <= 250, f"Expected Europe-only screening grid (~195 cells), got {cells}"
    for sid in ("live_forecast", "peak_7d", "historical_peak"):
        ref = bundle["reference"][sid]
        assert len(ref["cell_classes"]) == cells
        assert len(ref["assets"]["shared"]) == len(bundle["assets"])
        assert bundle["linked"][sid]["triples"]["shared"] > 0


@pytest.mark.skipif(NODE is None, reason="needs Node.js to run the browser model")
def test_browser_model_matches_python(site, tmp_path):
    runner = tmp_path / "check.cjs"
    runner.write_text(RUNNER, encoding="utf-8")
    done = subprocess.run(
        [NODE, str(runner), str(site / "data" / "bundle.js"), str(site / "js" / "model.js")],
        capture_output=True, text=True, timeout=180, check=True,
    )
    result = json.loads(done.stdout)
    assert result["total"] >= 50
    assert result["passed"] == result["total"], result["fails"]


@pytest.mark.skipif(NODE is None, reason="needs Node.js to run the browser model")
def test_mode_isolation_and_corridor_scoped_blackout_gauge(site, tmp_path):
    script = r"""
const fs = require('fs'), vm = require('vm');
const [bundle, model] = process.argv.slice(2);
const ctx = { console, Math, JSON, Date };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(bundle, 'utf8'), ctx);
vm.runInContext(fs.readFileSync(model, 'utf8'), ctx);
const M = ctx.LST.model;

// 1. Forecast & history modes must be strictly read-only (ignore rainScale & extraCauses)
const fClean = M.screen(Object.assign(M.defaults(), { mode: 'forecast', scenario: 'live_forecast' }));
const fDirty = M.screen(Object.assign(M.defaults(), { mode: 'forecast', scenario: 'live_forecast', rainScale: 2.0, climate: 3, extraCauses: ['earthquake'] }));
const hClean = M.screen(Object.assign(M.defaults(), { mode: 'history', scenario: 'historical_peak' }));
const hDirty = M.screen(Object.assign(M.defaults(), { mode: 'history', scenario: 'historical_peak', rainScale: 0.5, extraCauses: ['earthquake'] }));

// 2. What-If mode DOES apply rainScale & extraCauses
const wClean = M.screen(Object.assign(M.defaults(), { mode: 'whatif', scenario: 'live_forecast', rainScale: 1.0 }));
const wBoost = M.screen(Object.assign(M.defaults(), { mode: 'whatif', scenario: 'live_forecast', rainScale: 2.0, extraCauses: ['earthquake'] }));

// 3. Corridor-scoped blackout gauge ONLY changes PILOT_INDEX on Level 1 (0 other cells touched!)
const gOff = M.screen(Object.assign(M.defaults(), { mode: 'forecast', scenario: 'live_forecast', gaugeRain: null }));
const gOn = M.screen(Object.assign(M.defaults(), { mode: 'forecast', scenario: 'live_forecast', gaugeRain: 180, gaugeSource: 'VHF' }));
let nonPilotChanged = 0;
for (let i = 0; i < M.NC; i++) {
  if (i !== M.PILOT_INDEX && gOn.rain[i] !== gOff.rain[i]) nonPilotChanged++;
}
const tOff = M.triage(Object.assign(M.defaults(), { mode: 'forecast', scenario: 'live_forecast', gaugeRain: null }));
const tOn = M.triage(Object.assign(M.defaults(), { mode: 'forecast', scenario: 'live_forecast', gaugeRain: 180, gaugeSource: 'VHF' }));
const byIdOff = Object.fromEntries(tOff.map(r => [r.id, r]));
const byIdOn = Object.fromEntries(tOn.map(r => [r.id, r]));
const sampleId = tOff[0].id;

// 4. 7-day forecast scrubber (forecastDay=0..6) works cleanly
const dates = M.forecastDayDates();
const day3 = M.screen(Object.assign(M.defaults(), { mode: 'forecast', scenario: 'live_forecast', forecastDay: 3 }));

process.stdout.write(JSON.stringify({
  forecastReadOnly: JSON.stringify(Array.from(fClean.hazard)) === JSON.stringify(Array.from(fDirty.hazard)),
  historyReadOnly: JSON.stringify(Array.from(hClean.hazard)) === JSON.stringify(Array.from(hDirty.hazard)),
  whatIfResponds: wBoost.hazard[0] > wClean.hazard[0],
  nonPilotChanged,
  pilotRainSet: gOn.rain[M.PILOT_INDEX] === 180,
  confidenceLowered: byIdOn[sampleId].confidence < byIdOff[sampleId].confidence,
  forecastDaysCount: dates.length,
  day3HasRain: day3.rain.length === M.NC,
}));
"""
    runner = tmp_path / "modes.cjs"
    runner.write_text(script, encoding="utf-8")
    done = subprocess.run(
        [NODE, str(runner), str(site / "data" / "bundle.js"), str(site / "js" / "model.js")],
        capture_output=True, text=True, timeout=60, check=True,
    )
    res = json.loads(done.stdout)
    assert res["forecastReadOnly"] is True
    assert res["historyReadOnly"] is True
    assert res["whatIfResponds"] is True
    assert res["nonPilotChanged"] == 0
    assert res["pilotRainSet"] is True
    assert res["confidenceLowered"] is True
    assert res["forecastDaysCount"] == 7
    assert res["day3HasRain"] is True
