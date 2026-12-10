"""Tests for the real-data landslide pipeline, inferred predictive pattern, guardrails, and RDF graph.

Run from the repository root:  python -m pytest
"""
from collections import Counter

import pytest

from landslide_triage.catalog import load_catalog
from landslide_triage.graph import build_graph, evidence_by_asset, run_query
from landslide_triage.guardrails import immediate_actions, measure_allowed
from landslide_triage.pattern import load_pattern, predict_outcome
from landslide_triage.screening import hotspots, screen
from landslide_triage.sources import load_all
from landslide_triage.triage import triage
from landslide_triage.whatif import plan


@pytest.fixture(scope="module")
def data():
    return load_all()


@pytest.fixture(scope="module")
def pattern():
    return load_pattern()


def counts(results):
    return Counter(r.triage_class for r in results)


# --- real sources & catalog --------------------------------------------------

def test_every_layer_is_real_no_example_data(data):
    assert data.zones and data.assets and data.measures and data.europe_cells and data.pattern
    for layer, info in data.sources.items():
        assert info.status == "real", f"{layer} still marked {info.status}"
        assert not info.is_example


def test_global_catalog_has_all_real_events():
    events = load_catalog()
    assert len(events) >= 11_000
    assert any(e["setting"] == "above_road" for e in events)
    assert any(e["setting"] == "burned_area" for e in events)
    assert any(e["trigger"] == "earthquake" for e in events)


# --- inferred predictive pattern ---------------------------------------------

def test_inferred_pattern_learns_monotonic_rainfall_and_saturation_lift(pattern):
    assert pattern["meta"]["catalog_events"] >= 11_000
    assert pattern["meta"]["weather_matched_events"] >= 2_500
    assert pattern["meta"]["weather_station_days"] >= 200_000
    r_curve = pattern["weather_response"]["rain72_curve"]
    assert r_curve[0]["relative_risk"] < 1.0 < r_curve[-1]["relative_risk"]
    assert r_curve[-1]["relative_risk"] >= 15.0
    a_curve = pattern["weather_response"]["ant14_curve"]
    assert a_curve[0]["relative_risk"] < a_curve[-1]["relative_risk"]


def test_terrain_and_causes_change_predicted_outcome(pattern):
    # Burned scar under downpour predicts debris flow; bluff under freeze-thaw shifts toward rock fall
    burn = predict_outcome(pattern, "burned_area", rain_72h_mm=90.0, ant_14d_mm=60.0)
    assert burn["top_category"] == "debris_flow"
    assert burn["relative_risk"] > 5.0

    bluff_ft = predict_outcome(pattern, "bluff", rain_72h_mm=5.0, ant_14d_mm=10.0, freeze_thaw_3d=2)
    assert bluff_ft["active_cause"] == "freeze_thaw"
    assert bluff_ft["category_probs"]["rock_fall"] > pattern["priors"]["category"]["rock_fall"]

    # Non-weather earthquake stressor raises hazard and shifts outcome even when dry
    dry_calm = predict_outcome(pattern, "natural_slope", rain_72h_mm=0.0, ant_14d_mm=5.0)
    dry_eq = predict_outcome(pattern, "natural_slope", rain_72h_mm=0.0, ant_14d_mm=5.0, extra_causes=["earthquake"])
    assert dry_eq["active_cause"] == "earthquake"
    assert dry_eq["extra_boost"] > dry_calm["extra_boost"]
    assert dry_eq["relative_risk"] > dry_calm["relative_risk"]


# --- triage & live forecast --------------------------------------------------

def test_historical_storm_raises_risk_above_live_forecast(data):
    live_risk = sum(r.risk for r in triage(data, "live_forecast"))
    hist_risk = sum(r.risk for r in triage(data, "historical_peak"))
    assert hist_risk >= live_risk
    assert counts(triage(data, "historical_peak"))["RED"] >= 5


def test_every_result_has_evidence_prediction_and_bounded_scores(data):
    for r in triage(data, "live_forecast"):
        assert r.evidence, r.asset_id
        assert r.prediction and r.prediction["top_category"] and r.prediction["narrative"]
        assert 0 <= r.hazard <= 1 and 0 <= r.risk <= 1 and 0 < r.confidence <= 1


# --- guardrails --------------------------------------------------------------

