"""Data-space mock: usage policies on sensitive data, and what each role may see.

The policies are written in the shape of ODRL (permission, assigner, assignee,
action, constraint, duty) so they can move to a real connector later. Open data
needs no policy; only the road operator's inspections are restricted.
"""

from __future__ import annotations

POLICIES = [
    {
        "uid": "policy-inspections-safety",
        "target": "inspections",
        "assigner": "Provincial road operator",
        "assignee": "Regional civil protection authority",
        "action": "use",
        "constraint": {"purpose": "landslide safety triage", "until": "2027-12-31"},
        "duty": "Log every use; do not pass the raw reports to third parties",
        "prohibition": "Publication of inspection notes to citizens",
    },
]

ROLES = {
    "authority": {
        "label": "Regional civil protection authority",
        "sees": "All assets, scores, evidence, and the operator's inspections when the policy is accepted",
        "types": None,
        "scores": True,
        "evidence": True,
        "inspections": True,
    },
    "road_operator": {
        "label": "Provincial road operator",
        "sees": "Its roads and bridge with scores and evidence, including its own inspections; settlements by class only",
        "types": ["road_segment", "bridge"],
        "scores": True,
        "evidence": True,
        "inspections": True,
    },
    "citizen": {
        "label": "Resident or traveller",
        "sees": "A plain status per road and place; no scores, no method, no inspection notes",
        "types": None,
        "scores": False,
        "evidence": False,
        "inspections": False,
    },
}

CITIZEN_MESSAGE = {
    ("road_segment", "RED"): "Road closed. Use the signed diversion.",
    ("bridge", "RED"): "Bridge closed. Use the signed diversion.",
    ("settlement", "RED"): "Leave the area now and follow the evacuation route.",
    ("building", "RED"): "Building closed. Follow the instructions of civil protection.",
    ("railway_segment", "RED"): "Line closed. Use the replacement bus.",
    ("road_segment", "AMBER"): "Open, but expect checks and short closures.",
    ("bridge", "AMBER"): "Open, but expect checks and short closures.",
    ("settlement", "AMBER"): "Prepare: keep a bag ready and watch for alerts.",
    ("building", "AMBER"): "Open. Staff have been told to watch for alerts.",
    ("railway_segment", "AMBER"): "Trains run, but expect checks and short stops.",
}


def citizen_message(asset_type: str, triage_class: str) -> str:
    return CITIZEN_MESSAGE.get((asset_type, triage_class), "No action needed.")
