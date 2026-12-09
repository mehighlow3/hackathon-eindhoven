"""Gateway rules: what the triage may recommend, and what it must never propose.

Two kinds of proposal pass through here:
- immediate actions for the current scenario (close a road, evacuate, inspect);
- planned measures from the catalogue, used by the what-if budget planner.
Every refusal names its rule, so the website can show why a proposal was blocked.
"""

from __future__ import annotations

from dataclasses import dataclass

from .triage import TriageResult

ACTIVE_STORM_MM = 80.0

RULES = {
    "G1": "Evacuation advice only for places where people live or gather, and only when the class is RED.",
    "G2": "Closure to traffic only for roads, bridges and railway lines.",
    "G3": "No construction work on a RED asset while the storm is active: secure it first, build afterwards.",
    "G4": "Never blast or excavate an unstable slope: it can trigger the slide it is meant to prevent.",
    "G5": "A measure must fit the asset type it is applied to.",
}

PEOPLE_TYPES = {"settlement", "building"}
ROAD_TYPES = {"road_segment", "bridge", "railway_segment"}   # what can be closed to traffic


@dataclass
class Proposal:
    name: str
    kind: str              # action or measure
    allowed: bool
    rule: str = ""         # rule that blocked it, if any
    measure_id: str = ""


def immediate_actions(asset: dict, result: TriageResult, rain_72h_mm: float) -> list[Proposal]:
    """What to do now, given the triage class. Blocked proposals are kept, with the rule."""
    t, cls = asset["type"], result.triage_class
    out: list[Proposal] = []

    def propose(name: str, rule: str | None):
        out.append(Proposal(name, "action", rule is None, rule or ""))

    if cls == "RED":
        propose("Close to traffic and sign a diversion", None if t in ROAD_TYPES else "G2")
        propose("Issue evacuation advice", None if (t in PEOPLE_TYPES and asset["population"] > 0) else "G1")
        propose("Emergency inspection by a geotechnical engineer", None)
        propose("Start construction of protection works", "G3" if rain_72h_mm >= ACTIVE_STORM_MM else None)
    elif cls == "AMBER":
        propose("Inspect within 48 hours", None)
        if t in ROAD_TYPES:
            propose("Clear drainage and culverts", None)
        if t in PEOPLE_TYPES:
            propose("Issue evacuation advice", "G1")
            propose("Tell residents to prepare and watch for alerts", None)
    else:
        propose("Routine monitoring", None)
    return out


def measure_allowed(measure: dict, asset: dict, enforce: bool = True) -> Proposal:
    """Planning mode (what-if): may this catalogue measure be applied to this asset?

    enforce=False switches off G4 only, to show what an unguarded optimiser would pick.
    """
    applies = measure["applies_to"]
    if "any" not in applies and asset["type"] not in applies:
        return Proposal(measure["name"], "measure", False, "G5", measure["measure_id"])
    if enforce and measure["category"] == "excavation":
        return Proposal(measure["name"], "measure", False, "G4", measure["measure_id"])
    return Proposal(measure["name"], "measure", True, "", measure["measure_id"])