def _actions(data, asset_type, scenario="historical_peak"):
    res_map = {r.asset_id: r for r in triage(data, scenario)}
    candidates = [a for a in data.assets if a["type"] == asset_type and res_map[a["asset_id"]].triage_class == "RED"]
    assert candidates, f"no RED {asset_type} in {scenario}"
    asset = candidates[0]
    return {p.name: p for p in immediate_actions(asset, res_map[asset["asset_id"]], rain_72h_mm=150)}


def test_g1_no_evacuation_advice_for_a_road(data):
    p = _actions(data, "road_segment")["Issue evacuation advice"]
    assert not p.allowed and p.rule == "G1"


def test_g2_no_road_closure_for_a_settlement(data):
    p = _actions(data, "settlement")["Close to traffic and sign a diversion"]
    assert not p.allowed and p.rule == "G2"


def test_g3_no_construction_during_active_storm(data):
    p = _actions(data, "road_segment")["Start construction of protection works"]
    assert not p.allowed and p.rule == "G3"


def test_g4_blocks_blasting_unless_switched_off(data):
    blasting = next(m for m in data.measures if m["category"] == "excavation")
    road = next(a for a in data.assets if a["type"] == "road_segment")
    assert measure_allowed(blasting, road).rule == "G4"
    assert measure_allowed(blasting, road, enforce=False).allowed


def test_g5_measure_must_fit_the_asset_type(data):
    road_measure = next(m for m in data.measures if "road_segment" in m["applies_to"] and "settlement" not in m["applies_to"])
    village = next(a for a in data.assets if a["type"] == "settlement")
    assert measure_allowed(road_measure, village).rule == "G5"


# --- what-if budget planner (backend guardrail G4 check) ---------------------

@pytest.mark.parametrize("budget", [0, 400_000, 1_250_000, 3_500_000])
def test_plan_stays_within_budget_and_never_blasts(data, budget):
    excav_ids = {m["measure_id"] for m in data.measures if m["category"] == "excavation"}
    p = plan(data, "historical_peak", budget)
    assert p.spent <= budget
    assert sum(x["cost"] for x in p.picks) == p.spent
    assert not any(x["measure_id"] in excav_ids for x in p.picks)
    assert p.risk_after <= p.risk_before


def test_more_budget_never_leaves_more_risk(data):
    risks = [plan(data, "historical_peak", b).risk_after for b in (0, 400_000, 2_000_000, 5_000_000)]
    assert risks == sorted(risks, reverse=True)


def test_unguarded_optimiser_would_blast(data):
    excav_ids = {m["measure_id"] for m in data.measures if m["category"] == "excavation"}
    p = plan(data, "historical_peak", 2_000_000, guardrails=False)
    assert any(x["measure_id"] in excav_ids for x in p.picks)


# --- linked data & level 1 screening ----------------------------------------

@pytest.fixture(scope="module")
def forecast_graph(data):
    return build_graph(
        data, "historical_peak", triage(data, "historical_peak"), shared=True,
        screening=screen(data, "historical_peak"),
    )


def test_evidence_and_pattern_come_back_through_sparql(data, forecast_graph):
    ev = evidence_by_asset(forecast_graph)
    assert set(ev) == {a["asset_id"] for a in data.assets}
    first = next(iter(ev.values()))
    assert {"zone", "rainfall", "pattern"}.issubset({row["kind"] for row in first})


def test_red_assets_query_matches_triage(data, forecast_graph):
    red = run_query(forecast_graph, "red_assets")
    assert len(red) == counts(triage(data, "historical_peak"))["RED"]


def test_global_screening_holds_pilot_and_ranks_hotspots(data):
    cells = {c["cell_id"]: c for c in data.europe_cells}
    assert data.region["pilot_cell"] in cells
    assert 150 <= len(cells) <= 250
    sc = screen(data, "peak_7d")
    hot = hotspots(sc, n=200)
    assert hot
    ranks = [{"RED": 0, "AMBER": 1}[r.triage_class] for r in hot]
    assert ranks == sorted(ranks)


def test_hotspot_query_links_pilot_cell_to_assets(data, forecast_graph):
    rows = run_query(forecast_graph, "europe_hotspots")
    assert rows and rows[0]["class"] == "RED"
    assert rows[0]["predictedType"]
    # Verify Level 1 pilot cell links to all Level 2 assets via GeoSPARQL sfContains
    from landslide_triage.graph import GEO, ID
    pilot_uri = ID[f"cells/{data.region['pilot_cell']}"]
    linked_assets = list(forecast_graph.objects(pilot_uri, GEO.sfContains))
    assert len(linked_assets) == len(data.assets)
