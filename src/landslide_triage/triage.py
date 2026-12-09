"""Transparent landslide triage powered by data-inferred terrain-weather patterns.

Every hazard, consequence prediction, and triage level is traceable to its real data
sources (NASA Global Landslide Catalog, Open-Meteo ERA5 history & live forecast,
OpenStreetMap assets, and optional measured slope movement).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date

from .movement import zone_movement
from .pattern import predict_outcome
from .sources import DataBundle

# Data-inferred defaults from NASA GLC x NASA POWER MERRA-2 (2007-2017, 3,901 matched events / 299,100 station-days)
RAIN_THRESHOLD_MM = 118.0      # 72 h rain P90 full trigger (inferred from catalog weather history)
DROUGHT_DAYS = 21              # dry spell before storm that amplifies trigger
DROUGHT_AMPLIFIER = 1.30       # empirical drought-then-storm lift (7.3x baseline RR)
DROUGHT_MIN_RAIN_MM = 40.0     # amplifier needs a real storm, not a drizzle
SOIL_FACTOR = {"colluvium": 1.15, "clay": 1.10, "weathered_rock": 1.00, "bedrock": 0.85}
BOREHOLE_RADIUS_KM = 2.0
HISTORY_RADIUS_KM = 2.0        # real catalog events within 2 km raise local hazard
HISTORY_BONUS = 0.10
CRACKS_BONUS = 0.15
DRAINAGE_BONUS = 0.05
NEIGHBOUR_WEIGHT = 0.70        # slides travel downslope: neighbouring cells count, slightly less
RED_HAZARD, RED_RISK = 0.65, 0.45
AMBER_HAZARD, AMBER_RISK = 0.45, 0.25
TODAY = date(2026, 12, 9)
MOVEMENT_FRESH_DAYS = 31

CLASSES = ("RED", "AMBER", "GREEN")
# Hazard grades of Luo et al. (2024), Table 3: five levels of 0.2 on the 0-1 hazard.
# A grade holds hazards above the lower bound up to and including its upper bound.
# Shown next to RED/AMBER/GREEN; they do not change the class.
HAZARD_GRADES = (
    (0.2, "extremely_low", "Extremely low"),
    (0.4, "low", "Low"),
    (0.6, "moderate", "Moderate"),
    (0.8, "high", "High"),
    (1.0, "extremely_high", "Extremely high"),
)


def hazard_grade(hazard: float) -> str:
    for upper, grade, _ in HAZARD_GRADES:
        if hazard <= upper:
            return grade
    return HAZARD_GRADES[-1][1]


@dataclass
class Evidence:
    kind: str           # zone, rainfall, pattern, movement, borehole, landslide, inspection
    label: str
    value: str
    layer: str          # key in config
    record_id: str
    url: str = ""
    shared_under: str = ""


@dataclass
class TriageResult:
    asset_id: str
    scenario_id: str
    hazard: float
    risk: float
    exposure: float
    triage_class: str
    confidence: float
    reasons: list[str] = field(default_factory=list)
    evidence: list[Evidence] = field(default_factory=list)
    prediction: dict = field(default_factory=dict)

    @property
    def hazard_grade(self) -> str:
        return hazard_grade(self.hazard)


def km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance on the sphere, good enough at corridor and valley scale."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dlmb = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def midpoint(asset: dict) -> tuple[float, float]:
    if asset.get("lat2", "") != "":
        return (asset["lat"] + asset["lat2"]) / 2, (asset["lon"] + asset["lon2"]) / 2
    return asset["lat"], asset["lon"]


def zone_hazard(
    zone: dict,
    scen: dict,
    pattern: dict | None = None,
    extra_causes: list[str] | tuple[str, ...] = (),
) -> float:
    """Hazard of one zone or screening cell (0-1), using the inferred terrain-weather pattern when present."""
    s = 0.1 + 0.225 * (zone["susceptibility"] - 1)   # class 1 -> 0.1, class 5 -> 1.0
    rain = float(scen["rain_72h_mm"])
    dry = float(scen.get("dry_days", 0))
    ant14 = float(scen.get("antecedent_14d_mm", 0.0))
    ft = int(scen.get("freeze_thaw_3d", 0))
    sm = int(scen.get("snowmelt", 0))
    if pattern and "calibration" in pattern:
        pred = predict_outcome(
            pattern,
            terrain=zone.get("terrain", "natural_slope"),
            rain_72h_mm=rain,
            ant_14d_mm=ant14,
            dry_days=dry,
            freeze_thaw_3d=ft,
            snowmelt=sm,
            extra_causes=extra_causes,
            rain_threshold_mm=RAIN_THRESHOLD_MM,
            drought_days=DROUGHT_DAYS,
            drought_amp=DROUGHT_AMPLIFIER,
            lat=float(zone.get("lat_min", 45.0)),
        )
        h = s * pred["trigger"] + pred["extra_boost"] * (0.45 + 0.55 * s)
        return round(min(1.0, h), 3)
    # Fallback formula if pattern is absent
    rain_ratio = rain / RAIN_THRESHOLD_MM
    if dry >= DROUGHT_DAYS and rain >= DROUGHT_MIN_RAIN_MM:
        rain_ratio *= DROUGHT_AMPLIFIER
    trigger = 0.1 + 0.9 * min(1.0, rain_ratio)
    return round(min(1.0, s * trigger), 3)


def exposure(asset: dict) -> float:
    return round(max(asset["criticality"], min(1.0, asset["population"] / 500.0)), 3)


def classify(hazard: float, risk: float) -> str:
    if hazard >= RED_HAZARD and risk >= RED_RISK:
        return "RED"
    if hazard >= AMBER_HAZARD or risk >= AMBER_RISK:
        return "AMBER"
    return "GREEN"


def _zone_at(zones_by_cell: dict, region_zones: list[dict], lat: float, lon: float) -> dict:
    for z in region_zones:
        if z["lat_min"] <= lat < z["lat_max"] and z["lon_min"] <= lon < z["lon_max"]:
            return z
    return min(region_zones, key=lambda z: km(lat, lon, (z["lat_min"] + z["lat_max"]) / 2, (z["lon_min"] + z["lon_max"]) / 2))


def zone_hazards(data: DataBundle, scenario_id: str, extra_causes: list[str] | tuple[str, ...] = ()) -> dict[str, dict]:
    """Hazard per zone: the weather-terrain hazard, or the measured-movement hazard where higher."""
    scen = {r["zone_id"]: r for r in data.scenarios if r["scenario_id"] == scenario_id}
    move = zone_movement(data, scenario_id)
    out = {}
    for z in data.zones:
        sc = scen[z["zone_id"]]
        mv = move.get(z["zone_id"])
        h = zone_hazard(z, sc, pattern=data.pattern, extra_causes=extra_causes)
        out[z["zone_id"]] = {
            "hazard": max(h, mv["hazard"]) if mv else h,
            "rain_hazard": h,
            "movement": mv,
            "rain_72h_mm": sc["rain_72h_mm"],
            "dry_days": sc["dry_days"],
            "antecedent_14d_mm": sc.get("antecedent_14d_mm", 0.0),
            "freeze_thaw_3d": sc.get("freeze_thaw_3d", 0),
            "snowmelt": sc.get("snowmelt", 0),
        }
    return out


def movement_reason(mv: dict, rain_hazard: float) -> str:
    speed = mv["reported"] or f"{mv['velocity_m_per_day']:g} m/day"
    trend = f", {mv['stage']} (power-law x = {mv['x']:.2f})" if mv["stage"] else ""
    lead = "sets the hazard" if mv["hazard"] > rain_hazard else "below the rain hazard"
    return f"Measured movement, {mv['name']}: {speed} on {mv['date']}, {mv['class_name']}{trend}; {lead}"


def triage(
    data: DataBundle,
    scenario_id: str,
    use_shared_inspections: bool = True,
    hazard_reduction: dict[str, float] | None = None,
    extra_causes: list[str] | tuple[str, ...] = (),
) -> list[TriageResult]:
    """Triage every asset for one scenario, attaching inferred terrain-weather predictions."""
    hazard_reduction = hazard_reduction or {}
    zh = zone_hazards(data, scenario_id, extra_causes=extra_causes)
    cells = {(z["col"], z["row"]): z for z in data.zones}
    inspections = {i["asset_id"]: i for i in data.inspections} if use_shared_inspections else {}
    latest_inventory = max((date.fromisoformat(e["date"]) for e in data.landslides if e.get("date")), default=None)
    results = []
    for a in data.assets:
        lat, lon = midpoint(a)
        home = _zone_at(cells, data.zones, lat, lon)
        best, best_zone = zh[home["zone_id"]]["hazard"], home
        for dc in (-1, 0, 1):
            for dr in (-1, 0, 1):
                n = cells.get((home["col"] + dc, home["row"] + dr))
                if n is not None and n is not home:
                    h = zh[n["zone_id"]]["hazard"] * NEIGHBOUR_WEIGHT
                    if h > best:
                        best, best_zone = h, n
        hazard = best
        zinfo = zh[best_zone["zone_id"]]
        terrain = a.get("terrain") or best_zone.get("terrain") or "natural_slope"
        pred = {}
        if data.pattern and "calibration" in data.pattern:
            pred = predict_outcome(
                data.pattern,
                terrain=terrain,
                rain_72h_mm=float(zinfo["rain_72h_mm"]),
                ant_14d_mm=float(zinfo["antecedent_14d_mm"]),
                dry_days=float(zinfo["dry_days"]),
                freeze_thaw_3d=int(zinfo["freeze_thaw_3d"]),
                snowmelt=int(zinfo["snowmelt"]),
                extra_causes=extra_causes,
                rain_threshold_mm=RAIN_THRESHOLD_MM,
                drought_days=DROUGHT_DAYS,
                drought_amp=DROUGHT_AMPLIFIER,
                lat=lat,
            )

        reasons = [
            f"Susceptibility class {best_zone['susceptibility']} at zone {best_zone['zone_id']}"
            + ("" if best_zone is home else " (upslope neighbour)")
        ]
        ev = [
            Evidence("zone", f"Susceptibility zone {best_zone['zone_id']}", f"class {best_zone['susceptibility']}, {terrain.replace('_', ' ')}",
                     "zones", best_zone["zone_id"]),
            Evidence("rainfall", f"Weather at {best_zone['zone_id']}",
                     f"{zinfo['rain_72h_mm']:.0f} mm/72 h, {zinfo['antecedent_14d_mm']:.0f} mm prior 14 d, {zinfo['dry_days']:.0f} dry d",
                     "scenarios", f"{scenario_id}/{best_zone['zone_id']}"),
        ]
        reasons.append(f"{zinfo['rain_72h_mm']:.0f} mm rain in 72 h (calibrated full trigger {RAIN_THRESHOLD_MM:.0f} mm)")
        if zinfo["antecedent_14d_mm"] >= 60:
            reasons.append(f"Wet ground: {zinfo['antecedent_14d_mm']:.0f} mm rainfall over prior 14 days amplifies slope instability")
        if zinfo["dry_days"] >= DROUGHT_DAYS and zinfo["rain_72h_mm"] >= DROUGHT_MIN_RAIN_MM:
            reasons.append(f"Storm after {zinfo['dry_days']:.0f} dry days: cracked soil lets water in deeper")
        if zinfo["freeze_thaw_3d"] >= 1:
            reasons.append(f"Freeze-thaw cycling ({zinfo['freeze_thaw_3d']} day(s) crossing 0 °C) weakens fractured rock")
        if zinfo["snowmelt"] >= 1:
            reasons.append("Active snowmelt adds meltwater infiltration on top of rainfall")
        if pred:
            reasons.append(
                f"Inferred pattern ({pred['terrain_label']}): {pred['active_cause_label']} -> "
                f"likely {pred['top_category_label'].lower()} ({round(pred['category_probs'][pred['top_category']] * 100)}%), "
                f"{pred['top_size_label'].lower()} scale ({pred['relative_risk']:.1f}× baseline rate)"
            )
            ev.append(Evidence(
                "pattern", f"Predictive pattern: {pred['terrain_label']}",
                f"{pred['top_category_label']} ({round(pred['category_probs'][pred['top_category']] * 100)}%), {pred['top_size_label']}, {pred['relative_risk']:.1f}× baseline",
                "pattern" if "pattern" in data.sources else "landslides",
                f"{pred['terrain']}/{pred['active_cause']}",
            ))

        confidence = 0.65 if pred else 0.60
        mv = zinfo.get("movement")
        if mv:
            reasons.append(movement_reason(mv, zinfo["rain_hazard"]))
            ev.append(Evidence("movement", f"Movement of {mv['name']}", f"{mv['reported'] or mv['velocity_m_per_day']} on {mv['date']} ({mv['class_name']})",
                               "movement", f"{mv['compartment_id']}/{mv['date']}", mv["url"]))
            if mv["age_days"] <= MOVEMENT_FRESH_DAYS:
                confidence += 0.15

        near_bh = [(km(lat, lon, b["lat"], b["lon"]), b) for b in data.boreholes]
        near_bh = sorted((x for x in near_bh if x[0] <= BOREHOLE_RADIUS_KM), key=lambda x: x[0])
        if near_bh:
            d, b = near_bh[0]
            factor = SOIL_FACTOR.get(b["soil"], 1.0)
            hazard *= factor
            confidence += 0.15
            reasons.append(f"Borehole {b['borehole_id']} ({d:.1f} km): {b['soil'].replace('_', ' ')}, bedrock at {b['depth_to_bedrock_m']:.1f} m")
            ev.append(Evidence("borehole", f"Borehole {b['borehole_id']}", f"{b['soil']}, bedrock {b['depth_to_bedrock_m']:.1f} m",
                               "boreholes", b["borehole_id"], b["record_url"]))

        past = sorted(((km(lat, lon, e["lat"], e["lon"]), e) for e in data.landslides), key=lambda x: x[0])
        past = [x for x in past if x[0] <= HISTORY_RADIUS_KM]
        if past:
            hazard += HISTORY_BONUS
            confidence += 0.10
            reasons.append(f"{len(past)} past landslide(s) within {HISTORY_RADIUS_KM:.0f} km, latest {max(e['date'] for _, e in past)}")
            for d, e in past[:5]:
                ev.append(Evidence("landslide", f"Past landslide {e['event_id']}", f"{e['kind']}, {e['date']}, {d:.1f} km away",
                                   "landslides", e["event_id"], e["record_url"]))
        if latest_inventory and (TODAY - latest_inventory).days > 3 * 365:
            confidence -= 0.05
            reasons.append(f"Historical inventory runs to {latest_inventory.year}: newer unrecorded slides may exist")

        insp = inspections.get(a["asset_id"])
        if insp:
            bonus = (CRACKS_BONUS if insp["cracks_observed"] else 0) + (DRAINAGE_BONUS if insp["drainage_blocked"] else 0)
            hazard += bonus
            age = (TODAY - date.fromisoformat(insp["date"])).days
            if age <= 60:
                confidence += 0.15
            found = [t for t, on in (("tension cracks", insp["cracks_observed"]), ("blocked drainage", insp["drainage_blocked"])) if on]
            reasons.append(f"Operator inspection {insp['date']}: " + (", ".join(found) if found else "no defects"))
            ev.append(Evidence("inspection", f"Inspection {insp['inspection_id']}", insp["note"], "inspections",
                               insp["inspection_id"], shared_under="policy-inspections-safety"))

        cut = hazard_reduction.get(a["asset_id"], 0.0)
        if cut:
            hazard *= (1 - cut)
            reasons.append(f"Planned measures reduce hazard by {cut:.0%}")
        hazard = round(min(1.0, hazard), 3)
        exp = exposure(a)
        risk = round(hazard * exp, 3)
        results.append(TriageResult(
            a["asset_id"], scenario_id, hazard, risk, exp, classify(hazard, risk),
            round(max(0.1, min(0.95, confidence)), 2), reasons, ev, pred,
        ))
    results.sort(key=lambda r: (CLASSES.index(r.triage_class), -r.risk))
    return results
