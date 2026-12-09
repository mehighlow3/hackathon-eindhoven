"""Parse and normalize NASA's Global Landslide Catalog (data/global_landslide_catalog.csv).

Extracts the five core dimensions from every historical event:
- location: latitude, longitude, accuracy, closest gazetteer place
- time: event date (ISO YYYY-MM-DD), year, month, event time
- place & terrain: country, admin division, population, location description, terrain setting
- cause: trigger (weather vs human/geological vs spontaneous), storm name
- consequence: landslide category, size class, fatalities, injuries, description, source link
"""

from __future__ import annotations

import csv
import math
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

CATALOG_PATH = Path(__file__).resolve().parents[2] / "data" / "global_landslide_catalog.csv"

WEATHER_TRIGGERS = {
    "downpour", "rain", "continuous_rain", "tropical_cyclone",
    "monsoon", "snowfall_snowmelt", "flooding", "freeze_thaw",
}
NON_WEATHER_TRIGGERS = {
    "mining", "earthquake", "construction", "dam_embankment_collapse",
    "leaking_pipe", "volcano", "vibration", "no_apparent_trigger",
}

SETTING_LABELS = {
    "above_road": "Slope above road",
    "natural_slope": "Natural slope",
    "urban": "Urban / built-up",
    "below_road": "Slope below road",
    "mine": "Mine / quarry",
    "above_river": "Riverbank / valley side",
    "deforested_slope": "Deforested slope",
    "retaining_wall": "Retaining wall / cut",
    "bluff": "Bluff / cliff",
    "burned_area": "Wildfire burn scar",
    "engineered_slope": "Engineered slope",
    "above_coast": "Coastal cliff",
    "other": "Other terrain",
    "unknown": "Unspecified slope",
}

TRIGGER_LABELS = {
    "downpour": "Intense downpour",
    "rain": "Rainfall",
    "continuous_rain": "Continuous / prolonged rain",
    "tropical_cyclone": "Tropical cyclone",
    "monsoon": "Monsoon rainfall",
    "snowfall_snowmelt": "Snowfall / snowmelt",
    "flooding": "Flooding / river undercut",
    "freeze_thaw": "Freeze-thaw cycle",
    "mining": "Mining / excavation",
    "earthquake": "Earthquake shaking",
    "construction": "Construction / road cut",
    "dam_embankment_collapse": "Dam / embankment failure",
    "leaking_pipe": "Leaking pipe / utility water",
    "no_apparent_trigger": "Spontaneous / creep fatigue",
    "volcano": "Volcanic activity",
    "vibration": "Ground vibration",
    "other": "Other cause",
    "unknown": "Unspecified cause",
}

CATEGORY_LABELS = {
    "landslide": "Landslide",
    "mudslide": "Mudslide",
    "rock_fall": "Rock fall",
    "debris_flow": "Debris flow",
    "complex": "Complex slide",
    "riverbank_collapse": "Riverbank collapse",
    "snow_avalanche": "Snow avalanche",
    "translational_slide": "Translational slide",
    "earth_flow": "Earth flow",
    "lahar": "Lahar",
    "creep": "Slope creep",
    "topple": "Rock topple",
    "other": "Other movement",
    "unknown": "Unspecified",
}

SIZE_ORDER = ("small", "medium", "large", "very_large", "catastrophic")
LARGE_SIZES = {"large", "very_large", "catastrophic"}


def _clean_token(val: str | None) -> str:
    s = (val or "").strip().lower().replace(" ", "_").replace("-", "_")
    return s or "unknown"


def _int_or_zero(val: str | None) -> int:
    s = (val or "").strip()
    if not s:
        return 0
    try:
        return max(0, int(round(float(s))))
    except ValueError:
        return 0


