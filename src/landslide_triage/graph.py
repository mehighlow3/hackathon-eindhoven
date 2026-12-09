"""The knowledge graph: every real input, inferred pattern, policy and triage result as Linked Data.

Vocabularies: GeoSPARQL (geometry), SOSA (weather & velocity observations), PROV-O
(where a result came from), ODRL (usage policy on sensitive inspections), DCTERMS
(dataset metadata), plus lst: for domain terms including predicted landslide outcomes.
"""

from __future__ import annotations

from pathlib import Path

from rdflib import BNode, Graph, Literal, Namespace, URIRef
from rdflib.namespace import DCTERMS, PROV, RDF, RDFS, XSD

from .policies import POLICIES
from .screening import CellResult
from .sources import DataBundle
from .triage import TODAY, TriageResult

LST = Namespace("https://example.org/landslide-triage/def#")
ID = Namespace("https://example.org/landslide-triage/id/")
GEO = Namespace("http://www.opengis.net/ont/geosparql#")
SOSA = Namespace("http://www.w3.org/ns/sosa/")
ODRL = Namespace("http://www.w3.org/ns/odrl/2/")
QUERIES = Path(__file__).parent / "queries"

TYPE_CLASS = {
    "road_segment": LST.RoadSegment,
    "bridge": LST.Bridge,
    "settlement": LST.Settlement,
    "building": LST.Building,
    "railway_segment": LST.RailwaySegment,
}


def _wkt(g: Graph, node: URIRef, wkt: str) -> None:
    geom = URIRef(str(node) + "/geometry")
    g.add((node, GEO.hasGeometry, geom))
    g.add((geom, RDF.type, GEO.Geometry))
    g.add((geom, GEO.asWKT, Literal(wkt, datatype=GEO.wktLiteral)))


def evidence_uri(layer: str, record_id: str, scenario_id: str) -> URIRef:
    if layer == "scenarios":
        return ID[f"observation/{record_id}"]
    if layer == "movement":
        return ID[f"movement/{record_id}"]
    if layer == "pattern":
        return ID[f"pattern/{record_id}"]
    return ID[f"{layer}/{record_id}"]


EUROPE_LAYERS = ("europe_cells", "europe_rain", "forecast_daily")


