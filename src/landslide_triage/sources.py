"""Load every data layer named in config/sources.toml (or config/cases/<case>.toml).

Every layer loads real data from CSV/JSON files in data/. Optional meteorological
fields (antecedent_14d_mm, freeze_thaw_3d, snowmelt) and terrain/catalog attributes
default cleanly when a historical case file does not supply them.
"""

from __future__ import annotations

import csv
import json
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / "config" / "sources.toml"


@dataclass
class SourceInfo:
    """Where a layer came from; becomes PROV metadata and the evidence shown on screen."""
    layer: str
    status: str
    path: str
    dataset: str
    publisher: str
    date: str
    licence: str
    real_candidate: str = ""

    @property
    def is_example(self) -> bool:
        return self.status == "example"


@dataclass
class DataBundle:
    region: dict
    sources: dict[str, SourceInfo]
    pilot: dict = field(default_factory=dict)
    case: dict = field(default_factory=dict)
    europe_cells: list[dict] = field(default_factory=list)
    europe_rain: list[dict] = field(default_factory=list)
    zones: list[dict] = field(default_factory=list)
    scenarios: list[dict] = field(default_factory=list)
    assets: list[dict] = field(default_factory=list)
    boreholes: list[dict] = field(default_factory=list)
    landslides: list[dict] = field(default_factory=list)
    inspections: list[dict] = field(default_factory=list)
    measures: list[dict] = field(default_factory=list)
    compartments: list[dict] = field(default_factory=list)
    movement: list[dict] = field(default_factory=list)
    pattern: dict = field(default_factory=dict)
    forecast_daily: dict = field(default_factory=dict)

    def scenario_ids(self) -> list[str]:
        """Scenario ids in the order the case lists them (else the order of the scenarios file)."""
        listed = [s["id"] for s in self.case.get("scenario", [])]
        return listed or list(dict.fromkeys(r["scenario_id"] for r in self.scenarios))


def read_config(path: Path = CONFIG) -> tuple[dict, dict, dict[str, SourceInfo]]:
    cfg = tomllib.loads(path.read_text(encoding="utf-8"))
    region = cfg.pop("region")
    pilot = cfg.pop("pilot")
    cfg.pop("case", None)
    sources = {k: SourceInfo(layer=k, **v) for k, v in cfg.items()}
    return region, pilot, sources


def _csv(info: SourceInfo, root: Path) -> list[dict]:
    with (root / info.path).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def _num(rows: list[dict], *names: str, kind=float, default=None) -> list[dict]:
    for r in rows:
        for n in names:
            v = r.get(n, "")
            if v != "" and v is not None:
                r[n] = kind(float(v)) if kind is int else kind(v)
            elif default is not None:
                r[n] = default
    return rows


def load_europe_cells(info: SourceInfo, root: Path) -> list[dict]:
    rows = _num(_csv(info, root), "lat_min", "lat_max", "lon_min", "lon_max", "susceptibility")
    _num(rows, "population", "event_count", "fatalities", kind=int, default=0)
    _num(rows, "elevation_m", kind=float, default=0.0)
    for r in rows:
        r.setdefault("country", "")
        r.setdefault("terrain", "natural_slope")
        r.setdefault("top_cause", "downpour")
        r.setdefault("top_category", "landslide")
    return rows


def load_europe_rain(info: SourceInfo, root: Path) -> list[dict]:
    rows = _num(_csv(info, root), "rain_72h_mm", "dry_days")
    _num(rows, "antecedent_14d_mm", kind=float, default=0.0)
    _num(rows, "freeze_thaw_3d", "snowmelt", kind=int, default=0)
    return rows


def load_zones(info: SourceInfo, root: Path) -> list[dict]:
    rows = _num(_csv(info, root), "col", "row", "susceptibility", "slope_deg", kind=int)
    _num(rows, "lat_min", "lat_max", "lon_min", "lon_max")
    _num(rows, "elevation_m", kind=float, default=0.0)
    for r in rows:
        r["compartments"] = (r.get("compartments") or "").split()
        r.setdefault("terrain", "natural_slope")
    return rows


