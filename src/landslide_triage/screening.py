"""Level 1: Global & regional landslide screening with inferred terrain-weather patterns.

Evaluates every real screening cell from its catalog-derived ground susceptibility,
dominant terrain setting, Open-Meteo weather (72 h rain, 14 d antecedent wetness,
dry days, freeze-thaw, snowmelt), optional non-weather stressors, and exposure.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from .pattern import predict_outcome
from .sources import DataBundle
from .triage import DROUGHT_AMPLIFIER, DROUGHT_DAYS, RAIN_THRESHOLD_MM, classify, zone_hazard

FULL_EXPOSURE_PEOPLE = 3_000_000


@dataclass
class CellResult:
    cell_id: str
    scenario_id: str
    hazard: float
    exposure: float
    risk: float
    triage_class: str
    rain_72h_mm: float
    dry_days: int
    has_pilot: bool
    antecedent_14d_mm: float = 0.0
    freeze_thaw_3d: int = 0
    snowmelt: int = 0
    prediction: dict = field(default_factory=dict)


def cell_exposure(population: float) -> float:
    if population <= 1:
        return 0.0
    return round(min(1.0, math.log10(population) / math.log10(FULL_EXPOSURE_PEOPLE)), 3)


def screen(
    data: DataBundle,
    scenario_id: str,
    extra_causes: list[str] | tuple[str, ...] = (),
) -> list[CellResult]:
    rain = {r["cell_id"]: r for r in data.europe_rain if r["scenario_id"] == scenario_id}
    pilot = data.region.get("pilot_cell", "")
    out = []
    for c in data.europe_cells:
        sc = rain[c["cell_id"]]
        h = zone_hazard(c, sc, pattern=data.pattern, extra_causes=extra_causes)
        e = cell_exposure(c["population"])
        r = round(h * e, 3)
        pred = {}
        if data.pattern and "calibration" in data.pattern:
            pred = predict_outcome(
                data.pattern,
                terrain=c.get("terrain", "natural_slope"),
                rain_72h_mm=float(sc["rain_72h_mm"]),
                ant_14d_mm=float(sc.get("antecedent_14d_mm", 0.0)),
                dry_days=float(sc.get("dry_days", 0)),
                freeze_thaw_3d=int(sc.get("freeze_thaw_3d", 0)),
                snowmelt=int(sc.get("snowmelt", 0)),
                extra_causes=extra_causes,
                rain_threshold_mm=RAIN_THRESHOLD_MM,
                drought_days=DROUGHT_DAYS,
                drought_amp=DROUGHT_AMPLIFIER,
                lat=float(c["lat_min"]),
            )
        out.append(CellResult(
            c["cell_id"], scenario_id, h, e, r, classify(h, r),
            sc["rain_72h_mm"], int(sc["dry_days"]), c["cell_id"] == pilot,
            float(sc.get("antecedent_14d_mm", 0.0)), int(sc.get("freeze_thaw_3d", 0)),
            int(sc.get("snowmelt", 0)), pred,
        ))
    return out


def hotspots(results: list[CellResult], n: int = 25) -> list[CellResult]:
    """Cells to look at first: RED before AMBER, then by risk."""
    order = {"RED": 0, "AMBER": 1, "GREEN": 2}
    hot = [r for r in results if r.triage_class != "GREEN"]
    return sorted(hot, key=lambda r: (order[r.triage_class], -r.risk))[:n]
