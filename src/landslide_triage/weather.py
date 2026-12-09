"""Weather History (NASA POWER MERRA-2 Archive) & Live Forecast (Open-Meteo) API client.

Uses free, key-less scientific weather REST APIs:
- Historical daily weather (2007-2017): NASA POWER API (https://power.larc.nasa.gov/api/temporal/daily/point)
- Live 7-day forecast + 14-day observed history: Open-Meteo Forecast API (https://api.open-meteo.com/v1/forecast)
- Terrain elevation (Copernicus DEM): Open-Meteo Elevation API (https://api.open-meteo.com/v1/elevation)

All fetched data is cached in data/ so builds and tests are deterministic and fast,
while `refresh-forecast` or browser live calls fetch up-to-the-minute forecasts.
"""

from __future__ import annotations

import concurrent.futures
import csv
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

from .catalog import CATALOG_PATH, cell_key, load_catalog, select_archive_cells

POWER_URL = "https://power.larc.nasa.gov/api/temporal/daily/point"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
ELEVATION_URL = "https://api.open-meteo.com/v1/elevation"
USER_AGENT = "landslide-triage-eindhoven/1.0"

RAIN72_BINS = [0, 5, 15, 30, 50, 80, 120, 180, 260, 10_000]
ANT14_BINS = [0, 20, 50, 100, 180, 10_000]
DRY_BINS = [0, 7, 14, 21, 30, 10_000]


def _get_json(url: str, timeout: int = 60, retries: int = 4) -> dict | list:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            last_err = exc
            if exc.code == 429 or exc.code >= 500:
                time.sleep(2.5 * (attempt + 1))
                continue
            raise
        except Exception as exc:
            last_err = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Weather API request failed after {retries} attempts: {last_err}")


def _as_list(payload: dict | list) -> list[dict]:
    return payload if isinstance(payload, list) else [payload]


def _f(val: float | None) -> float:
    if val is None:
        return 0.0
    v = float(val)
    return 0.0 if v <= -900.0 else v


def fetch_elevations(coords: list[tuple[float, float]], batch_size: int = 90) -> list[float]:
    """Fetch real DEM elevation (metres) from Open-Meteo for a list of (lat, lon) pairs."""
    out: list[float] = []
    for i in range(0, len(coords), batch_size):
        chunk = coords[i:i + batch_size]
        qs = urllib.parse.urlencode({
            "latitude": ",".join(f"{lat:.4f}" for lat, _ in chunk),
            "longitude": ",".join(f"{lon:.4f}" for _, lon in chunk),
        })
        data = _get_json(f"{ELEVATION_URL}?{qs}", timeout=30)
        elevs = data.get("elevation", [])
        out.extend(round(_f(v), 1) for v in elevs)
        if i + batch_size < len(coords):
            time.sleep(0.12)
    return out


def fetch_power_daily(lat: float, lon: float, start: str = "20070101", end: str = "20171231") -> tuple[float, dict]:
    """Fetch daily historical weather (precipitation, snowfall, Tmin/Tmax) from NASA POWER MERRA-2."""
    qs = urllib.parse.urlencode({
        "parameters": "PRECTOTCORR,T2M_MAX,T2M_MIN,PRECSNO",
        "community": "RE",
        "longitude": f"{lon:.3f}",
        "latitude": f"{lat:.3f}",
        "start": start,
        "end": end,
        "format": "JSON",
    })
    data = _get_json(f"{POWER_URL}?{qs}", timeout=45)
    coords = data.get("geometry", {}).get("coordinates", [lon, lat, 0.0])
    elev = round(_f(coords[2] if len(coords) > 2 else 0.0), 1)
    params = data.get("properties", {}).get("parameter", {})
    precip_map = params.get("PRECTOTCORR", {})
    snow_map = params.get("PRECSNO", {})
    tmax_map = params.get("T2M_MAX", {})
    tmin_map = params.get("T2M_MIN", {})
    dates_raw = sorted(precip_map.keys())
    daily = {
        "time": [f"{d[:4]}-{d[4:6]}-{d[6:8]}" for d in dates_raw],
        "precipitation_sum": [max(0.0, _f(precip_map.get(d))) for d in dates_raw],
        # PRECSNO is mm water equivalent; ~0.8 cm snow depth per mm SWE
        "snowfall_sum": [max(0.0, _f(snow_map.get(d)) * 0.8) for d in dates_raw],
        "temperature_2m_max": [_f(tmax_map.get(d)) for d in dates_raw],
        "temperature_2m_min": [_f(tmin_map.get(d)) for d in dates_raw],
    }
    return elev, daily