def build_graph(
    data: DataBundle,
    scenario_id: str,
    results: list[TriageResult],
    shared: bool,
    screening: list[CellResult] | None = None,
) -> Graph:
    """Build the RDF knowledge graph for one scenario (Level 1 + Level 2 + inferred pattern)."""
    g = Graph()
    for prefix, ns in (("lst", LST), ("id", ID), ("geo", GEO), ("sosa", SOSA), ("odrl", ODRL), ("prov", PROV), ("dct", DCTERMS)):
        g.bind(prefix, ns)

    for layer, s in data.sources.items():
        ds = ID[f"dataset/{layer}"]
        g.add((ds, RDF.type, PROV.Entity))
        g.add((ds, DCTERMS.title, Literal(s.dataset)))
        g.add((ds, DCTERMS.publisher, Literal(s.publisher)))
        g.add((ds, DCTERMS.issued, Literal(s.date, datatype=XSD.date)))
        g.add((ds, DCTERMS.license, Literal(s.licence)))
        g.add((ds, LST.status, Literal(s.status)))
        if s.real_candidate:
            g.add((ds, LST.realCandidate, Literal(s.real_candidate)))

    for z in data.zones:
        n = ID[f"zones/{z['zone_id']}"]
        g.add((n, RDF.type, LST.HazardZone))
        g.add((n, LST.susceptibilityClass, Literal(z["susceptibility"], datatype=XSD.integer)))
        g.add((n, LST.slopeDeg, Literal(z["slope_deg"], datatype=XSD.integer)))
        g.add((n, LST.terrainSetting, Literal(z.get("terrain", "natural_slope"))))
        g.add((n, PROV.wasDerivedFrom, ID["dataset/zones"]))
        g.add((n, RDFS.label, Literal(f"Susceptibility zone {z['zone_id']}")))
        a, b, c, d = z["lon_min"], z["lat_min"], z["lon_max"], z["lat_max"]
        _wkt(g, n, f"POLYGON(({a} {b}, {c} {b}, {c} {d}, {a} {d}, {a} {b}))")

    for r in (r for r in data.scenarios if r["scenario_id"] == scenario_id):
        n = ID[f"observation/{scenario_id}/{r['zone_id']}"]
        g.add((n, RDF.type, SOSA.Observation))
        g.add((n, SOSA.hasFeatureOfInterest, ID[f"zones/{r['zone_id']}"]))
        g.add((n, SOSA.observedProperty, LST.Rain72h))
        g.add((n, SOSA.hasSimpleResult, Literal(r["rain_72h_mm"], datatype=XSD.decimal)))
        g.add((n, LST.dryDaysBefore, Literal(r["dry_days"], datatype=XSD.decimal)))
        g.add((n, LST.antecedentRain14dMm, Literal(r.get("antecedent_14d_mm", 0.0), datatype=XSD.decimal)))
        g.add((n, LST.scenario, Literal(scenario_id)))
        g.add((n, RDFS.label, Literal(f"Weather at {r['zone_id']}")))
        g.add((n, PROV.wasDerivedFrom, ID["dataset/scenarios"]))

    _add_movement(g, data, scenario_id)

    for a in data.assets:
        n = ID[f"assets/{a['asset_id']}"]
        g.add((n, RDF.type, TYPE_CLASS[a["type"]]))
        g.add((n, RDFS.label, Literal(a["name"])))
        g.add((n, LST.criticality, Literal(a["criticality"], datatype=XSD.decimal)))
        g.add((n, LST.population, Literal(int(a["population"]), datatype=XSD.integer)))
        g.add((n, LST.owner, Literal(a["owner"])))
        g.add((n, LST.terrainSetting, Literal(a.get("terrain", "natural_slope"))))
        g.add((n, PROV.wasDerivedFrom, ID["dataset/assets"]))
        if a.get("lat2", "") != "":
            _wkt(g, n, f"LINESTRING({a['lon']} {a['lat']}, {a['lon2']} {a['lat2']})")
        else:
            _wkt(g, n, f"POINT({a['lon']} {a['lat']})")

    for b in data.boreholes:
        n = ID[f"boreholes/{b['borehole_id']}"]
        g.add((n, RDF.type, LST.Borehole))
        g.add((n, RDFS.label, Literal(f"Borehole {b['borehole_id']}")))
        g.add((n, LST.soilClass, Literal(b["soil"])))
        g.add((n, LST.depthToBedrockM, Literal(b["depth_to_bedrock_m"], datatype=XSD.decimal)))
        g.add((n, RDFS.seeAlso, URIRef(b["record_url"])))
        g.add((n, PROV.wasDerivedFrom, ID["dataset/boreholes"]))
        _wkt(g, n, f"POINT({b['lon']} {b['lat']})")

    # Keep graph concise: add all landslides for valleys (<=120) or those referenced as evidence
    referenced_ls = {ev.record_id for r in results for ev in r.evidence if ev.kind == "landslide"}
    ls_to_emit = data.landslides if len(data.landslides) <= 120 else [e for e in data.landslides if e["event_id"] in referenced_ls]
    for e in ls_to_emit:
        n = ID[f"landslides/{e['event_id']}"]
        g.add((n, RDF.type, LST.PastLandslide))
        g.add((n, RDFS.label, Literal(f"Past landslide {e['event_id']}")))
        if e.get("date"):
            g.add((n, DCTERMS.date, Literal(e["date"], datatype=XSD.date)))
        g.add((n, LST.kind, Literal(e["kind"])))
        if e.get("trigger"):
            g.add((n, LST.cause, Literal(e["trigger"])))
        if e.get("setting"):
            g.add((n, LST.terrainSetting, Literal(e["setting"])))
        if e.get("record_url"):
            g.add((n, RDFS.seeAlso, URIRef(e["record_url"])))
        g.add((n, PROV.wasDerivedFrom, ID["dataset/landslides"]))
        _wkt(g, n, f"POINT({e['lon']} {e['lat']})")

    for p in POLICIES:
        pol = ID[f"policy/{p['uid']}"]
        perm, cons, duty = BNode(), BNode(), BNode()
        g.add((pol, RDF.type, ODRL.Agreement))
        g.add((pol, ODRL.permission, perm))
        g.add((perm, ODRL.target, ID[f"dataset/{p['target']}"]))
        g.add((perm, ODRL.assigner, Literal(p["assigner"])))
        g.add((perm, ODRL.assignee, Literal(p["assignee"])))
        g.add((perm, ODRL.action, ODRL.use))
        g.add((perm, ODRL.constraint, cons))
        g.add((cons, ODRL.leftOperand, ODRL.purpose))
        g.add((cons, ODRL.operator, ODRL.eq))
        g.add((cons, ODRL.rightOperand, Literal(p["constraint"]["purpose"])))
        g.add((perm, ODRL.duty, duty))
        g.add((duty, RDFS.comment, Literal(p["duty"])))

    if shared:
        for i in data.inspections:
            n = ID[f"inspections/{i['inspection_id']}"]
            g.add((n, RDF.type, LST.Inspection))
            g.add((n, RDFS.label, Literal(f"Inspection {i['inspection_id']}")))
            g.add((n, LST.ofAsset, ID[f"assets/{i['asset_id']}"]))
            g.add((n, DCTERMS.date, Literal(i["date"], datatype=XSD.date)))
            g.add((n, LST.cracksObserved, Literal(i["cracks_observed"])))
            g.add((n, LST.drainageBlocked, Literal(i["drainage_blocked"])))
            g.add((n, LST.sharedUnder, ID["policy/policy-inspections-safety"]))
            g.add((n, PROV.wasDerivedFrom, ID["dataset/inspections"]))

    act = ID[f"activity/triage/{scenario_id}/{'shared' if shared else 'open-only'}"]
    g.add((act, RDF.type, PROV.Activity))
    g.add((act, PROV.endedAtTime, Literal(f"{TODAY.isoformat()}T16:00:00", datatype=XSD.dateTime)))
    g.add((act, LST.method, Literal("Empirical terrain-weather-cause predictive triage (NASA GLC + Open-Meteo ERA5)")))
    for layer in data.sources:
        if layer in EUROPE_LAYERS or (layer == "inspections" and not shared):
            continue
        g.add((act, PROV.used, ID[f"dataset/{layer}"]))

    seen_patterns: set[str] = set()
    for r in results:
        n = ID[f"results/{scenario_id}/{r.asset_id}"]
        g.add((n, RDF.type, LST.TriageResult))
        g.add((n, LST.forAsset, ID[f"assets/{r.asset_id}"]))
        g.add((n, LST.triageClass, Literal(r.triage_class)))
        g.add((n, LST.hazard, Literal(r.hazard, datatype=XSD.decimal)))
        g.add((n, LST.risk, Literal(r.risk, datatype=XSD.decimal)))
        g.add((n, LST.confidence, Literal(r.confidence, datatype=XSD.decimal)))
        if r.prediction:
            g.add((n, LST.activeCause, Literal(r.prediction["active_cause"])))
            g.add((n, LST.predictedCategory, Literal(r.prediction["top_category"])))
            g.add((n, LST.predictedSize, Literal(r.prediction["top_size"])))
            g.add((n, LST.relativeRisk, Literal(r.prediction["relative_risk"], datatype=XSD.decimal)))
            g.add((n, LST.fatalRisk, Literal(r.prediction["fatal_risk"], datatype=XSD.decimal)))
        g.add((n, PROV.wasGeneratedBy, act))
        for ev in r.evidence:
            src = evidence_uri(ev.layer, ev.record_id, scenario_id)
            if ev.kind == "pattern" and ev.record_id not in seen_patterns:
                seen_patterns.add(ev.record_id)
                g.add((src, RDF.type, LST.PredictivePattern))
                g.add((src, RDFS.label, Literal(ev.label)))
                g.add((src, PROV.wasDerivedFrom, ID[f"dataset/{ev.layer}"]))
            q = BNode()
            g.add((n, PROV.wasDerivedFrom, src))
            g.add((n, PROV.qualifiedDerivation, q))
            g.add((q, RDF.type, PROV.Derivation))
            g.add((q, PROV.entity, src))
            g.add((q, LST.kind, Literal(ev.kind)))
            g.add((q, RDFS.comment, Literal(ev.value)))
    if screening:
        _add_screening(g, data, scenario_id, screening)
    return g


