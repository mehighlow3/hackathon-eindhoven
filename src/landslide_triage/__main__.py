"""Command line: python -m landslide_triage <command>

    fetch-history      fetch ERA5 historical weather for catalog cells and fit the predictive pattern
    refresh-forecast   fetch live 7-day Open-Meteo forecasts & 14-day history for all cases
    build              run all scenarios and write the website to build/site/ (and each case folder)
    serve              build, then serve build/site/ on http://127.0.0.1:8791 and open it
    query NAME         run src/landslide_triage/queries/NAME.rq on one scenario's graph
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .sources import ROOT


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(prog="python -m landslide_triage")
    sub = p.add_subparsers(dest="cmd", required=True)

    fh = sub.add_parser("fetch-history", help="fetch ERA5 historical weather and fit the predictive pattern")
    fh.add_argument("--cells", type=int, default=40, help="number of strategic 1-deg cells to sample")

    sub.add_parser("refresh-forecast", help="fetch live Open-Meteo 7-day forecast + 14-day history for all cases")
    sub.add_parser("build", help="write the website to build/site/")

    s = sub.add_parser("serve", help="build, then serve the website locally")
    s.add_argument("--port", type=int, default=8791)
    s.add_argument("--no-open", action="store_true", help="do not open a browser")

    q = sub.add_parser("query", help="run a SPARQL query file")
    q.add_argument("name", help="file name in queries/ without .rq, e.g. red_assets or europe_hotspots")
    q.add_argument("--scenario", default="live_forecast")
    q.add_argument("--config", help="a case config, e.g. config/cases/brienz.toml (default: config/sources.toml)")
    q.add_argument("--open-only", action="store_true", help="without the shared inspections")
    args = p.parse_args(argv)

    if args.cmd == "fetch-history":
        from .pattern import fit_pattern
        from .weather import fetch_and_match_history
        fetch_and_match_history(max_cells=args.cells, verbose=True)
        pat = fit_pattern()
        m = pat["meta"]
        print(f"fitted predictive pattern: {m['catalog_events']:,} catalog events, {m['weather_matched_events']:,} ERA5-matched events")
    elif args.cmd == "refresh-forecast":
        from .pattern import fit_pattern
        from .real_data import build_global_cells_and_forecast, upgrade_case_real_layers
        fit_pattern()
        meta = build_global_cells_and_forecast(ROOT, verbose=True)
        print("refreshed global forecast:", meta["forecast_start"], "to", meta["forecast_end"])
        for cid in ("brienz", "modigliana"):
            if (ROOT / "config" / "cases" / f"{cid}.toml").exists():
                m = upgrade_case_real_layers(ROOT, cid, verbose=True)
                print(f"refreshed {cid} real region + live forecast:", m["forecast_start"], "to", m["forecast_end"])
    elif args.cmd in ("build", "serve"):
        from .website import build_all
        indexes = build_all()
        index = indexes[0]
        for i in indexes:
            print("wrote", i.parent.relative_to(ROOT), "(website, data bundle, graphs as Turtle)")
        if args.cmd == "serve":
            import functools
            import http.server
            import webbrowser

            class NoCache(http.server.SimpleHTTPRequestHandler):
                def end_headers(self):
                    self.send_header("Cache-Control", "no-cache")
                    super().end_headers()

            handler = functools.partial(NoCache, directory=str(index.parent))
            url = f"http://127.0.0.1:{args.port}/"
            with http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler) as httpd:
                print("serving", url, "(Ctrl+C to stop)")
                if not args.no_open:
                    webbrowser.open(url)
                try:
                    httpd.serve_forever()
                except KeyboardInterrupt:
                    pass
    else:
        from .graph import build_graph, run_query
        from .screening import screen
        from .sources import load_all
        from .triage import triage
        data = load_all(ROOT, Path(args.config) if args.config else None)
        shared = not args.open_only
        g = build_graph(
            data, args.scenario, triage(data, args.scenario, shared), shared,
            screening=screen(data, args.scenario),
        )
        rows = run_query(g, args.name)
        for row in rows:
            print(" | ".join(f"{k}={v}" for k, v in row.items()))
        print(f"{len(rows)} row(s) from a graph of {len(g)} triples")
    return 0


if __name__ == "__main__":
    sys.exit(main())