def compute_daily_features(daily: dict) -> list[dict]:
    """Compute rolling 72h rain, 14d antecedent rain, dry days, freeze-thaw & snowmelt per day."""
    dates = daily.get("time", [])
    precip = [max(0.0, _f(v)) for v in daily.get("precipitation_sum", [])]
    snow = [max(0.0, _f(v)) for v in daily.get("snowfall_sum", [])]
    tmax = [_f(v) for v in daily.get("temperature_2m_max", [])]
    tmin = [_f(v) for v in daily.get("temperature_2m_min", [])]
    n = len(dates)
    rows: list[dict] = []
    for t in range(n):
        r24 = precip[t]
        r72 = sum(precip[max(0, t - 2):t + 1])
        ant14 = sum(precip[max(0, t - 16):max(0, t - 2)]) if t >= 3 else sum(precip[:t])
        r30 = sum(precip[max(0, t - 29):t + 1])
        dry = 0
        idx = t - 3
        while idx >= 0 and dry < 90 and precip[idx] < 1.0:
            dry += 1
            idx -= 1
        snow7 = sum(snow[max(0, t - 6):t + 1])
        snowmelt = 1 if (snow7 >= 2.0 and tmax[t] >= 2.0) else 0
        ft3 = sum(1 for k in range(max(0, t - 2), t + 1) if tmin[k] < 0.0 and tmax[k] > 1.0)
        rows.append({
            "date": dates[t],
            "rain_24h_mm": round(r24, 1),
            "rain_72h_mm": round(r72, 1),
            "antecedent_14d_mm": round(ant14, 1),
            "rain_30d_mm": round(r30, 1),
            "dry_days": dry,
            "snow_7d_cm": round(snow7, 1),
            "snowmelt": snowmelt,
            "freeze_thaw_3d": ft3,
            "temp_min_c": round(tmin[t], 1),
            "temp_max_c": round(tmax[t], 1),
        })
    return rows


def _bin_label(val: float, edges: list[float]) -> str:
    for a, b in zip(edges, edges[1:]):
        if a <= val < b:
            return f"{a}-{b}" if b < 10_000 else f"{a}+"
    return f"{edges[-2]}+"


