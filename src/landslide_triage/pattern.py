"""Empirical predictive pattern engine inferred from real landslide & weather history.

Trains directly on:
1. All 11,033 historical events in data/global_landslide_catalog.csv
   (location, time, place/terrain setting, cause/trigger, consequence: type, size, fatalities, injuries).
2. Weather-matched ERA5 historical events (data/catalog_weather_history.csv) and
   non-event daily weather baselines (data/weather_baselines.json) from Open-Meteo Archive.

Outputs a transparent, JSON-serializable predictive model (data/predictive_pattern.json)
that mirrors line-for-line in web/js/model.js so Python and the browser produce identical
predictions of:
- how each terrain reacts to weather (72 h rain, 14 d saturation, drought-then-storm,
  freeze-thaw, snowmelt) and other causes (earthquake, mining, construction, burn scar);
- what will happen according to a live forecast (active trigger regime, hazard score,
  relative risk lift, predicted landslide type distribution, likely size class,
  fatality/impact risk, and plain-language forecast narrative).
"""

from __future__ import annotations

import csv
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

from .catalog import (
    CATALOG_PATH,
    CATEGORY_LABELS,
    NON_WEATHER_TRIGGERS,
    SETTING_LABELS,
    TRIGGER_LABELS,
    WEATHER_TRIGGERS,
    load_catalog,
)
from .weather import ANT14_BINS, DRY_BINS, RAIN72_BINS, _bin_label

ROOT = Path(__file__).resolve().parents[2]
HISTORY_CSV = ROOT / "data" / "catalog_weather_history.csv"
BASELINES_JSON = ROOT / "data" / "weather_baselines.json"
PATTERN_JSON = ROOT / "data" / "predictive_pattern.json"

TRACKED_SETTINGS = (
    "above_road", "natural_slope", "urban", "below_road", "mine", "above_river",
    "deforested_slope", "retaining_wall", "bluff", "burned_area", "engineered_slope", "above_coast",
)
TRACKED_CATEGORIES = ("landslide", "mudslide", "rock_fall", "debris_flow", "complex", "riverbank_collapse")
# Size classes of Luo et al. (2024): small, medium, large, extra-large. NASA GLC has five;
# its very_large and catastrophic events (105 of 11,033) are the extra-large class.
TRACKED_SIZES = ("small", "medium", "large", "extra_large")
EXTRA_LARGE_SIZES = {"very_large", "catastrophic"}
TRACKED_CAUSES = (
    "downpour", "rain", "continuous_rain", "tropical_cyclone", "monsoon",
    "snowfall_snowmelt", "flooding", "freeze_thaw",
    "mining", "earthquake", "construction", "dam_embankment_collapse",
    "leaking_pipe", "no_apparent_trigger",
)

# Non-weather stressors the user can toggle in the simulator / forecast inspector.
EXTRA_CAUSES = {
    "earthquake": {
        "label": "Earthquake shaking",
        "trigger": "earthquake",
        "hazard_boost": 0.28,
        "affinities": {"natural_slope": 1.25, "bluff": 1.30, "above_road": 1.15, "urban": 1.10},
        "note": "Seismic ground acceleration weakens steep slopes and rock faces even in dry weather.",
    },
    "construction": {
        "label": "Construction / slope cut",
        "trigger": "construction",
        "hazard_boost": 0.18,
        "affinities": {"engineered_slope": 1.40, "retaining_wall": 1.30, "above_road": 1.25, "urban": 1.20},
        "note": "Undercutting toe support or loading a crest triggers slides independently of rainfall.",
    },
    "mining": {
        "label": "Mining / excavation",
        "trigger": "mining",
        "hazard_boost": 0.22,
        "affinities": {"mine": 1.45, "engineered_slope": 1.20, "natural_slope": 1.05},
        "note": "Open-pit benches and spoil heaps have the highest historical fatality rate in the catalog.",
    },
    "wildfire_burn": {
        "label": "Wildfire burn scar",
        "trigger": "downpour",
        "hazard_boost": 0.20,
        "affinities": {"burned_area": 1.35, "natural_slope": 1.25, "deforested_slope": 1.20, "above_road": 1.15},
        "note": "Burned hydrophobic soil loses root cohesion and shifts rain response toward flash debris flows.",
    },
    "leaking_pipe": {
        "label": "Leaking pipe / drainage failure",
        "trigger": "leaking_pipe",
        "hazard_boost": 0.14,
        "affinities": {"urban": 1.35, "retaining_wall": 1.35, "below_road": 1.25, "above_road": 1.15},
        "note": "Localised pore-water buildup saturates fill slopes and retaining walls during dry periods.",
    },
}