STAGE_TERMS = {
    "initial deformation": LST.InitialDeformation,
    "uniform deformation": LST.UniformDeformation,
    "accelerated deformation": LST.AcceleratedDeformation,
}


def _add_movement(g: Graph, data: DataBundle, scenario_id: str) -> None:
    from .movement import compartment_state, paper_stage, scenario_date
    on = scenario_date(data, scenario_id)
    if on is None:
        return
    for c in data.compartments:
        n = ID[f"compartments/{c['compartment_id']}"]
        g.add((n, RDF.type, LST.SlopeCompartment))
        g.add((n, RDFS.label, Literal(c["name"])))
        g.add((n, PROV.wasDerivedFrom, ID["dataset/compartments"]))
        state = compartment_state(data, c["compartment_id"], on)
        if state and state["stage"]:
            g.add((n, LST.deformationStage, STAGE_TERMS[paper_stage(state["stage"])]))
        for z in data.zones:
            if c["compartment_id"] in z.get("compartments", []):
                g.add((n, LST.reaches, ID[f"zones/{z['zone_id']}"]))
    for r in data.movement:
        if r["date"] > on.isoformat():
            continue
        n = ID[f"movement/{r['compartment_id']}/{r['date']}"]
        g.add((n, RDF.type, SOSA.Observation))
        g.add((n, SOSA.hasFeatureOfInterest, ID[f"compartments/{r['compartment_id']}"]))
        g.add((n, SOSA.observedProperty, LST.VelocityMPerDay))
        g.add((n, SOSA.hasSimpleResult, Literal(r["velocity_m_per_day"], datatype=XSD.decimal)))
        g.add((n, SOSA.resultTime, Literal(r["date"], datatype=XSD.date)))
        g.add((n, RDFS.label, Literal(f"Velocity of {r['compartment_id']} on {r['date']}: {r.get('reported', '')}")))
        if r.get("url"):
            g.add((n, RDFS.seeAlso, URIRef(r["url"])))
        g.add((n, PROV.wasDerivedFrom, ID["dataset/movement"]))


