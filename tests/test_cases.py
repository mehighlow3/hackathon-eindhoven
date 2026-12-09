"""Tests for the measured-movement level (movement.py) and the two case studies.

Brienz/Brinzauls (config/cases/brienz.toml) is a monitored slope: its levels come
from published velocity readings. Modigliana (config/cases/modigliana.toml) runs
on rain and susceptibility only. Each case builds its own site; the browser copy
of the model must match Python there too.

Run from the repository root:  python -m pytest
"""
import json
import shutil
import subprocess
from datetime import date, timedelta

import pytest

from landslide_triage import movement as MV
from landslide_triage.sources import ROOT, case_configs, load_all
from landslide_triage.triage import triage
from landslide_triage.website import build, case_list

from test_website import NODE, RUNNER, read_bundle

BRIENZ = ROOT / "config" / "cases" / "brienz.toml"
MODIGLIANA = ROOT / "config" / "cases" / "modigliana.toml"
# The Insel compartment before its collapse on 15 Jun 2023 (Loew et al. 2023; Manconi et al. 2024).
INSEL = [(date(2023, 5, 5), 0.10), (date(2023, 5, 28), 0.25), (date(2023, 6, 3), 0.5), (date(2023, 6, 11), 1.0)]


# ---- movement.py ------------------------------------------------------------

def test_velocity_classes_follow_cruden_and_varnes():
    assert MV.velocity_class(0.01 / 365)[1] == "extremely slow"   # 1 cm a year
    assert MV.velocity_class(1.0 / 365)[1] == "very slow"         # 1 m a year
    assert MV.velocity_class(0.10)[1] == "slow"                   # 10 cm a day
    assert MV.velocity_class(1.0)[1] == "moderate"                # 1 m a day
    assert MV.velocity_class(120.0)[1] == "rapid"                 # 5 m an hour
    hazards = [h for *_, h in MV.VELOCITY_CLASSES]
    assert hazards == sorted(hazards)


def test_a_constant_speed_is_steady():
    readings = [(date(2026, 1, 1) + timedelta(days=10 * i), 0.01) for i in range(5)]
    x = MV.trend_exponent(readings)
    assert x == 1.0
    assert MV.stage(x) == ("uniform deformation", 0.0)


def test_a_slowing_slope_is_in_initial_deformation():
    readings = [(date(2026, 1, 1) + timedelta(days=10 * i), 0.05 / (i + 1)) for i in range(5)]
    x = MV.trend_exponent(readings)
    assert x < 0.9
    assert MV.stage(x) == ("initial deformation", 0.0)
    assert {MV.paper_stage(name) for _, name, _ in MV.STAGES} == set(MV.PAPER_STAGES)


def test_the_insel_trend_read_failure_very_probable_four_days_ahead():
    x = MV.trend_exponent(INSEL)
    assert 2 < x <= 3
    assert MV.stage(x) == ("accelerated deformation: failure very probable", 0.80)
    assert MV.paper_stage(MV.stage(x)[0]) == "accelerated deformation"


def test_too_few_readings_give_no_trend():
    assert MV.trend_exponent(INSEL[:2]) is None
    assert MV.stage(None) == ("", 0.0)


@pytest.fixture(scope="module")
def brienz():
    return load_all(ROOT, BRIENZ)


def test_a_reading_older_than_a_year_no_longer_counts(brienz):
    # The Insel's last reading before Nov 2024 is from the day it collapsed, 15 Jun 2023.
    assert MV.compartment_state(brienz, "INSEL", date(2024, 11, 12)) is None
    assert MV.compartment_state(brienz, "INSEL", date(2023, 6, 20))["velocity_m_per_day"] == 4.0


def test_a_fresher_reading_wins_a_tie(brienz):
    # Nov 2024: the debris field (read that day) and Plateau Ost (read in May) are both "slow".
    mv = MV.zone_movement(brienz, "nov2024")["Z0910"]
    assert mv["compartment_id"] in ("SCHUTT", "DORF")
    assert mv["age_days"] <= 31


# ---- the two cases ----------------------------------------------------------

def level(data, scenario, asset_id):
    return next(r for r in triage(data, scenario) if r.asset_id == asset_id)


def test_brienz_levels_follow_what_happened(brienz):
    # The village (V1) and the village road (R19); rain was 3-20 mm on every date.
    for sid in ("may2023", "jun2023", "nov2024", "nov2025"):
        r = level(brienz, sid, "V1")
        assert r.triage_class == "RED", sid
        assert any(x.startswith("Measured movement") and "sets the hazard" in x for x in r.reasons), sid
        assert any(e.kind == "movement" and e.url for e in r.evidence), sid
    assert "failure very probable" in " ".join(level(brienz, "jun2023", "V1").reasons)
    after = triage(brienz, "nov2026")
    assert not [r for r in after if r.triage_class == "RED"]
    assert level(brienz, "nov2026", "V1").triage_class == "AMBER"


def test_brienz_without_movement_would_stay_green(brienz):
    # The point of the case: on rain alone the village is green the day phase orange was declared.
    brienz_rain_only = load_all(ROOT, BRIENZ)
    brienz_rain_only.movement = []
    assert level(brienz_rain_only, "may2023", "V1").triage_class == "GREEN"


def test_modigliana_storm_turns_the_bridges_red():
    data = load_all(ROOT, MODIGLIANA)
    assert not data.compartments and not data.movement
    assert len(data.assets) >= 18
    assert len(data.landslides) >= 20
    assert "drought_storm" not in data.scenario_ids()
    assert {"storm1", "calm", "storm", "live_forecast", "peak_7d"}.issubset(set(data.scenario_ids()))
    assert {r.triage_class for r in triage(data, "calm")} == {"GREEN"}
    storm = {r.asset_id: r.triage_class for r in triage(data, "storm")}
    assert storm["OSM-310768062"] == "RED" and storm["OSM-515316854"] == "RED"


def test_every_case_is_listed_with_its_folder_and_all_layers_are_real():
    cases = case_list(ROOT)
    assert [c["id"] for c in cases] == ["global", "brienz", "modigliana"]
    assert cases[0]["path"] == "" and cases[1]["path"] == "brienz/"
    assert len(case_configs(ROOT)) == len(cases)
    for cfg in case_configs(ROOT):
        d = load_all(ROOT, cfg)
        assert not [k for k, s in d.sources.items() if s.is_example], cfg.name
        assert "live_forecast" in d.scenario_ids(), cfg.name


@pytest.mark.parametrize("config", [BRIENZ, MODIGLIANA], ids=["brienz", "modigliana"])
@pytest.mark.skipif(NODE is None, reason="needs Node.js to run the browser model")
def test_case_site_browser_model_matches_python(config, tmp_path):
    site = build(ROOT, tmp_path / "site", config=config, cases=case_list(ROOT)).parent
    bundle = read_bundle(site)
    assert bundle["case"]["id"] == config.stem
    assert [s["id"] for s in bundle["scenarios"]] == load_all(ROOT, config).scenario_ids()
    runner = tmp_path / "check.cjs"
    runner.write_text(RUNNER, encoding="utf-8")
    done = subprocess.run([NODE, str(runner), str(site / "data" / "bundle.js"), str(site / "js" / "model.js")],
                          capture_output=True, text=True, timeout=300, check=True)
    result = json.loads(done.stdout)
    assert result["total"] >= 60
    assert result["passed"] == result["total"], result["fails"]