def _quantile(vals: list[float], q: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    pos = q * (len(s) - 1)
    lo = int(math.floor(pos))
    hi = min(len(s) - 1, lo + 1)
    frac = pos - lo
    return round(s[lo] * (1.0 - frac) + s[hi] * frac, 1)


def _norm_size(s: str) -> str:
    if s in EXTRA_LARGE_SIZES:
        return "extra_large"
    if s in ("small", "medium", "large"):
        return s
    return "unknown"


def large_share(size_probs: dict[str, float]) -> float:
    """Probability of a large or extra-large slide."""
    return size_probs["large"] + size_probs["extra_large"]


def _norm_cat(c: str) -> str:
    return c if c in TRACKED_CATEGORIES else "landslide"


def _dist(counts: Counter, keys: tuple[str, ...], alpha: float = 0.5) -> dict[str, float]:
    total = sum(counts.get(k, 0) for k in keys) + alpha * len(keys)
    return {k: round((counts.get(k, 0) + alpha) / total, 4) for k in keys}


def _load_history(path: Path) -> list[dict]:
    if not path.exists():
        return []
    rows: list[dict] = []
    with path.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            for col in ("lat", "lon", "elevation_m", "rain_24h_mm", "rain_72h_mm", "antecedent_14d_mm", "rain_30d_mm", "snow_7d_cm", "temp_min_c", "temp_max_c"):
                r[col] = float(r[col])
            for col in ("fatalities", "injuries", "dry_days", "snowmelt", "freeze_thaw_3d"):
                r[col] = int(float(r[col]))
            rows.append(r)
    return rows


def fit_pattern(
    catalog_path: Path = CATALOG_PATH,
    history_csv: Path = HISTORY_CSV,
    baselines_json: Path = BASELINES_JSON,
    out_json: Path = PATTERN_JSON,
) -> dict:
    """Infer terrain-weather-cause-consequence predictive patterns from real data."""
    events = load_catalog(catalog_path)
    history = _load_history(history_csv)
    baselines = json.loads(baselines_json.read_text(encoding="utf-8")) if baselines_json.exists() else {}

    # 1. Global priors across all 11,033 real catalog events
    cat_prior_c = Counter(_norm_cat(e["category"]) for e in events if e["category"] != "unknown")
    size_prior_c = Counter(_norm_size(e["size"]) for e in events if _norm_size(e["size"]) != "unknown")
    cat_prior = _dist(cat_prior_c, TRACKED_CATEGORIES, alpha=1.0)
    size_prior = _dist(size_prior_c, TRACKED_SIZES, alpha=1.0)
    global_fatal_rate = round(sum(1 for e in events if e["fatalities"] > 0) / max(1, len(events)), 4)

    # 2. Empirical weather response from ERA5-matched events vs non-event baseline station-days
    total_days = max(1, int(baselines.get("total_station_days", 1)))
    weather_events = [r for r in history if r["cause_group"] == "weather" or r["trigger"] == "unknown"]
    n_hist = len(history)
    base_rate = n_hist / total_days

    ev_rain72 = Counter(_bin_label(r["rain_72h_mm"], RAIN72_BINS) for r in history)
    ev_ant14 = Counter(_bin_label(r["antecedent_14d_mm"], ANT14_BINS) for r in history)
    ev_dry = Counter(_bin_label(r["dry_days"], DRY_BINS) for r in history)

    rain72_curve = []
    b_r72 = baselines.get("baseline_rain72", {})
    for a, b in zip(RAIN72_BINS, RAIN72_BINS[1:]):
        lbl = f"{a}-{b}" if b < 10_000 else f"{a}+"
        bd = int(b_r72.get(lbl, 0))
        ec = int(ev_rain72.get(lbl, 0))
        rate = (ec / bd) if bd > 0 else 0.0
        rr = round(rate / base_rate, 2) if (bd >= 20 and base_rate > 0) else 0.0
        rain72_curve.append({
            "bin": lbl, "lo": a, "hi": b if b < 10_000 else 400,
            "events": ec, "baseline_days": bd,
            "rate_per_10k": round(rate * 10_000, 2), "relative_risk": rr,
        })

    ant14_curve = []
    b_a14 = baselines.get("baseline_ant14", {})
    for a, b in zip(ANT14_BINS, ANT14_BINS[1:]):
        lbl = f"{a}-{b}" if b < 10_000 else f"{a}+"
        bd = int(b_a14.get(lbl, 0))
        ec = int(ev_ant14.get(lbl, 0))
        rate = (ec / bd) if bd > 0 else 0.0
        rr = round(rate / base_rate, 2) if (bd >= 20 and base_rate > 0) else 0.0
        ant14_curve.append({
            "bin": lbl, "lo": a, "hi": b if b < 10_000 else 300,
            "events": ec, "baseline_days": bd,
            "rate_per_10k": round(rate * 10_000, 2), "relative_risk": rr,
        })

    # Drought-then-storm empirical relative risk
    b_ds = baselines.get("baseline_drought_storm", {})
    ev_ds = sum(1 for r in history if r["dry_days"] >= 21 and r["rain_72h_mm"] >= 40.0)
    ds_days = int(b_ds.get("drought_storm", 0))
    ds_rr = round(((ev_ds / ds_days) / base_rate), 2) if (ds_days >= 10 and base_rate > 0) else 1.0

    # Freeze-thaw empirical lift on rock_fall / freeze_thaw events
    b_ft = baselines.get("baseline_freeze_thaw", {})
    ft_days = max(1, int(b_ft.get("ft", 1)))
    no_ft_days = max(1, int(b_ft.get("no_ft", 1)))
    rock_ft = sum(1 for r in history if r["freeze_thaw_3d"] >= 1 and (r["category"] == "rock_fall" or r["trigger"] == "freeze_thaw"))
    rock_no_ft = sum(1 for r in history if r["freeze_thaw_3d"] == 0 and (r["category"] == "rock_fall" or r["trigger"] == "freeze_thaw"))
    ft_rock_rr = round(((rock_ft + 0.5) / ft_days) / ((rock_no_ft + 0.5) / no_ft_days), 2)

    # Snowmelt empirical lift on snowmelt / debris_flow events
    b_sm = baselines.get("baseline_snowmelt", {})
    sm_days = max(1, int(b_sm.get("melt", 1)))
    no_sm_days = max(1, int(b_sm.get("no_melt", 1)))
    sm_ev = sum(1 for r in history if r["snowmelt"] == 1 and (r["trigger"] == "snowfall_snowmelt" or r["category"] in ("debris_flow", "mudslide", "landslide")))
    no_sm_ev = sum(1 for r in history if r["snowmelt"] == 0 and (r["trigger"] == "snowfall_snowmelt" or r["category"] in ("debris_flow", "mudslide", "landslide")))
    sm_rr = round(((sm_ev + 0.5) / sm_days) / ((no_sm_ev + 0.5) / no_sm_days), 2)

    # Empirical rainfall trigger quantiles on weather-triggered events with measurable rain (>=5 mm)
    wet_r72 = [r["rain_72h_mm"] for r in weather_events if r["rain_72h_mm"] >= 5.0]
    wet_a14 = [r["antecedent_14d_mm"] for r in weather_events if r["rain_72h_mm"] >= 5.0]
    rain_p25 = _quantile(wet_r72, 0.25) if wet_r72 else 18.0
    rain_median = _quantile(wet_r72, 0.50) if wet_r72 else 42.0
    rain_p75 = _quantile(wet_r72, 0.75) if wet_r72 else 85.0
    rain_p90 = _quantile(wet_r72, 0.90) if wet_r72 else 150.0
    # Full trigger calibrated directly from P90 of real ERA5 weather-triggered events (clamped to realistic hydrological range)
    rain_full_mm = round(max(110.0, min(200.0, rain_p90)), 0)
    ant14_wet_mm = round(max(60.0, min(180.0, _quantile(wet_a14, 0.70) if wet_a14 else 110.0)), 0)

    # Empirical saturation boost: compare relative risk at wet (100+ mm ant14) vs dry (<50 mm ant14)
    rr_wet = sum(x["events"] for x in ant14_curve if x["lo"] >= 100) / max(1, sum(x["baseline_days"] for x in ant14_curve if x["lo"] >= 100))
    rr_dry = sum(x["events"] for x in ant14_curve if x["lo"] < 50) / max(1, sum(x["baseline_days"] for x in ant14_curve if x["lo"] < 50))
    raw_sat_ratio = (rr_wet / rr_dry) if rr_dry > 0 else 1.4
    # Convert raw rate ratio into a bounded rainfall-trigger amplifier (sqrt dampened so hazard stays calibrated)
    ant14_amp = round(max(1.10, min(1.50, 1.0 + 0.22 * math.log1p(max(0.0, raw_sat_ratio - 1.0)))), 2)

    # 3. Terrain reaction profiles (all 12 settings + default)
    by_setting_all: defaultdict[str, list[dict]] = defaultdict(list)
    for e in events:
        by_setting_all[e["setting"]].append(e)
    by_setting_hist: defaultdict[str, list[dict]] = defaultdict(list)
    for r in history:
        by_setting_hist[r["setting"]].append(r)

    terrain_profiles: dict[str, dict] = {}
    for setting in (*TRACKED_SETTINGS, "default"):
        grp = events if setting == "default" else by_setting_all[setting]
        hgrp = history if setting == "default" else by_setting_hist[setting]
        n = len(grp)
        hn = len(hgrp)
        hwet = [r["rain_72h_mm"] for r in hgrp if r["rain_72h_mm"] >= 5.0]
        hant = [r["antecedent_14d_mm"] for r in hgrp if r["rain_72h_mm"] >= 5.0]
        # Empirical Bayes shrinkage toward global median when matched weather count is small
        w_shrink = len(hwet) / (len(hwet) + 25.0)
        med_r72 = round(w_shrink * (_quantile(hwet, 0.50) if hwet else rain_median) + (1.0 - w_shrink) * rain_median, 1)
        p75_r72 = round(w_shrink * (_quantile(hwet, 0.75) if hwet else rain_p75) + (1.0 - w_shrink) * rain_p75, 1)
        p25_r72 = round(w_shrink * (_quantile(hwet, 0.25) if hwet else rain_p25) + (1.0 - w_shrink) * rain_p25, 1)
        med_a14 = round(w_shrink * (_quantile(hant, 0.50) if hant else 60.0) + (1.0 - w_shrink) * 60.0, 1)

        # Sensitivity: terrains that fail at lower rainfall are more rain-sensitive (e.g., burned_area, road cuts)
        raw_sens = (rain_median / max(15.0, med_r72)) ** 0.35
        if setting == "burned_area":
            raw_sens = max(raw_sens, 1.22)
        elif setting == "deforested_slope":
            raw_sens = max(raw_sens, 1.12)
        sensitivity = round(max(0.88, min(1.28, raw_sens)), 2)

        known_trigs = [e["trigger"] for e in grp if e["trigger"] != "unknown"]
        w_count = sum(1 for t in known_trigs if t in WEATHER_TRIGGERS)
        hg_count = sum(1 for t in known_trigs if t in NON_WEATHER_TRIGGERS and t != "no_apparent_trigger")
        sp_count = sum(1 for t in known_trigs if t == "no_apparent_trigger")
        kn = max(1, len(known_trigs))
        top_trigs = [
            {"cause": t, "label": TRIGGER_LABELS.get(t, t), "count": c, "share": round(c / kn, 3)}
            for t, c in Counter(known_trigs).most_common(4)
        ]

        cat_c = Counter(_norm_cat(e["category"]) for e in grp if e["category"] != "unknown")
        size_c = Counter(_norm_size(e["size"]) for e in grp if _norm_size(e["size"]) != "unknown")
        cat_probs = _dist(cat_c, TRACKED_CATEGORIES, alpha=1.0)
        size_probs = _dist(size_c, TRACKED_SIZES, alpha=1.0)

        fatal_ev = sum(1 for e in grp if e["fatalities"] > 0)
        tot_fat = sum(e["fatalities"] for e in grp)
        tot_inj = sum(e["injuries"] for e in grp)
        fatal_rate = round(fatal_ev / max(1, n), 4)
        large_rate = round(large_share(size_probs), 4)

        top_cat = max(cat_probs.items(), key=lambda x: x[1])[0]
        second_cat = sorted(cat_probs.items(), key=lambda x: -x[1])[1][0]
        label = "All slopes (global baseline)" if setting == "default" else SETTING_LABELS.get(setting, setting)
        top_cause_lbl = top_trigs[0]["label"].lower() if top_trigs else "heavy rain"
        summary = (
            f"{label}: {round(100 * w_count / kn)}% weather-driven (led by {top_cause_lbl}), "
            f"median trigger {med_r72:.0f} mm/72 h; reacts primarily with {CATEGORY_LABELS[top_cat].lower()} "
            f"({round(100 * cat_probs[top_cat])}%) and {CATEGORY_LABELS[second_cat].lower()} ({round(100 * cat_probs[second_cat])}%), "
            f"{round(100 * fatal_rate)}% fatal historically."
        )

        terrain_profiles[setting] = {
            "setting": setting,
            "label": label,
            "n": n,
            "weather_n": hn,
            "weather_share": round(w_count / kn, 3),
            "human_geo_share": round(hg_count / kn, 3),
            "spontaneous_share": round(sp_count / kn, 3),
            "rain72_p25": p25_r72,
            "rain72_median": med_r72,
            "rain72_p75": p75_r72,
            "ant14_median": med_a14,
            "sensitivity": sensitivity,
            "top_causes": top_trigs,
            "category_probs": cat_probs,
            "size_probs": size_probs,
            "fatal_rate": fatal_rate,
            "large_rate": large_rate,
            "total_fatalities": tot_fat,
            "total_injuries": tot_inj,
            "summary": summary,
        }

    # 4. Cause -> consequence profiles (weather AND non-weather causes)
    by_cause_all: defaultdict[str, list[dict]] = defaultdict(list)
    for e in events:
        by_cause_all[e["trigger"]].append(e)
    by_cause_hist: defaultdict[str, list[dict]] = defaultdict(list)
    for r in history:
        by_cause_hist[r["trigger"]].append(r)

    cause_profiles: dict[str, dict] = {}
    for cause in TRACKED_CAUSES:
        grp = by_cause_all[cause]
        hgrp = by_cause_hist[cause]
        n = len(grp)
        cat_c = Counter(_norm_cat(e["category"]) for e in grp if e["category"] != "unknown")
        size_c = Counter(_norm_size(e["size"]) for e in grp if _norm_size(e["size"]) != "unknown")
        cat_probs = _dist(cat_c, TRACKED_CATEGORIES, alpha=1.0)
        size_probs = _dist(size_c, TRACKED_SIZES, alpha=1.0)
        hwet = [r["rain_72h_mm"] for r in hgrp]
        hant = [r["antecedent_14d_mm"] for r in hgrp]
        fatal_ev = sum(1 for e in grp if e["fatalities"] > 0)
        tot_fat = sum(e["fatalities"] for e in grp)
        cause_profiles[cause] = {
            "cause": cause,
            "label": TRIGGER_LABELS.get(cause, cause),
            "group": "weather" if cause in WEATHER_TRIGGERS else ("spontaneous" if cause == "no_apparent_trigger" else "human_geological"),
            "n": n,
            "weather_n": len(hgrp),
            "rain72_median": _quantile(hwet, 0.50) if hwet else 0.0,
            "rain72_p75": _quantile(hwet, 0.75) if hwet else 0.0,
            "ant14_median": _quantile(hant, 0.50) if hant else 0.0,
            "category_probs": cat_probs,
            "size_probs": size_probs,
            "fatal_rate": round(fatal_ev / max(1, n), 4),
            "large_rate": round(large_share(size_probs), 4),
            "total_fatalities": tot_fat,
        }

    # 5. Seasonality & offline climatological storm envelopes (for prolonged Internet blackouts)
    north_months = Counter(e["month"] for e in events if e["lat"] >= 0 and 1 <= e["month"] <= 12)
    south_months = Counter(e["month"] for e in events if e["lat"] < 0 and 1 <= e["month"] <= 12)
    seasonal_envelope = {
        "p50_mm": rain_median,
        "p75_mm": rain_p75,
        "p90_mm": rain_p90,
        "wet_ant14_mm": ant14_wet_mm,
        "note": "Empirical 72 h rainfall quantiles from 3,901 NASA GLC x NASA POWER events used as offline storm stress tests when live forecasts expire.",
    }

    pattern = {
        "meta": {
            "catalog_events": len(events),
            "catalog_fatalities": sum(e["fatalities"] for e in events),
            "catalog_injuries": sum(e["injuries"] for e in events),
            "catalog_years": [min(e["year"] for e in events if e["year"] > 0), max(e["year"] for e in events)],
            "weather_matched_events": len(history),
            "weather_station_days": total_days,
            "weather_cells_sampled": int(baselines.get("cells_sampled", 0)),
            "weather_source": baselines.get("source", "Copernicus ERA5 via Open-Meteo Archive API"),
            "fetched_at": baselines.get("fetched_at", ""),
        },
        "calibration": {
            "rain_onset_mm": rain_p25,
            "rain_median_mm": rain_median,
            "rain_p75_mm": rain_p75,
            "rain_full_mm": rain_full_mm,
            "ant14_wet_mm": ant14_wet_mm,
            "ant14_max_amp": ant14_amp,
            "drought_days": 21,
            "drought_min_rain_mm": 40.0,
            "drought_amp": round(max(1.15, min(1.50, 1.0 + 0.15 * math.log1p(max(0.0, ds_rr - 1.0)))), 2),
            "drought_storm_rr": ds_rr,
            "freeze_thaw_rock_rr": ft_rock_rr,
            "freeze_thaw_bonus": round(min(0.14, max(0.05, 0.04 * math.log1p(max(0.0, ft_rock_rr)))), 2),
            "snowmelt_rr": sm_rr,
            "snowmelt_bonus": round(min(0.16, max(0.06, 0.05 * math.log1p(max(0.0, sm_rr)))), 2),
        },
        "priors": {
            "category": cat_prior,
            "size": size_prior,
            "fatal_rate": global_fatal_rate,
        },
        "weather_response": {
            "rain72_curve": rain72_curve,
            "ant14_curve": ant14_curve,
        },
        "terrains": terrain_profiles,
        "causes": cause_profiles,
        "extra_causes": EXTRA_CAUSES,
        "labels": {
            "settings": SETTING_LABELS,
            "triggers": TRIGGER_LABELS,
            "categories": CATEGORY_LABELS,
            "sizes": {"small": "Small", "medium": "Medium", "large": "Large", "extra_large": "Extra-large"},
        },
        "seasonality": {
            "north": [north_months.get(m, 0) for m in range(1, 13)],
            "south": [south_months.get(m, 0) for m in range(1, 13)],
        },
        "seasonal_envelope": seasonal_envelope,
    }
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(pattern, indent=2, ensure_ascii=False), encoding="utf-8")
    return pattern


