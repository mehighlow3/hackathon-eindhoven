"""Measured movement: a second hazard input, for slopes that move without waiting for rain.

Some slopes move all year, driven by water deep in the slope or by rock breaking
up. The slope under Brienz/Brinzauls is one: none of its three crisis moments
followed heavy rain, so the 72 h rain trigger says little about it. Where a slope
is monitored, its velocity readings set a second hazard for the zones each moving
part (compartment) can reach, and a zone takes the higher of the two.

Two readings of the same series:
- velocity class (Cruden & Varnes 1996, Landslide types and processes): how fast
  the compartment moves at its latest reading;
- stage of the trend (Cascini et al. 2022, Landslides 19:2839): fit a power law
  s = A * t^x to the displacement since the first reading in the window. x of 1 or
  less: steady or slowing (a constant speed gives exactly 1); above 1 up to 2:
  accelerating; above 2 up to 3: failure very probable; above 3: failure inevitable.
The hazard values per class and stage are our own placeholders, like the rain
threshold in triage.py; the class and stage boundaries come from the papers.
"""

from __future__ import annotations

import math
from datetime import date

from .sources import DataBundle

SECONDS_PER_DAY = 86_400
# (upper bound in mm/s, class number, name, hazard). Cruden & Varnes give the bounds in mm/s.
VELOCITY_CLASSES = [
    (5e-7, 1, "extremely slow", 0.10),   # below 16 mm/yr
    (5e-5, 2, "very slow", 0.30),        # below 1.6 m/yr
    (5e-3, 3, "slow", 0.55),             # below 13 m/month
    (5e-1, 4, "moderate", 0.75),         # below 1.8 m/h
    (5e1, 5, "rapid", 0.95),             # below 3 m/min
    (5e3, 6, "very rapid", 1.00),        # below 5 m/s
    (math.inf, 7, "extremely rapid", 1.00),
]
# (upper bound of x, inclusive, stage, hazard). The stage names are the three deformation
# stages of Luo et al. (2024): initial (slowing, x < 1), uniform (steady, x = 1) and
# accelerated (x > 1); x within 0.1 below 1 counts as uniform, to absorb reading noise.
# The hazard boundaries are Cascini et al. (2022), who split acceleration in three; they
# are kept after the colon and set the hazard exactly as before.
STAGES = [
    (0.9, "initial deformation", 0.0),
    (1.0, "uniform deformation", 0.0),
    (2.0, "accelerated deformation", 0.55),
    (3.0, "accelerated deformation: failure very probable", 0.80),
    (math.inf, "accelerated deformation: failure inevitable", 1.00),
]
PAPER_STAGES = ("initial deformation", "uniform deformation", "accelerated deformation")
TREND_WINDOW_DAYS = 60       # readings this recent enter the power-law fit
MIN_TREND_READINGS = 3
MAX_READING_AGE_DAYS = 365   # an older latest reading no longer says how the slope moves now


def velocity_class(v_m_per_day: float) -> tuple[int, str, float]:
    mm_s = v_m_per_day * 1000.0 / SECONDS_PER_DAY
    for bound, n, name, hazard in VELOCITY_CLASSES:
        if mm_s < bound:
            return n, name, hazard
    raise ValueError(v_m_per_day)


def trend_exponent(readings: list[tuple[date, float]]) -> float | None:
    """x of s = A * t^x, fitted (least squares in log-log) to the displacement since the first reading.

    readings: (date, velocity in m/day), sorted by date. The displacement between two
    readings is the mean of their velocities times the days between them.
    """
    if len(readings) < MIN_TREND_READINGS:
        return None
    t0, s, pts = readings[0][0], 0.0, []
    for (d1, v1), (d2, v2) in zip(readings, readings[1:]):
        s += (v1 + v2) / 2 * (d2 - d1).days
        t = (d2 - t0).days
        if t > 0 and s > 0:
            pts.append((math.log(t), math.log(s)))
    if len(pts) < 2:
        return None
    mx = sum(p[0] for p in pts) / len(pts)
    my = sum(p[1] for p in pts) / len(pts)
    sxx = sum((p[0] - mx) ** 2 for p in pts)
    if sxx == 0:
        return None
    return round(sum((p[0] - mx) * (p[1] - my) for p in pts) / sxx, 2)


def paper_stage(name: str) -> str:
    """The paper's stage of a STAGES name: the part before any colon ('' for no trend)."""
    return name.split(":")[0]


def stage(x: float | None) -> tuple[str, float]:
    if x is None:
        return "", 0.0
    for bound, name, hazard in STAGES:
        if x <= bound:
            return name, hazard
    raise ValueError(x)


def scenario_date(data: DataBundle, scenario_id: str) -> date | None:
    for s in data.case.get("scenario", []):
        if s["id"] == scenario_id and s.get("date"):
            return date.fromisoformat(str(s["date"]))
    return None


def compartment_state(data: DataBundle, compartment_id: str, on: date) -> dict | None:
    """What the readings up to `on` say about one compartment; None without a recent reading."""
    rows = sorted((r for r in data.movement if r["compartment_id"] == compartment_id and date.fromisoformat(r["date"]) <= on),
                  key=lambda r: r["date"])
    if not rows:
        return None
    last = rows[-1]
    age = (on - date.fromisoformat(last["date"])).days
    if age > MAX_READING_AGE_DAYS:
        return None
    window = [(date.fromisoformat(r["date"]), r["velocity_m_per_day"]) for r in rows
              if (on - date.fromisoformat(r["date"])).days <= TREND_WINDOW_DAYS]
    x = trend_exponent(window)
    n, cname, h_v = velocity_class(last["velocity_m_per_day"])
    sname, h_s = stage(x)
    comp = next((c for c in data.compartments if c["compartment_id"] == compartment_id), {})
    return {
        "compartment_id": compartment_id, "name": comp.get("name", compartment_id),
        "date": last["date"], "age_days": age, "velocity_m_per_day": last["velocity_m_per_day"],
        "reported": last.get("reported", ""), "source": last.get("source", ""), "url": last.get("url", ""),
        "class": n, "class_name": cname, "x": x, "stage": sname, "readings": len(window),
        "hazard": max(h_v, h_s),
    }


def zone_movement(data: DataBundle, scenario_id: str) -> dict[str, dict]:
    """zone_id -> the state of the most hazardous compartment that reaches it, for this scenario's date."""
    on = scenario_date(data, scenario_id)
    if on is None or not data.movement:
        return {}
    states = {c["compartment_id"]: compartment_state(data, c["compartment_id"], on) for c in data.compartments}
    out = {}
    for z in data.zones:
        here = [states[c] for c in z.get("compartments", []) if states.get(c)]
        if here:
            # on a tie the fresher reading wins: it says more about the scenario date
            out[z["zone_id"]] = max(here, key=lambda s: (s["hazard"], -s["age_days"]))
    return out
