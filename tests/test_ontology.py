"""Tests for the lst: OWL ontology (src/landslide_triage/ontology/lst.ttl).

Three things are checked:
1. Preservation: the ontology changes no SPARQL result and no triage score.
2. Coverage: every lst: term the graphs or queries use is declared, under the same IRI.
3. Alignment: the paper's concepts (Luo et al. 2024) are present, and every rule the
   ontology asserts (positively promotes / negatively inhibits / influences) points
   the same way as the code that implements it.

The score baseline is tests/data/triage_scores_golden.json. If a change to the
model is meant to move scores, regenerate it on purpose:
    python tests/test_ontology.py --update-golden

Run from the repository root:  python -m pytest
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import pytest
from rdflib import OWL, RDF, RDFS, Literal, Namespace, URIRef
from rdflib.collection import Collection

from landslide_triage import graph as G
from landslide_triage import movement as MV
from landslide_triage import triage as T
from landslide_triage.graph import LST, QUERIES, build_graph, run_query
from landslide_triage.ontology import ONTOLOGY_IRI, load_ontology, summary, with_ontology
from landslide_triage.pattern import EXTRA_CAUSES, TRACKED_SETTINGS, load_pattern
from landslide_triage.screening import screen
from landslide_triage.sources import ROOT, load_all

SKOS = Namespace("http://www.w3.org/2004/02/skos/core#")
DCT = Namespace("http://purl.org/dc/terms/")
GOLDEN = Path(__file__).parent / "data" / "triage_scores_golden.json"
CASES = {"default": None, "brienz": ROOT / "config" / "cases" / "brienz.toml",
         "modigliana": ROOT / "config" / "cases" / "modigliana.toml"}
# One graph per case: the default with Level 1 screening, Brienz with measured movement.
GRAPH_SCENARIOS = {"default": "historical_peak", "brienz": "jun2023", "modigliana": "peak_7d"}


@pytest.fixture(scope="module")
def onto():
    return load_ontology()


@pytest.fixture(scope="module")
def bundles():
    return {name: load_all(config=cfg) for name, cfg in CASES.items()}


@pytest.fixture(scope="module")
def graphs(bundles):
    out = {}
    for name, sid in GRAPH_SCENARIOS.items():
        d = bundles[name]
        out[name] = build_graph(d, sid, T.triage(d, sid), shared=True, screening=screen(d, sid))
    return out


def lst_name(term) -> str | None:
    s = str(term)
    return s[len(str(LST)):] if isinstance(term, URIRef) and s.startswith(str(LST)) else None


def declared(onto) -> set[str]:
    return {lst_name(s) for s in onto.subjects(RDF.type, None) if lst_name(s)}


# --- 1. preservation -----------------------------------------------------------

def snapshot() -> dict:
    out = {}
    for name, cfg in CASES.items():
        d = load_all(config=cfg)
        for sid in d.scenario_ids():
            for shared in (True, False):
                key = f"{name}/{sid}/{'shared' if shared else 'open-only'}"
                out[key] = {r.asset_id: [r.hazard, r.risk, r.triage_class, r.confidence]
                            for r in T.triage(d, sid, use_shared_inspections=shared)}
    return out


def test_triage_scores_match_the_pre_ontology_baseline():
    golden = json.loads(GOLDEN.read_text(encoding="utf-8"))
    assert snapshot() == golden


# GROUP_CONCAT columns: their order follows the triple store's iteration order, which
# changes on any copy of a graph, with or without the ontology. Compare them as sets.
CONCAT_COLUMNS = {"datasets": " | "}


def _rows(rows: list[dict]) -> list[tuple]:
    """Rows as a sorted multiset: ties in ORDER BY and concat order are not part of the result."""
    def norm(r: dict) -> tuple:
        return tuple(sorted(
            (k, tuple(sorted(v.split(CONCAT_COLUMNS[k]))) if k in CONCAT_COLUMNS else v) for k, v in r.items()
        ))
    return sorted(norm(r) for r in rows)


@pytest.mark.parametrize("query", sorted(p.stem for p in QUERIES.glob("*.rq")))
def test_queries_return_the_same_rows_with_the_ontology_merged(graphs, query):
    for name, g in graphs.items():
        before = run_query(g, query)
        after = run_query(with_ontology(g), query)
        assert _rows(after) == _rows(before), f"{query} changed on {name}"


def test_with_ontology_leaves_the_scenario_graph_untouched(graphs):
    g = graphs["default"]
    n = len(g)
    merged = with_ontology(g)
    assert len(g) == n
    assert len(merged) > n


# --- 2. coverage ------------------------------------------------------------------

def test_ontology_parses_as_one_owl_ontology(onto):
    assert list(onto.subjects(RDF.type, OWL.Ontology)) == [URIRef(ONTOLOGY_IRI)]


def test_every_lst_term_graph_py_can_write_is_declared(onto):
    source = Path(G.__file__).read_text(encoding="utf-8")
    used = set(re.findall(r"\bLST\.(\w+)", source))
    assert used, "no LST terms found in graph.py"
    assert used - declared(onto) == set()


def test_every_lst_term_in_built_graphs_is_declared(onto, graphs):
    names = declared(onto)
    for case, g in graphs.items():
        used = set()
        for s, p, o in g:
            used.add(lst_name(p))
            if p in (RDF.type, G.SOSA.observedProperty):
                used.add(lst_name(o))
        used.discard(None)
        assert used - names == set(), case


def test_every_lst_term_in_the_queries_is_declared(onto):
    names = declared(onto)
    for q in QUERIES.glob("*.rq"):
        used = set(re.findall(r"\blst:(\w+)", q.read_text(encoding="utf-8")))
        assert used - names == set(), q.name


def test_properties_are_typed_once_and_labelled(onto):
    obj = set(onto.subjects(RDF.type, OWL.ObjectProperty))
    dat = set(onto.subjects(RDF.type, OWL.DatatypeProperty))
    assert obj and dat and not obj & dat
    for t in obj | dat | set(onto.subjects(RDF.type, OWL.Class)):
        if lst_name(t):
            assert onto.value(t, RDFS.label), t


def test_lst_references_inside_the_ontology_resolve(onto):
    names = declared(onto)
    for p in (RDFS.subClassOf, RDFS.domain, RDFS.range, RDFS.subPropertyOf, LST.expressesFactor):
        for _, o in onto.subject_objects(p):
            if lst_name(o):
                assert lst_name(o) in names, (p, o)


def _superclasses(onto, cls) -> set:
    return set(onto.transitive_objects(cls, RDFS.subClassOf))


def test_domains_hold_for_every_subject_in_the_built_graphs(onto, graphs):
    domains = {p: d for p, d in onto.subject_objects(RDFS.domain)}
    for case, g in graphs.items():
        for p, dom in domains.items():
            for s in set(g.subjects(p, None)):
                types = set().union(*(_superclasses(onto, t) for t in g.objects(s, RDF.type))) or {None}
                assert dom in types, f"{case}: {s} uses {lst_name(p)} but is not a {dom}"


def _one_of(onto, datatype) -> set[str]:
    inner = onto.value(datatype, OWL.equivalentClass)
    return {str(x) for x in Collection(onto, onto.value(inner, OWL.oneOf))}


@pytest.mark.parametrize("prop, datatype", [
    ("triageClass", "TriageClassCode"), ("predictedSize", "SizeCode"), ("predictedCategory", "CategoryCode"),
])
def test_literal_codes_stay_within_their_declared_values(onto, graphs, prop, datatype):
    allowed = _one_of(onto, LST[datatype])
    assert onto.value(LST[prop], RDFS.range) == LST[datatype]
    for case, g in graphs.items():
        values = {str(o) for o in g.objects(None, LST[prop])}
        assert values <= allowed, (case, values - allowed)


def test_triage_class_codes_are_the_ones_the_code_uses(onto):
    assert _one_of(onto, LST.TriageClassCode) == set(T.CLASSES)


# --- 3. alignment with the paper ------------------------------------------------------

PAPER_CONCEPTS = {
    # paper term (skos:altLabel) -> lst: class
    "landslide": "LandslideConcept",
    "basic landslide information": "BasicInformation",
    "landslide mechanisms": "Mechanism",
    "landslide deformation mechanisms": "DeformationMechanism",
    "litho-geomorphology": "LithoGeomorphology",
    "geological structure": "GeologicalStructure",
    "the role of water": "RoleOfWater",
    "surrounding environment": "SurroundingEnvironment",
    "physical parameters": "PhysicalParameter",
    "stratigraphy": "Stratigraphy",
    "geomorphological features": "GeomorphologicalFeature",
    "signs of deformation": "DeformationSign",
    "intrinsic factors": "IntrinsicFactor",
    "triggering factors": "TriggeringFactor",
    "susceptible body": "ElementAtRisk",
    "landslide body": "LandslideBody",
    "landslide hazard assessment": "HazardAssessment",
}


@pytest.mark.parametrize("label, name", sorted(PAPER_CONCEPTS.items()))
def test_paper_concepts_are_present_and_cited(onto, label, name):
    cls = LST[name]
    assert (cls, RDF.type, OWL.Class) in onto
    assert Literal(label) in set(onto.objects(cls, SKOS.altLabel))
    assert (cls, DCT.source, LST.Luo2024) in onto


def test_tripartite_framework_hangs_under_one_top_concept(onto):
    tops = {LST.BasicInformation, LST.Mechanism, LST.DeformationMechanism}
    assert tops == set(onto.subjects(RDFS.subClassOf, LST.LandslideConcept))


def test_table_1_rule_relations_exist(onto):
    assert (LST.positivelyPromotes, RDFS.subPropertyOf, LST.influences) in onto
    assert (LST.negativelyInhibits, RDFS.subPropertyOf, LST.influences) in onto
    assert (LST.positivelyPromotes, OWL.propertyDisjointWith, LST.negativelyInhibits) in onto


def test_existing_classes_align_with_paper_concepts_through_subclassing(bundles, graphs):
    d, g = bundles["default"], with_ontology(graphs["default"])

    def instances(cls: str) -> set:
        q = f"SELECT DISTINCT ?x WHERE {{ ?x a/rdfs:subClassOf* lst:{cls} }}"
        return {r[0] for r in g.query(q, initNs={"lst": LST, "rdfs": RDFS})}

    assert len(instances("ElementAtRisk")) == len(d.assets)
    assert instances("Landslide") == set(graphs["default"].subjects(RDF.type, LST.PastLandslide))
    assert instances("HazardAssessment") == (
        set(graphs["default"].subjects(RDF.type, LST.TriageResult))
        | set(graphs["default"].subjects(RDF.type, LST.ScreeningResult))
    )
    brienz = with_ontology(graphs["brienz"])
    bodies = {r[0] for r in brienz.query("SELECT ?x WHERE { ?x a/rdfs:subClassOf* lst:LandslideBody }",
                                          initNs={"lst": LST, "rdfs": RDFS})}
    assert bodies and bodies == set(graphs["brienz"].subjects(RDF.type, LST.SlopeCompartment))


# --- rule directions agree with the code --------------------------------------------

ZONE = {"susceptibility": 3, "terrain": "natural_slope", "lat_min": 45.0}
WEATHER = {"rain_72h_mm": 30.0, "dry_days": 0, "antecedent_14d_mm": 20.0}


def _h(pattern=None, zone=None, extra=(), **weather):
    return T.zone_hazard({**ZONE, **(zone or {})}, {**WEATHER, **weather}, pattern, extra_causes=extra)


def _measure_effect(data) -> int:
    base = {r.asset_id: r.hazard for r in T.triage(data, "historical_peak")}
    aid = max(base, key=base.get)
    cut = {r.asset_id: r.hazard for r in T.triage(data, "historical_peak", hazard_reduction={aid: 0.5})}
    return -1 if cut[aid] < base[aid] else 1


def _terrain_effect(pattern) -> int:
    """0 = direction depends on the setting (the paper's Influence rule)."""
    ref = _h(pattern, antecedent_14d_mm=60.0)
    hs = [_h(pattern, zone={"terrain": s}, antecedent_14d_mm=60.0) for s in TRACKED_SETTINGS]
    return 0 if min(hs) < ref < max(hs) else 99


def _sign(a: float, b: float) -> int:
    return (b > a) - (b < a)


def _monotone(values: list[float]) -> int:
    return 1 if values == sorted(values) and values[0] < values[-1] else 99


def code_effects(data, pattern) -> dict[str, int]:
    """Direction in which the code moves hazard when each factor rises: +1, -1, or 0 (either way)."""
    soil = {"colluvium": "Colluvium", "clay": "Clay", "weathered_rock": "WeatheredRock", "bedrock": "Bedrock"}
    effects = {
        "Rain72h": _sign(_h(rain_72h_mm=10.0), _h(rain_72h_mm=100.0)),
        "AntecedentRain14d": _sign(_h(pattern), _h(pattern, antecedent_14d_mm=150.0)),
        "DroughtBeforeStorm": _sign(_h(rain_72h_mm=60.0), _h(rain_72h_mm=60.0, dry_days=T.DROUGHT_DAYS + 5)),
        "Snowmelt": _sign(_h(pattern), _h(pattern, snowmelt=1)),
        "FreezeThaw": _sign(_h(pattern), _h(pattern, freeze_thaw_3d=2)),
        "Earthquake": _sign(_h(pattern), _h(pattern, extra=["earthquake"])),
        "Construction": _sign(_h(pattern), _h(pattern, extra=["construction"])),
        "Susceptibility": _sign(_h(zone={"susceptibility": 2}), _h(zone={"susceptibility": 4})),
        "BlockedDrainage": _sign(0, T.DRAINAGE_BONUS),
        "TensionCracks": _sign(0, T.CRACKS_BONUS),
        "PastLandslideNearby": _sign(0, T.HISTORY_BONUS),
        "VelocityMPerDay": _monotone([h for *_, h in MV.VELOCITY_CLASSES]),
        "MovementAcceleration": _monotone([h for *_, h in MV.STAGES]),
        "PlannedMeasure": _measure_effect(data),
        "TerrainSetting": _terrain_effect(pattern),
    }
    for key, name in soil.items():
        effects[name] = _sign(1.0, T.SOIL_FACTOR[key])
    assert set(soil) == set(T.SOIL_FACTOR), "a soil class in triage.SOIL_FACTOR has no ontology individual"
    assert {"earthquake", "construction"} <= set(EXTRA_CAUSES)
    return effects


def ontology_rules(onto) -> dict[str, int]:
    sign = {LST.positivelyPromotes: 1, LST.negativelyInhibits: -1, LST.influences: 0}
    rules: dict[str, int] = {}
    for p, s in sign.items():
        for subj in onto.subjects(p, LST.LandslideHazard):
            assert lst_name(subj) not in rules, f"{subj} has more than one rule"
            rules[lst_name(subj)] = s
    return rules


def test_every_asserted_rule_points_the_way_the_code_does(onto, bundles):
    effects = code_effects(bundles["default"], load_pattern())
    rules = ontology_rules(onto)
    # Factors whose code effect is neutral must carry no rule; all others must carry one.
    expected = {k: v for k, v in effects.items() if not (v == 0 and k != "TerrainSetting")}
    assert rules == expected


def test_rule_subjects_are_typed_factors(onto):
    factor_types = {LST.IntrinsicFactor, LST.TriggeringFactor, LST.Factor}
    for name in ontology_rules(onto):
        types = set(onto.objects(LST[name], RDF.type))
        assert types & factor_types, name


# --- what the website shows -------------------------------------------------------

def test_website_summary_lists_every_paper_concept_and_rule(onto):
    s = summary(onto)
    assert [b["name"] for b in s["branches"]] == [
        "Basic landslide information", "Landslide mechanism", "Landslide deformation mechanism"]
    shown = {sub["name"] for b in s["branches"] for sub in b["subs"]}
    for name in ("Role of water", "Stratigraphy", "Geological structure", "Sign of deformation"):
        assert name in shown
    assert {(r["factor"], r["rule"]) for r in s["rules"]} == {
        (str(onto.value(LST[n], RDFS.label)), {1: "promotes", -1: "inhibits", 0: "influences"}[v])
        for n, v in ontology_rules(onto).items()}
    assert {"ours": "lst:RoadSegment", "paper": "susceptible body"} in s["aligned"]
    assert s["file"] == "graph/lst.ttl"


if __name__ == "__main__" and "--update-golden" in sys.argv:
    GOLDEN.parent.mkdir(exist_ok=True)
    GOLDEN.write_text(json.dumps(snapshot(), indent=1, sort_keys=True), encoding="utf-8")
    print(f"wrote {GOLDEN}")