def load_pattern(path: Path = PATTERN_JSON) -> dict:
    if not path.exists():
        return fit_pattern(out_json=path)
    return json.loads(path.read_text(encoding="utf-8"))


# ---- Deterministic inference function (mirrored identically in web/js/model.js) ----

def _combine_probs(p_terrain: dict[str, float], p_cause: dict[str, float], prior: dict[str, float], keys: tuple[str, ...]) -> dict[str, float]:
    """Smoothed naive-Bayes combination of terrain and active-cause distributions."""
    raw = {}
    for k in keys:
        pt = max(1e-4, float(p_terrain.get(k, 1e-4)))
        pc = max(1e-4, float(p_cause.get(k, 1e-4)))
        pr = max(1e-4, float(prior.get(k, 1e-4)))
        raw[k] = (pt * pc) / (pr ** 0.7)
    s = sum(raw.values()) or 1.0
    return {k: round(raw[k] / s, 3) for k in keys}


def lookup_rain_rr(pattern: dict, rain_72h_mm: float) -> float:
    for row in pattern["weather_response"]["rain72_curve"]:
        if row["lo"] <= rain_72h_mm < row["hi"] or row["bin"].endswith("+"):
            return float(row["relative_risk"] or 1.0)
    return 1.0


def lookup_ant14_rr(pattern: dict, ant_14d_mm: float) -> float:
    for row in pattern["weather_response"]["ant14_curve"]:
        if row["lo"] <= ant_14d_mm < row["hi"] or row["bin"].endswith("+"):
            return float(row["relative_risk"] or 1.0)
    return 1.0


