"""The lst: vocabulary as an OWL ontology (lst.ttl), aligned with Luo et al. (2024).

The triage pipeline does not read it: scores and SPARQL results are the same with
or without it. Merge it into a scenario graph to query by paper concept, for
example every ``lst:ElementAtRisk`` through ``rdf:type/rdfs:subClassOf*``.
"""

from __future__ import annotations

from pathlib import Path

from rdflib import Graph

ONTOLOGY_PATH = Path(__file__).parent / "lst.ttl"
ONTOLOGY_IRI = "https://example.org/landslide-triage/def"


def load_ontology() -> Graph:
    g = Graph()
    g.parse(ONTOLOGY_PATH, format="turtle")
    return g


def with_ontology(data: Graph) -> Graph:
    """A new graph holding the scenario graph plus the ontology; ``data`` is left unchanged."""
    out = Graph()
    for prefix, ns in data.namespaces():
        out.bind(prefix, ns, replace=True)
    out += data
    out += load_ontology()
    return out
