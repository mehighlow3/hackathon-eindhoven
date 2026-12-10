"""Build the website: python -m landslide_triage build  ->  build/site/

The site is static HTML, CSS and JavaScript plus data/bundle.js written here.
The browser runs its own copy of the exact same model and predictive pattern
(web/js/model.js mirrors pattern.py, triage.py, screening.py, guardrails.py,
and whatif.py), AND can also query the live Open-Meteo Forecast API directly.

One site per real case:
- config/sources.toml -> build/site/ (Global Catalog & Live Forecast)
- config/cases/brienz.toml -> build/site/brienz/
- config/cases/modigliana.toml -> build/site/modigliana/
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
from dataclasses import asdict
from pathlib import Path

from . import triage as T
from .graph import QUERIES, build_graph, run_query
from .guardrails import ACTIVE_STORM_MM, RULES
from .movement import compartment_state, scenario_date
from .ontology import ONTOLOGY_PATH, reason
from .ontology import summary as ontology_summary
from .policies import CITIZEN_MESSAGE, POLICIES, ROLES
from .screening import FULL_EXPOSURE_PEOPLE, screen
from .sources import ROOT, DataBundle, case_configs, load_all, read_case
from .whatif import budget_steps, plan, unit

WEB = Path(__file__).parent / "web"
QUERY_NAMES = ("europe_hotspots", "red_assets", "evidence")


def constants(data: DataBundle | None = None) -> dict:
    """Every number the browser model needs, read from the Python modules."""
    data = data or DataBundle(region={}, sources={})
    return {
        "RAIN_THRESHOLD_MM": T.RAIN_THRESHOLD_MM,
        "DROUGHT_DAYS": T.DROUGHT_DAYS,
        "DROUGHT_AMPLIFIER": T.DROUGHT_AMPLIFIER,
        "DROUGHT_MIN_RAIN_MM": T.DROUGHT_MIN_RAIN_MM,
        "SOIL_FACTOR": T.SOIL_FACTOR,
        "BOREHOLE_RADIUS_KM": T.BOREHOLE_RADIUS_KM,
        "HISTORY_RADIUS_KM": T.HISTORY_RADIUS_KM,
        "HISTORY_BONUS": T.HISTORY_BONUS,
        "CRACKS_BONUS": T.CRACKS_BONUS,
        "DRAINAGE_BONUS": T.DRAINAGE_BONUS,
        "NEIGHBOUR_WEIGHT": T.NEIGHBOUR_WEIGHT,
        "RED_HAZARD": T.RED_HAZARD,
        "RED_RISK": T.RED_RISK,
        "AMBER_HAZARD": T.AMBER_HAZARD,
        "AMBER_RISK": T.AMBER_RISK,
        "HAZARD_GRADES": [list(g) for g in T.HAZARD_GRADES],
        "TODAY": T.TODAY.isoformat(),
        "FULL_EXPOSURE_PEOPLE": FULL_EXPOSURE_PEOPLE,
        "ACTIVE_STORM_MM": ACTIVE_STORM_MM,
        "BUDGET_STEPS": budget_steps(data),
        "UNIT": unit(data),
        "MOVEMENT_FRESH_DAYS": T.MOVEMENT_FRESH_DAYS,
    }


def _rain_by_scenario(rows: list[dict], key: str, order: list[str], sids: list[str]) -> dict:
    """{scenario: {rain, dry, ant14, ft, melt}} aligned with `order` (cell or zone ids)."""
    out = {}
    for sid in sids:
        by_id = {r[key]: r for r in rows if r["scenario_id"] == sid}
        out[sid] = {
            "rain": [by_id[i]["rain_72h_mm"] for i in order],
            "dry": [by_id[i]["dry_days"] for i in order],
            "ant14": [by_id[i].get("antecedent_14d_mm", 0.0) for i in order],
            "ft": [by_id[i].get("freeze_thaw_3d", 0) for i in order],
            "melt": [by_id[i].get("snowmelt", 0) for i in order],
        }
    return out


def reference(data: DataBundle, sid: str) -> dict:
    """This pipeline's results for one preset scenario, for the browser's model check."""
    cells = screen(data, sid)
    assets = {}
    for shared in (True, False):
        assets["shared" if shared else "open"] = [
            [
                r.asset_id, r.triage_class, r.hazard, r.risk, r.confidence,
                r.prediction.get("top_category", ""), r.prediction.get("active_cause", ""),
            ]
            for r in T.triage(data, sid, use_shared_inspections=shared)
        ]
    plans = {}
    for budget in budget_steps(data):
        for guard in (True, False):
            p = plan(data, sid, budget, guardrails=guard)
            plans[f"{budget}/{'guarded' if guard else 'unguarded'}"] = {
                "spent": p.spent, "risk_before": p.risk_before, "risk_after": p.risk_after,
                "red_after": p.red_after, "amber_after": p.amber_after,
                "picks": sorted(f"{x['asset_id']}:{x['measure_id']}" for x in p.picks),
            }
    return {
        "cell_classes": "".join(r.triage_class[0] for r in cells),
        "cell_hazard": [r.hazard for r in cells],
        "assets": assets,
        "plans": plans,
    }


def linked_data(data: DataBundle, sid: str, graph_dir: Path) -> dict:
    """Write this scenario's graphs as Turtle and run the SPARQL queries the site shows.

    The published file holds the data graph, the ontology and what its rules infer;
    the queries run on the data graph alone, as before.
    """
    out = {"triples": {}, "published": {}}
    for shared in (True, False):
        name = f"{sid}_{'shared' if shared else 'open-only'}.ttl"
        g = build_graph(data, sid, T.triage(data, sid, use_shared_inspections=shared), shared,
                        screening=screen(data, sid))
        published = reason(g)
        published.serialize(graph_dir / name, format="turtle")
        out["triples"]["shared" if shared else "open"] = len(g)
        out["published"]["shared" if shared else "open"] = len(published)
        if shared:
            for q in QUERY_NAMES:
                out[q] = run_query(g, q)
    return out


def scenario_meta(data: DataBundle) -> list[dict]:
    labels = {r["scenario_id"]: r.get("label", r["scenario_id"]) for r in data.scenarios}
    listed = {s["id"]: s for s in data.case.get("scenario", [])}
    out = []
    for sid in data.scenario_ids():
        m = listed.get(sid, {})
        out.append({
            "id": sid,
            "kind": m.get("kind", "forecast" if sid in ("live_forecast", "peak_7d") else "history"),
            "label": m.get("label", labels.get(sid, sid)),
            "short": m.get("short", labels.get(sid, sid)),
            "sub": m.get("sub", ""),
            "icon": m.get("icon", "rain"),
            "desc": m.get("desc", ""),
            "date": str(m.get("date", "")),
            "declared": m.get("declared", ""),
            "eval": {
                "observed": m.get("eval_observed", ""),
                "predicted": m.get("eval_predicted", ""),
                "score": m.get("eval_score", None),
                "label": m.get("eval_label", ""),
                "bars": m.get("eval_bars", []),
            } if m.get("eval_observed") else None,
        })
    return out


def zone_movement_by_scenario(data: DataBundle, zone_ids: list[str]) -> dict:
    out = {}
    for sid in data.scenario_ids():
        zh = T.zone_hazards(data, sid)
        out[sid] = [zh[z]["movement"] for z in zone_ids]
    return out


def compartment_states(data: DataBundle) -> dict:
    out = {}
    for sid in data.scenario_ids():
        on = scenario_date(data, sid)
        out[sid] = {
            c["compartment_id"]: compartment_state(data, c["compartment_id"], on) if on else None
            for c in data.compartments
        }
    return out


def compartment_outlines(data: DataBundle) -> list[dict]:
    out = []
    for c in data.compartments:
        cid = c["compartment_id"]
        edges: dict[tuple, int] = {}
        for z in data.zones:
            if cid not in z.get("compartments", []):
                continue
            a, b, cc, d = z["lon_min"], z["lat_min"], z["lon_max"], z["lat_max"]
            for e in (((a, b), (cc, b)), ((cc, b), (cc, d)), ((a, d), (cc, d)), ((a, b), (a, d))):
                edges[e] = edges.get(e, 0) + 1
        lines = [[list(p), list(q)] for (p, q), n in edges.items() if n == 1]
        out.append({**c, "outline": lines})
    return out


def payload(data: DataBundle, graph_dir: Path, cases: list[dict] | None = None) -> dict:
    cell_ids = [c["cell_id"] for c in data.europe_cells]
    zone_ids = [z["zone_id"] for z in data.zones]
    sids = data.scenario_ids()
    case = {k: v for k, v in data.case.items() if k != "scenario"}
    return {
        "meta": {
            "today": T.TODAY.isoformat(),
            "example": any(s.is_example for s in data.sources.values()),
            "exampleLayers": [k for k, s in data.sources.items() if s.is_example],
            "forecastMeta": (data.forecast_daily or {}).get("meta", {}),
        },
        "case": case,
        "cases": cases or [],
        "constants": constants(data),
        "pattern": data.pattern,
        "forecastDaily": data.forecast_daily,
        "region": data.region,
        "pilot": data.pilot,
        "scenarios": scenario_meta(data),
        "cells": {
            "id": cell_ids,
            "lat": [c["lat_min"] for c in data.europe_cells],
            "lon": [c["lon_min"] for c in data.europe_cells],
            "susc": [c["susceptibility"] for c in data.europe_cells],
            "pop": [c["population"] for c in data.europe_cells],
            "near": [c["near"] for c in data.europe_cells],
            "country": [c.get("country", "") for c in data.europe_cells],
            "terrain": [c.get("terrain", "natural_slope") for c in data.europe_cells],
            "events": [c.get("event_count", 0) for c in data.europe_cells],
            "fatalities": [c.get("fatalities", 0) for c in data.europe_cells],
            "topCause": [c.get("top_cause", "downpour") for c in data.europe_cells],
            "topCat": [c.get("top_category", "landslide") for c in data.europe_cells],
            "elev": [c.get("elevation_m", 0.0) for c in data.europe_cells],
        },
        "cellRain": _rain_by_scenario(data.europe_rain, "cell_id", cell_ids, sids),
        "zones": data.zones,
        "zoneRain": _rain_by_scenario(data.scenarios, "zone_id", zone_ids, sids),
        "zoneMove": zone_movement_by_scenario(data, zone_ids),
        "compState": compartment_states(data),
        "compartments": compartment_outlines(data),
        "movement": data.movement,
        "assets": data.assets,
        "boreholes": data.boreholes,
        "landslides": data.landslides,
        "inspections": data.inspections,
        "measures": data.measures,
        "policies": POLICIES,
        "roles": ROLES,
        "rules": RULES,
        "citizen": [[t, c, msg] for (t, c), msg in CITIZEN_MESSAGE.items()],
        "sources": {k: asdict(v) for k, v in data.sources.items()},
        "queries": {q: (QUERIES / f"{q}.rq").read_text(encoding="utf-8") for q in QUERY_NAMES},
        "linked": {sid: linked_data(data, sid, graph_dir) for sid in sids},
        "ontology": ontology_summary(),
        "reference": {sid: reference(data, sid) for sid in sids},
    }


def case_list(root: Path = ROOT) -> list[dict]:
    out = []
    for i, path in enumerate(case_configs(root)):
        c = read_case(path)
        cid = c.get("id", path.stem)
        out.append({
            "id": cid,
            "name": c.get("name", cid),
            "short": c.get("short", c.get("name", cid)),
            "country": c.get("country", ""),
            "tagline": c.get("tagline", ""),
            "path": "" if i == 0 else f"{cid}/",
        })
    return out


def build_all(root: Path = ROOT, out_dir: Path | None = None) -> list[Path]:
    out = out_dir or root / "build" / "site"
    cases = case_list(root)
    return [
        build(root, out / c["path"] if c["path"] else out, config=path, cases=cases)
        for c, path in zip(cases, case_configs(root))
    ]


def build(
    root: Path = ROOT,
    out_dir: Path | None = None,
    config: Path | None = None,
    cases: list[dict] | None = None,
) -> Path:
    data = load_all(root, config)
    out = out_dir or root / "build" / "site"
    shutil.copytree(WEB, out, dirs_exist_ok=True)
    graph_dir = out / "graph"
    graph_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ONTOLOGY_PATH, graph_dir / ONTOLOGY_PATH.name)
    csv_dir = out / "data" / "csv"
    csv_dir.mkdir(parents=True, exist_ok=True)
    for info in data.sources.values():
        src = root / info.path
        if src.suffix in (".csv", ".json") and src.exists():
            shutil.copy2(src, csv_dir / src.name)
    body = json.dumps(payload(data, graph_dir, cases), separators=(",", ":"), ensure_ascii=False)
    (out / "data" / "bundle.js").write_text(
        "/* Generated by python -m landslide_triage build. Do not edit. */\nwindow.LST_DATA = " + body + ";\n",
        encoding="utf-8",
    )
    _stamp_assets(out)
    return out / "index.html"


def _stamp_assets(out: Path) -> None:
    index = out / "index.html"

    def stamp(m: re.Match) -> str:
        f = out / m.group(2)
        if not f.is_file():
            return m.group(0)
        return f'{m.group(1)}{m.group(2)}?v={hashlib.sha1(f.read_bytes()).hexdigest()[:10]}"'

    html = re.sub(r'((?:src|href)=")((?:css|js|data|vendor|img)/[^"?]+)"', stamp, index.read_text(encoding="utf-8"))
    index.write_text(html, encoding="utf-8")