def fetch_and_match_history(
    catalog_path: Path = CATALOG_PATH,
    out_csv: Path | None = None,
    out_baselines: Path | None = None,
    max_cells: int = 75,
    max_workers: int = 6,
    verbose: bool = True,
) -> dict:
    """Fetch 2007-2017 daily MERRA-2 weather from NASA POWER for strategic global/European catalog cells.

    Matches every catalog event in those cells to its exact historical weather AND records
    the non-event baseline weather distribution across ~300,000 station-days.
    """
    root = catalog_path.parent
    out_csv = out_csv or (root / "catalog_weather_history.csv")
    out_baselines = out_baselines or (root / "weather_baselines.json")

    events = load_catalog(catalog_path)
    cells = select_archive_cells(events, max_cells=max_cells)
    events_by_cell: defaultdict[tuple[float, float], list[dict]] = defaultdict(list)
    for e in events:
        if 2007 <= e["year"] <= 2017:
            events_by_cell[cell_key(e["lat"], e["lon"], 1.0)].append(e)

    if verbose:
        print(f"[history] fetching 2007-2017 daily weather from NASA POWER API for {len(cells)} strategic cells...", flush=True)

    def _fetch_one(cell: tuple[float, float]) -> tuple[tuple[float, float], float, dict]:
        elev, daily = fetch_power_daily(cell[0] + 0.5, cell[1] + 0.5, "20070101", "20171231")
        return cell, elev, daily

    fetched: list[tuple[tuple[float, float], float, dict]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        futs = [pool.submit(_fetch_one, c) for c in cells]
        for done_i, fut in enumerate(concurrent.futures.as_completed(futs), start=1):
            fetched.append(fut.result())
            if verbose and (done_i % 15 == 0 or done_i == len(cells)):
                print(f"[history] fetched {done_i}/{len(cells)} cells...", flush=True)

    matched_rows: list[dict] = []
    base_rain72 = Counter()
    base_ant14 = Counter()
    base_dry = Counter()
    base_joint = Counter()
    base_drought_storm = Counter()
    base_ft = Counter()
    base_snowmelt = Counter()
    total_station_days = 0
    cell_peaks: dict[str, dict] = {}

    for cell, elev, daily in sorted(fetched, key=lambda x: x[0]):
        feats = compute_daily_features(daily)
        by_date = {r["date"]: r for r in feats}
        peak_r72 = -1.0
        peak_row = None
        for r in feats[30:]:
            total_station_days += 1
            rb = _bin_label(r["rain_72h_mm"], RAIN72_BINS)
            ab = _bin_label(r["antecedent_14d_mm"], ANT14_BINS)
            db = _bin_label(r["dry_days"], DRY_BINS)
            base_rain72[rb] += 1
            base_ant14[ab] += 1
            base_dry[db] += 1
            base_joint[f"{rb}|{ab}"] += 1
            ds = "drought_storm" if (r["dry_days"] >= 21 and r["rain_72h_mm"] >= 40.0) else "normal"
            base_drought_storm[ds] += 1
            base_ft["ft" if r["freeze_thaw_3d"] >= 1 else "no_ft"] += 1
            base_snowmelt["melt" if r["snowmelt"] == 1 else "no_melt"] += 1
            if r["rain_72h_mm"] > peak_r72:
                peak_r72 = r["rain_72h_mm"]
                peak_row = r
        if peak_row:
            cell_peaks[f"{cell[0]:.1f},{cell[1]:.1f}"] = {
                "rain_72h_mm": peak_row["rain_72h_mm"],
                "antecedent_14d_mm": peak_row["antecedent_14d_mm"],
                "dry_days": peak_row["dry_days"],
                "freeze_thaw_3d": peak_row["freeze_thaw_3d"],
                "snowmelt": peak_row["snowmelt"],
                "date": peak_row["date"],
                "elevation_m": elev,
            }
        for e in events_by_cell[cell]:
            w = by_date.get(e["date"])
            if not w:
                continue
            matched_rows.append({
                "event_id": e["event_id"],
                "date": e["date"],
                "lat": e["lat"],
                "lon": e["lon"],
                "country": e["country"],
                "admin_division": e["admin_division"],
                "setting": e["setting"],
                "trigger": e["trigger"],
                "cause_group": e["cause_group"],
                "category": e["category"],
                "size": e["size"],
                "fatalities": e["fatalities"],
                "injuries": e["injuries"],
                "elevation_m": elev,
                "rain_24h_mm": w["rain_24h_mm"],
                "rain_72h_mm": w["rain_72h_mm"],
                "antecedent_14d_mm": w["antecedent_14d_mm"],
                "rain_30d_mm": w["rain_30d_mm"],
                "dry_days": w["dry_days"],
                "snow_7d_cm": w["snow_7d_cm"],
                "snowmelt": w["snowmelt"],
                "freeze_thaw_3d": w["freeze_thaw_3d"],
                "temp_min_c": w["temp_min_c"],
                "temp_max_c": w["temp_max_c"],
            })

    fieldnames = [
        "event_id", "date", "lat", "lon", "country", "admin_division",
        "setting", "trigger", "cause_group", "category", "size",
        "fatalities", "injuries", "elevation_m",
        "rain_24h_mm", "rain_72h_mm", "antecedent_14d_mm", "rain_30d_mm",
        "dry_days", "snow_7d_cm", "snowmelt", "freeze_thaw_3d", "temp_min_c", "temp_max_c",
    ]
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    with out_csv.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(matched_rows)

    baselines = {
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "NASA POWER MERRA-2 Daily Meteorological Archive (2007-2017)",
        "cells_sampled": len(cells),
        "matched_events": len(matched_rows),
        "total_station_days": total_station_days,
        "rain72_bins": RAIN72_BINS,
        "ant14_bins": ANT14_BINS,
        "dry_bins": DRY_BINS,
        "baseline_rain72": dict(base_rain72),
        "baseline_ant14": dict(base_ant14),
        "baseline_dry": dict(base_dry),
        "baseline_joint": dict(base_joint),
        "baseline_drought_storm": dict(base_drought_storm),
        "baseline_freeze_thaw": dict(base_ft),
        "baseline_snowmelt": dict(base_snowmelt),
        "cell_peaks": cell_peaks,
    }
    out_baselines.write_text(json.dumps(baselines, indent=2), encoding="utf-8")
    if verbose:
        print(f"[history] matched {len(matched_rows):,} real landslides across {len(cells)} cells ({total_station_days:,} station-days)", flush=True)
    return baselines


def fetch_live_forecasts(
    coords: list[tuple[float, float]],
    past_days: int = 14,
    forecast_days: int = 7,
    batch_size: int = 45,
) -> list[dict]:
    """Fetch real 14-day past + 7-day forecast daily weather from Open-Meteo Forecast API."""
    results: list[dict] = []
    for i in range(0, len(coords), batch_size):
        chunk = coords[i:i + batch_size]
        qs = urllib.parse.urlencode({
            "latitude": ",".join(f"{lat:.3f}" for lat, _ in chunk),
            "longitude": ",".join(f"{lon:.3f}" for _, lon in chunk),
            "daily": "precipitation_sum,rain_sum,snowfall_sum,temperature_2m_max,temperature_2m_min",
            "past_days": past_days,
            "forecast_days": forecast_days,
            "timezone": "UTC",
        })
        items = _as_list(_get_json(f"{FORECAST_URL}?{qs}", timeout=45))
        for item in items:
            elev = round(_f(item.get("elevation")), 1)
            feats = compute_daily_features(item.get("daily", {}))
            split = min(past_days, max(0, len(feats) - forecast_days))
            fc = feats[split:]
            if not fc:
                fc = feats[-forecast_days:]
            w72 = fc[min(2, len(fc) - 1)]
            peak = max(fc, key=lambda r: (r["rain_72h_mm"], r["antecedent_14d_mm"]))
            ant14_now = round(sum(r["rain_24h_mm"] for r in feats[max(0, split - 14):split]), 1)
            dry_now = 0
            idx = split - 1
            while idx >= 0 and feats[idx]["rain_24h_mm"] < 1.0:
                dry_now += 1
                idx -= 1
            results.append({
                "elevation_m": elev,
                "forecast_start": fc[0]["date"],
                "forecast_end": fc[-1]["date"],
                "now_72h": {
                    "rain_72h_mm": w72["rain_72h_mm"],
                    "antecedent_14d_mm": ant14_now,
                    "dry_days": dry_now,
                    "freeze_thaw_3d": w72["freeze_thaw_3d"],
                    "snowmelt": w72["snowmelt"],
                    "peak_date": w72["date"],
                },
                "peak_7d": {
                    "rain_72h_mm": peak["rain_72h_mm"],
                    "antecedent_14d_mm": peak["antecedent_14d_mm"],
                    "dry_days": peak["dry_days"],
                    "freeze_thaw_3d": peak["freeze_thaw_3d"],
                    "snowmelt": peak["snowmelt"],
                    "peak_date": peak["date"],
                    "rain_7d_total_mm": round(sum(r["rain_24h_mm"] for r in fc), 1),
                },
                "daily": [
                    {
                        "date": r["date"],
                        "rain_mm": r["rain_24h_mm"],
                        "rain_72h_mm": r["rain_72h_mm"],
                        "ant_14d_mm": r["antecedent_14d_mm"],
                        "dry_days": r["dry_days"],
                        "snow_cm": r["snow_7d_cm"],
                        "snowmelt": r["snowmelt"],
                        "ft": r["freeze_thaw_3d"],
                        "tmin": r["temp_min_c"],
                        "tmax": r["temp_max_c"],
                    }
                    for r in fc
                ],
            })
        if i + batch_size < len(coords):
            time.sleep(0.15)
    return results
