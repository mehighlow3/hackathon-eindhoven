"""What-if planning: the most risk reduction a budget can buy.

For every asset that is not GREEN, the planner may pick one main measure
(drainage, structural, nature-based) and one monitoring measure, only from the
measures the guardrails allow. It then chooses the combination that removes the
most risk within the budget: an exact multiple-choice knapsack on steps of UNIT
(10 kEUR by default; a case can set its own budget steps and unit in its config).
Small enough to explain on a slide, exact enough to defend.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from .guardrails import measure_allowed
from .sources import DataBundle
from .triage import triage

BUDGET_STEPS = [0, 100_000, 250_000, 500_000, 750_000, 1_000_000, 1_500_000, 2_000_000, 3_000_000]
UNIT = 10_000


@dataclass
class Plan:
    budget: int
    spent: int
    picks: list[dict] = field(default_factory=list)       # asset_id, measure_id, name, cost
    blocked: list[dict] = field(default_factory=list)     # asset_id, measure, rule (G4 refusals)
    risk_before: float = 0.0
    risk_after: float = 0.0
    red_before: int = 0
    red_after: int = 0
    amber_before: int = 0
    amber_after: int = 0
    after: dict = field(default_factory=dict)            # asset_id -> class after the plan


def budget_steps(data: DataBundle) -> list[int]:
    return [int(b) for b in data.case.get("budget_steps", BUDGET_STEPS)]


def unit(data: DataBundle) -> int:
    return int(data.case.get("unit", UNIT))


def _choices(risk: float, allowed: list[dict], step: int = UNIT) -> list[tuple[int, float, list[dict], float]]:
    """(cost in units, risk removed, measures, hazard cut) for each option of one asset."""
    mains = [m for m in allowed if m["category"] != "monitoring"]
    monitors = [m for m in allowed if m["category"] == "monitoring"]
    out = [(0, 0.0, [], 0.0)]
    for main in [None, *mains]:
        for mon in [None, *monitors]:
            picked = [m for m in (main, mon) if m is not None]
            if not picked:
                continue
            keep = 1.0
            for m in picked:
                keep *= 1 - m["hazard_reduction"]
            cost = sum(int(round(m["cost_eur"] / step)) for m in picked)
            out.append((cost, risk * (1 - keep), picked, 1 - keep))
    return out


def plan(data: DataBundle, scenario_id: str, budget: int, use_shared_inspections: bool = True,
         guardrails: bool = True) -> Plan:
    base = triage(data, scenario_id, use_shared_inspections)
    assets = {a["asset_id"]: a for a in data.assets}
    groups, blocked = [], []
    for r in base:
        if r.triage_class == "GREEN":
            continue
        allowed = []
        for m in data.measures:
            verdict = measure_allowed(m, assets[r.asset_id], enforce=guardrails)
            if verdict.allowed:
                allowed.append(m)
            elif verdict.rule == "G4":
                blocked.append({"asset_id": r.asset_id, "measure": m["name"], "rule": "G4"})
        groups.append((r.asset_id, _choices(r.risk, allowed, unit(data))))

    cap = budget // unit(data)
    best = [0.0] * (cap + 1)                      # best risk removed with at most b units
    picks_at: list[list] = [[] for _ in range(cap + 1)]
    for aid, choices in groups:
        new_best, new_picks = best[:], [p[:] for p in picks_at]
        for b in range(cap + 1):
            for cost, gain, measures, cut in choices:
                if cost and cost <= b and best[b - cost] + gain > new_best[b] + 1e-12:
                    new_best[b] = best[b - cost] + gain
                    new_picks[b] = picks_at[b - cost] + [(aid, measures, cut)]
        best, picks_at = new_best, new_picks

    chosen = picks_at[cap]
    cut = {aid: c for aid, _, c in chosen}
    picks = [{"asset_id": aid, "measure_id": m["measure_id"], "name": m["name"], "cost": int(m["cost_eur"])}
             for aid, ms, _ in chosen for m in ms]
    after = triage(data, scenario_id, use_shared_inspections, hazard_reduction=cut)
    count = lambda rs, c: sum(1 for r in rs if r.triage_class == c)
    return Plan(budget, sum(p["cost"] for p in picks), picks, blocked,
                round(sum(r.risk for r in base), 3), round(sum(r.risk for r in after), 3),
                count(base, "RED"), count(after, "RED"), count(base, "AMBER"), count(after, "AMBER"),
                {r.asset_id: r.triage_class for r in after})