def detect_active_cause(
    rain_72h_mm: float,
    ant_14d_mm: float,
    freeze_thaw_3d: int,
    snowmelt: int,
    extra_causes: list[str] | tuple[str, ...] = (),
    lat: float = 45.0,
) -> str:
    """Identify the dominant active cause from forecast weather + non-weather stressors."""
    extras = set(extra_causes)
    if "earthquake" in extras and rain_72h_mm < 120.0:
        return "earthquake"
    if "mining" in extras and rain_72h_mm < 70.0:
        return "mining"
    if "construction" in extras and rain_72h_mm < 60.0:
        return "construction"
    if "leaking_pipe" in extras and rain_72h_mm < 40.0:
        return "leaking_pipe"
    if rain_72h_mm >= 180.0 and abs(lat) <= 32.0:
        return "tropical_cyclone"
    if rain_72h_mm >= 55.0:
        return "downpour"
    if ant_14d_mm >= 110.0 and rain_72h_mm >= 20.0:
        return "continuous_rain"
    if snowmelt >= 1 and rain_72h_mm >= 8.0:
        return "snowfall_snowmelt"
    if rain_72h_mm >= 15.0:
        return "rain"
    if freeze_thaw_3d >= 1:
        return "freeze_thaw"
    if snowmelt >= 1:
        return "snowfall_snowmelt"
    return "no_apparent_trigger"