def _float_or_none(val: str | None) -> float | None:
    s = (val or "").strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_event_date(raw: str | None) -> str:
    """Convert GLC 'MM/DD/YYYY HH:MM:SS AM' or ISO date into 'YYYY-MM-DD'."""
    s = (raw or "").strip()
    if not s:
        return ""
    part = s.split()[0]
    for fmt in ("%m/%d/%Y", "%Y-%m-%d", "%Y/%m/%d"):
        try:
            return datetime.strptime(part, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return ""


def cause_group(trigger: str) -> str:
    if trigger in WEATHER_TRIGGERS:
        return "weather"
    if trigger == "no_apparent_trigger":
        return "spontaneous"
    if trigger in NON_WEATHER_TRIGGERS:
        return "human_geological"
    return "unknown"


def load_catalog(path: Path = CATALOG_PATH) -> list[dict]:
    """Load and normalize every valid event from the NASA Global Landslide Catalog CSV."""
    events: list[dict] = []
    with path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            lat = _float_or_none(row.get("latitude"))
            lon = _float_or_none(row.get("longitude"))
            iso_date = parse_event_date(row.get("event_date"))
            if lat is None or lon is None or not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
                continue
            trigger = _clean_token(row.get("landslide_trigger"))
            setting = _clean_token(row.get("landslide_setting"))
            category = _clean_token(row.get("landslide_category"))
            size = _clean_token(row.get("landslide_size"))
            year = int(iso_date[:4]) if len(iso_date) >= 4 else 0
            month = int(iso_date[5:7]) if len(iso_date) >= 7 else 0
            events.append({
                "event_id": (row.get("event_id") or "").strip(),
                "date": iso_date,
                "year": year,
                "month": month,
                "event_time": (row.get("event_time") or "").strip(),
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "location_accuracy": (row.get("location_accuracy") or "").strip(),
                "title": (row.get("event_title") or "").strip(),
                "location": (row.get("location_description") or "").strip(),
                "country": (row.get("country_name") or "").strip(),
                "country_code": (row.get("country_code") or "").strip(),
                "admin_division": (row.get("admin_division_name") or "").strip(),
                "population": _int_or_zero(row.get("admin_division_population")),
                "closest_point": (row.get("gazeteer_closest_point") or "").strip(),
                "setting": setting,
                "trigger": trigger,
                "cause_group": cause_group(trigger),
                "storm_name": (row.get("storm_name") or "").strip(),
                "category": category,
                "size": size,
                "fatalities": _int_or_zero(row.get("fatality_count")),
                "injuries": _int_or_zero(row.get("injury_count")),
                "description": (row.get("event_description") or "").strip(),
                "source_name": (row.get("source_name") or "").strip(),
                "source_link": (row.get("source_link") or "").strip(),
            })
    return events


def cell_key(lat: float, lon: float, step: float = 1.0) -> tuple[float, float]:
    return (math.floor(lat / step) * step, math.floor(lon / step) * step)


def cell_id_for(lat_min: float, lon_min: float, step: float = 1.0) -> str:
    ew = "E" if lon_min >= 0 else "W"
    ns = "N" if lat_min >= 0 else "S"
    if step == 1.0:
        return f"{ew}{abs(lon_min):03.0f}{ns}{abs(lat_min):02.0f}"
    return f"{ew}{abs(lon_min):05.1f}{ns}{abs(lat_min):04.1f}"


def select_archive_cells(events: list[dict], max_cells: int = 75) -> list[tuple[float, float]]:
    """Choose strategic 1-degree cells maximizing real landslide volume, Europe coverage, and terrain diversity.

    Every selected cell gets its full 2007-2017 daily MERRA-2 history from NASA POWER API,
    yielding ~4,000+ weather-matched landslides plus ~300,000 non-event baseline station-days.
    """
    counts: Counter[tuple[float, float]] = Counter()
    eu_counts: Counter[tuple[float, float]] = Counter()
    rare_cells: defaultdict[str, Counter[tuple[float, float]]] = defaultdict(Counter)
    rare_settings = {"burned_area", "deforested_slope", "bluff", "above_river", "mine", "urban", "retaining_wall"}
    rare_triggers = {"freeze_thaw", "snowfall_snowmelt", "flooding", "tropical_cyclone", "monsoon", "continuous_rain"}

    for e in events:
        if not (2007 <= e["year"] <= 2017):
            continue
        k = cell_key(e["lat"], e["lon"], 1.0)
        counts[k] += 1
        if 35.0 <= e["lat"] <= 71.5 and -11.0 <= e["lon"] <= 32.0:
            eu_counts[k] += 1
        if e["setting"] in rare_settings:
            rare_cells[f"s:{e['setting']}"][k] += 1
        if e["trigger"] in rare_triggers:
            rare_cells[f"t:{e['trigger']}"][k] += 1

    picked: list[tuple[float, float]] = []
    seen: set[tuple[float, float]] = set()

    def add(k: tuple[float, float]) -> None:
        if k not in seen and len(picked) < max_cells:
            seen.add(k)
            picked.append(k)

    # 1. Top 12 European cells (UK, Alps, Italy, Norway, Balkans)
    for k, _ in eu_counts.most_common(12):
        add(k)
    # 2. Best 2 cells per rare terrain setting and rare weather trigger
    for tag in sorted(rare_cells):
        for k, _ in rare_cells[tag].most_common(2):
            add(k)
    # 3. Fill remainder with highest-density global landslide cells (~4,000+ events)
    for k, _ in counts.most_common(max_cells * 2):
        add(k)
        if len(picked) >= max_cells:
            break
    return picked


def dominant_non_unknown(values: list[str], default: str = "natural_slope") -> str:
    c = Counter(v for v in values if v and v not in ("unknown", "other"))
    return c.most_common(1)[0][0] if c else default


def cell_place_label(group: list[dict], lat_c: float, lon_c: float) -> str:
    """Human-readable real place name for a screening cell from its catalog records."""
    places = Counter()
    countries = Counter()
    for e in group:
        if e["country"]:
            countries[e["country"]] += 1
        for candidate in (e["admin_division"], e["closest_point"]):
            if candidate:
                places[candidate] += 1
    top_country = countries.most_common(1)[0][0] if countries else ""
    top_place = places.most_common(1)[0][0] if places else ""
    if top_place and top_country and top_place.lower() != top_country.lower():
        return f"{top_place}, {top_country}"
    if top_place:
        return top_place
    if top_country:
        return top_country
    return f"{lat_c:.1f}°, {lon_c:.1f}°"


def deduplicated_population(group: list[dict]) -> int:
    """Sum distinct admin/place populations reported in a cell without double-counting."""
    by_place: dict[str, int] = {}
    for e in group:
        pop = e["population"]
        if pop <= 0:
            continue
        key = (e["closest_point"] or e["admin_division"] or e["title"] or e["event_id"]).strip().lower()
        by_place[key] = max(by_place.get(key, 0), pop)
    total = sum(by_place.values())
    if total > 0:
        return min(total, 15_000_000)
    # Fallback when population column is blank for all events in cell: use a conservative floor
    return 15_000 if group else 5_000