def _add_screening(g: Graph, data: DataBundle, scenario_id: str, screening: list[CellResult]) -> None:
    act = ID[f"activity/screening/{scenario_id}"]
    g.add((act, RDF.type, PROV.Activity))
    g.add((act, LST.method, Literal("Catalog-inferred terrain-weather screening (NASA GLC + Open-Meteo)")))
    for layer in ("europe_cells", "europe_rain"):
        if layer in data.sources:
            g.add((act, PROV.used, ID[f"dataset/{layer}"]))
    cells = {c["cell_id"]: c for c in data.europe_cells}
    for r in screening:
        if r.triage_class == "GREEN" and not r.has_pilot:
            continue
        c = cells[r.cell_id]
        n = ID[f"cells/{r.cell_id}"]
        g.add((n, RDF.type, LST.ScreeningCell))
        g.add((n, RDFS.label, Literal(f"Cell {r.cell_id} ({c['near']})")))
        g.add((n, LST.meanSusceptibility, Literal(c["susceptibility"], datatype=XSD.decimal)))
        g.add((n, LST.population, Literal(c["population"], datatype=XSD.integer)))
        g.add((n, LST.terrainSetting, Literal(c.get("terrain", "natural_slope"))))
        g.add((n, PROV.wasDerivedFrom, ID["dataset/europe_cells"]))
        a, b, cc, d = c["lon_min"], c["lat_min"], c["lon_max"], c["lat_max"]
        _wkt(g, n, f"POLYGON(({a} {b}, {cc} {b}, {cc} {d}, {a} {d}, {a} {b}))")
        res = ID[f"screening/{scenario_id}/{r.cell_id}"]
        g.add((res, RDF.type, LST.ScreeningResult))
        g.add((res, LST.forCell, n))
        g.add((res, LST.triageClass, Literal(r.triage_class)))
        g.add((res, LST.hazard, Literal(r.hazard, datatype=XSD.decimal)))
        g.add((res, LST.risk, Literal(r.risk, datatype=XSD.decimal)))
        g.add((res, LST.rain72hMm, Literal(r.rain_72h_mm, datatype=XSD.decimal)))
        if r.prediction:
            g.add((res, LST.predictedCategory, Literal(r.prediction["top_category"])))
            g.add((res, LST.activeCause, Literal(r.prediction["active_cause"])))
        g.add((res, PROV.wasGeneratedBy, act))
        if r.has_pilot:
            g.add((n, LST.hasPilot, Literal(data.pilot["name"])))
            for asset in data.assets:
                g.add((n, GEO.sfContains, ID[f"assets/{asset['asset_id']}"]))


def run_query(g: Graph, name: str, **bindings) -> list[dict]:
    text = (QUERIES / f"{name}.rq").read_text(encoding="utf-8")
    init = {k: (v if isinstance(v, (URIRef, Literal)) else Literal(v)) for k, v in bindings.items()}
    rows = g.query(text, initBindings=init)
    return [{str(k): (str(v) if v is not None else "") for k, v in row.asdict().items()} for row in rows]


def evidence_by_asset(g: Graph) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for row in run_query(g, "evidence"):
        aid = row["asset"].rsplit("/", 1)[-1]
        out.setdefault(aid, []).append(row)
    return out