def predict_outcome(
    pattern: dict,
    terrain: str,
    rain_72h_mm: float,
    ant_14d_mm: float = 0.0,
    dry_days: float = 0.0,
    freeze_thaw_3d: int = 0,
    snowmelt: int = 0,
    extra_causes: list[str] | tuple[str, ...] = (),
    rain_threshold_mm: float | None = None,
    drought_days: float | None = None,
    drought_amp: float | None = None,
    lat: float = 45.0,
) -> dict:
    """Predict how a terrain reacts to weather + other causes and what will happen.

    Mirrored identically in web/js/model.js.
    """
    cal = pattern["calibration"]
    extras = list(extra_causes or ())
    effective_terrain = "burned_area" if "wildfire_burn" in extras else (terrain if terrain in pattern["terrains"] else "default")
    tp = pattern["terrains"].get(effective_terrain, pattern["terrains"]["default"])
    active_cause = detect_active_cause(rain_72h_mm, ant_14d_mm, freeze_thaw_3d, snowmelt, extras, lat=lat)
    cp = pattern["causes"].get(active_cause, pattern["causes"]["rain"])

    thr = float(rain_threshold_mm) if rain_threshold_mm is not None else float(cal["rain_full_mm"])
    dd_thr = float(drought_days) if drought_days is not None else float(cal["drought_days"])
    d_amp = float(drought_amp) if drought_amp is not None else float(cal["drought_amp"])

    # Antecedent wetness amplifier (continuous ramp above 50% of wet threshold)
    wet_thr = float(cal["ant14_wet_mm"])
    wet_frac = max(0.0, min(1.0, (ant_14d_mm - wet_thr * 0.4) / max(1.0, wet_thr * 0.9)))
    sat_amp = 1.0 + (float(cal["ant14_max_amp"]) - 1.0) * wet_frac

    # Drought-then-storm cracking amplifier
    drought_active = (dry_days >= dd_thr and rain_72h_mm >= float(cal["drought_min_rain_mm"]))
    eff_rain = rain_72h_mm * tp["sensitivity"] * sat_amp * (d_amp if drought_active else 1.0)
    rain_ratio = eff_rain / max(1.0, thr)
    trigger = 0.1 + 0.9 * min(1.0, rain_ratio)

    # Non-rain meteorological and human/geological boosts
    extra_boost = 0.0
    if freeze_thaw_3d >= 1:
        ft_scale = 1.35 if effective_terrain in ("bluff", "above_coast", "above_road") else 1.0
        extra_boost += float(cal["freeze_thaw_bonus"]) * ft_scale
    if snowmelt >= 1:
        extra_boost += float(cal["snowmelt_bonus"])
    for key in extras:
        spec = pattern["extra_causes"].get(key)
        if spec:
            aff = float(spec["affinities"].get(effective_terrain, 1.0))
            extra_boost += float(spec["hazard_boost"]) * aff

    # Relative risk lift vs baseline non-event day
    rr_rain = lookup_rain_rr(pattern, rain_72h_mm)
    rr_ant = lookup_ant14_rr(pattern, ant_14d_mm)
    rr_total = round(max(0.2, rr_rain * (rr_ant ** 0.4) * (1.0 + extra_boost * 4.0)), 1)

    # Predicted landslide type & size distributions
    cat_probs = _combine_probs(tp["category_probs"], cp["category_probs"], pattern["priors"]["category"], TRACKED_CATEGORIES)
    size_probs = _combine_probs(tp["size_probs"], cp["size_probs"], pattern["priors"]["size"], TRACKED_SIZES)

    # Extreme rain or earthquake shifts expected size upward
    if rain_72h_mm >= tp["rain72_p75"] * 1.4 or "earthquake" in extras:
        bump = min(0.18, 0.08 + 0.08 * min(1.0, rain_72h_mm / max(1.0, thr)))
        big = large_share(size_probs)
        lp = min(0.65, big + bump)
        rem = max(1e-4, 1.0 - lp)
        sm_tot = max(1e-4, size_probs["small"] + size_probs["medium"])
        part = size_probs["large"] / big if big > 0 else 1.0
        size_probs = {
            "small": round(size_probs["small"] / sm_tot * rem, 3),
            "medium": round(size_probs["medium"] / sm_tot * rem, 3),
            "large": round(lp * part, 3),
            "extra_large": round(lp - lp * part, 3),
        }

    top_cats = sorted(cat_probs.items(), key=lambda x: -x[1])
    top_cat, top_cat_p = top_cats[0]
    sec_cat, sec_cat_p = top_cats[1]
    top_size = max(size_probs.items(), key=lambda x: x[1])[0]

    # Expected consequence: fatality risk probability
    fatal_p = round(min(0.85, 0.55 * tp["fatal_rate"] + 0.45 * cp["fatal_rate"] + 0.15 * large_share(size_probs)), 3)

    # Plain-language forecast narrative
    t_lbl = tp["label"]
    c_lbl = cp["label"]
    cat_lbl = CATEGORY_LABELS.get(top_cat, top_cat)
    sec_lbl = CATEGORY_LABELS.get(sec_cat, sec_cat)
    size_lbl = pattern["labels"]["sizes"][top_size]

    if rain_72h_mm >= tp["rain72_median"] or extra_boost >= 0.14:
        vs_med = f"exceeds the {tp['rain72_median']:.0f} mm median trigger" if rain_72h_mm >= tp["rain72_median"] else "combines with active non-weather stressors"
        sat_txt = f" on wet ground ({ant_14d_mm:.0f} mm in prior 14 d)" if ant_14d_mm >= wet_thr * 0.6 else ""
        narrative = (
            f"Under {c_lbl.lower()} ({rain_72h_mm:.0f} mm/72 h{sat_txt}), {t_lbl.lower()} {vs_med} "
            f"({rr_total:.1f}× baseline rate). Most likely outcome: {cat_lbl.lower()} ({round(top_cat_p * 100)}%) "
            f"or {sec_lbl.lower()} ({round(sec_cat_p * 100)}%), {size_lbl.lower()} scale; "
            f"historical fatality risk {round(fatal_p * 100)}%."
        )
    else:
        narrative = (
            f"Forecast {rain_72h_mm:.0f} mm/72 h stays below the {tp['rain72_median']:.0f} mm median trigger for {t_lbl.lower()} "
            f"({rr_total:.1f}× baseline). Residual risk is mainly {cat_lbl.lower()} ({round(top_cat_p * 100)}%) "
            f"from {c_lbl.lower()}."
        )

    return {
        "terrain": effective_terrain,
        "terrain_label": t_lbl,
        "active_cause": active_cause,
        "active_cause_label": c_lbl,
        "trigger": round(trigger, 4),
        "extra_boost": round(extra_boost, 3),
        "sat_amp": round(sat_amp, 3),
        "drought_active": drought_active,
        "relative_risk": rr_total,
        "top_category": top_cat,
        "top_category_label": cat_lbl,
        "category_probs": cat_probs,
        "top_size": top_size,
        "top_size_label": size_lbl,
        "size_probs": size_probs,
        "fatal_risk": fatal_p,
        "narrative": narrative,
    }