def load_scenarios(info: SourceInfo, root: Path) -> list[dict]:
    rows = _num(_csv(info, root), "rain_72h_mm", "dry_days")
    _num(rows, "antecedent_14d_mm", kind=float, default=0.0)
    _num(rows, "freeze_thaw_3d", "snowmelt", kind=int, default=0)
    return rows


def load_assets(info: SourceInfo, root: Path) -> list[dict]:
    rows = _num(_csv(info, root), "lat", "lon", "lat2", "lon2", "criticality", "population")
    default_terrain = {
        "road_segment": "above_road",
        "bridge": "above_river",
        "railway_segment": "above_road",
        "settlement": "urban",
        "building": "urban",
    }
    for r in rows:
        if not r.get("terrain"):
            r["terrain"] = default_terrain.get(r["type"], "natural_slope")
    return rows


def load_boreholes(info: SourceInfo, root: Path) -> list[dict]:
    return _num(_csv(info, root), "lat", "lon", "depth_to_bedrock_m")


def load_landslides(info: SourceInfo, root: Path) -> list[dict]:
    rows = _num(_csv(info, root), "lat", "lon")
    _num(rows, "fatalities", kind=int, default=0)
    for r in rows:
        r.setdefault("trigger", "")
        r.setdefault("setting", "")
        r.setdefault("size", "")
    return rows


def load_inspections(info: SourceInfo, root: Path) -> list[dict]:
    rows = _csv(info, root)
    for r in rows:
        r["cracks_observed"] = r["cracks_observed"].lower() == "true"
        r["drainage_blocked"] = r["drainage_blocked"].lower() == "true"
    return rows


def load_measures(info: SourceInfo, root: Path) -> list[dict]:
    rows = _num(_csv(info, root), "cost_eur", "hazard_reduction")
    for r in rows:
        r["applies_to"] = r["applies_to"].split()
    return rows


def load_compartments(info: SourceInfo, root: Path) -> list[dict]:
    return _csv(info, root)


def load_movement(info: SourceInfo, root: Path) -> list[dict]:
    return _num(_csv(info, root), "velocity_m_per_day")


def load_pattern_layer(info: SourceInfo, root: Path) -> dict:
    p = root / info.path
    if p.exists():
        return json.loads(p.read_text(encoding="utf-8"))
    from .pattern import fit_pattern
    return fit_pattern(out_json=p)


def load_forecast_daily(info: SourceInfo, root: Path) -> dict:
    p = root / info.path
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


LOADERS = {
    "europe_cells": load_europe_cells,
    "europe_rain": load_europe_rain,
    "zones": load_zones,
    "scenarios": load_scenarios,
    "assets": load_assets,
    "boreholes": load_boreholes,
    "landslides": load_landslides,
    "inspections": load_inspections,
    "measures": load_measures,
    "compartments": load_compartments,
    "movement": load_movement,
    "pattern": load_pattern_layer,
    "forecast_daily": load_forecast_daily,
}
OPTIONAL_LAYERS = {"compartments", "movement", "pattern", "forecast_daily"}


def read_case(path: Path = CONFIG) -> dict:
    """The [case] section: id, name, story, scenario wording, budget steps."""
    return tomllib.loads(path.read_text(encoding="utf-8")).get("case", {})


def case_configs(root: Path = ROOT) -> list[Path]:
    """The main config first, then one config per case in config/cases/."""
    cases_dir = root / "config" / "cases"
    extra = sorted(cases_dir.glob("*.toml")) if cases_dir.exists() else []
    return [root / "config" / "sources.toml", *extra]


def load_all(root: Path = ROOT, config: Path | None = None) -> DataBundle:
    path = config or root / "config" / "sources.toml"
    region, pilot, sources = read_config(path)
    bundle = DataBundle(region=region, sources=sources, pilot=pilot, case=read_case(path))
    for layer, loader in LOADERS.items():
        if layer in sources:
            setattr(bundle, layer, loader(sources[layer], root))
        elif layer not in OPTIONAL_LAYERS:
            raise KeyError(f"{path.name}: no [{layer}] section")
    # Always attach the inferred predictive pattern so every case gets terrain-weather predictions
    if not bundle.pattern:
        default_pat = root / "data" / "predictive_pattern.json"
        if default_pat.exists():
            bundle.pattern = json.loads(default_pat.read_text(encoding="utf-8"))
    return bundle
