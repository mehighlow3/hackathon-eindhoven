"""Tests for the built static website in build/site/ and Python <-> JS model parity.

Run from the repository root:  python -m pytest
"""
import json
import re
import shutil
import subprocess

import pytest

from landslide_triage import triage as T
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
    assert len(list((site / "graph").glob("*.ttl"))) == 6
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
    for vendored in ("vendor/maplibre-gl.js", "vendor/maplibre-gl.css", "vendor/land.js"):
        assert (site / vendored).exists(), f"Missing vendored offline asset: {vendored}"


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
