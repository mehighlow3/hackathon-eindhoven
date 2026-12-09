"""The lst: vocabulary as an OWL ontology (lst.ttl), aligned with Luo et al. (2024).

The triage pipeline does not read it: scores and SPARQL results are the same with
or without it. Merge it into a scenario graph to query by paper concept, for
example every ``lst:ElementAtRisk`` through ``rdf:type/rdfs:subClassOf*``.
"""

from __future__ import annotations

from pathlib import Path

from rdflib import OWL, RDF, RDFS, Graph, Namespace, URIRef

ONTOLOGY_PATH = Path(__file__).parent / "lst.ttl"
ONTOLOGY_IRI = "https://example.org/landslide-triage/def"
LST = Namespace(ONTOLOGY_IRI + "#")
SKOS = Namespace("http://www.w3.org/2004/02/skos/core#")
SOSA = Namespace("http://www.w3.org/ns/sosa/")
DCT = Namespace("http://purl.org/dc/terms/")
BRANCHES = (LST.BasicInformation, LST.Mechanism, LST.DeformationMechanism)
RULES = ((LST.positivelyPromotes, "promotes"), (LST.negativelyInhibits, "inhibits"), (LST.influences, "influences"))
ROLES = ((LST.TriggeringFactor, "triggering"), (LST.IntrinsicFactor, "intrinsic"))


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


def _name(term) -> str:
    return str(term).rsplit("#", 1)[-1]


def _label(g: Graph, term) -> str:
    return str(g.value(term, RDFS.label) or _name(term))


def _paper_term(g: Graph, cls) -> str:
    alts = sorted(str(a) for a in g.objects(cls, SKOS.altLabel))
    return alts[0] if alts else ""


def summary(g: Graph | None = None) -> dict:
    """What the website shows of the ontology: the paper's three concepts with our terms
    under each, the rules the triage applies, and which of our classes are paper concepts."""
    g = g if g is not None else load_ontology()
    expressed: dict = {}
    for prop, target in g.subject_objects(LST.expressesFactor):
        expressed.setdefault(target, []).append("lst:" + _name(prop))

    def terms(cls) -> list[dict]:
        def codes(ind) -> list[str]:
            own = ["lst:" + _name(ind)] if (ind, RDF.type, SOSA.ObservableProperty) in g else []
            return own + sorted(expressed.get(ind, []))

        out = [{"label": _label(g, ind), "codes": codes(ind)}
               for ind in g.subjects(RDF.type, cls) if (ind, RDF.type, OWL.NamedIndividual) in g]
        if cls in expressed:
            out.append({"label": "values of", "codes": sorted(expressed[cls])})
        return sorted(out, key=lambda t: t["label"])

    def subs(cls, depth: int) -> list[dict]:
        out = []
        for c in sorted(g.subjects(RDFS.subClassOf, cls), key=lambda c: _label(g, c)):
            out.append({"name": _label(g, c), "paper": _paper_term(g, c), "depth": depth, "terms": terms(c)})
            out += subs(c, depth + 1)
        return out

    branches = [{"name": _label(g, b), "paper": _paper_term(g, b), "subs": subs(b, 0)} for b in BRANCHES]

    rules = []
    for prop, word in RULES:
        for factor in g.subjects(prop, LST.LandslideHazard):
            role = next((r for cls, r in ROLES if (factor, RDF.type, cls) in g), "")
            rules.append({"factor": _label(g, factor), "rule": word, "role": role})
    rules.sort(key=lambda r: ([w for _, w in RULES].index(r["rule"]), r["factor"]))

    paper_classes = {c for c in g.subjects(DCT.source, LST.Luo2024) if (c, RDF.type, OWL.Class) in g}
    aligned = []
    for c in g.subjects(RDF.type, OWL.Class):
        if c in paper_classes or not str(c).startswith(str(LST)):
            continue
        sup = next((s for s in g.transitive_objects(c, RDFS.subClassOf) if s in paper_classes), None)
        if sup is not None:
            aligned.append({"ours": "lst:" + _name(c), "paper": _paper_term(g, sup) or _label(g, sup)})
    aligned.sort(key=lambda a: (a["paper"], a["ours"]))

    lst_terms = lambda t: {s for s in g.subjects(RDF.type, t) if isinstance(s, URIRef) and str(s).startswith(str(LST))}
    return {
        "file": "graph/" + ONTOLOGY_PATH.name,
        "version": str(g.value(URIRef(ONTOLOGY_IRI), OWL.versionInfo) or ""),
        "source": str(g.value(LST.Luo2024, DCT.bibliographicCitation) or ""),
        "triples": len(g),
        "classes": len(lst_terms(OWL.Class)),
        "properties": len(lst_terms(OWL.ObjectProperty) | lst_terms(OWL.DatatypeProperty)),
        "branches": branches,
        "rules": rules,
        "aligned": aligned,
    }
