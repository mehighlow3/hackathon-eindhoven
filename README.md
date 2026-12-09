# Landslide Triage

**Early warning for a climate-stressed built environment.** Team 1's project at the 4TU/14UAS × EC³ Winter School, Eindhoven, 8–10 December 2026. Element **Earth**, domain **Linked Data & Data Spaces**.

Landslide susceptibility maps are static: they show where a slope *could* fail, not where it is about to fail. This project links the ground data with the rain forecast and with the roads, bridges and buildings people depend on. It then triages them in three steps:

1. **Screen Europe: where should we look?** Every 0.5° cell of Europe gets a hazard score and a risk score.
2. **Triage the valley: what do we do there?** Every road, bridge and building in a pilot valley gets a level, **3 Act now**, **2 Inspect** or **1 Monitor**, with its reasons and its evidence.
3. **Plan the budget: what should we invest in?** A planner picks the measures that remove the most risk for the money. Five guardrail rules block unsafe ideas.

Every result can be traced back to its data through a Linked Data knowledge graph. The road operator's sensitive inspections are used under a data-space usage policy instead of being copied.

> **All data is example data for now.** The Europe grid, the storms and the pilot valley are synthetic, so the whole chain could be built and tested first. Each data layer has a slot for its real source; the candidates are in [docs/Data sources.md](docs/Data%20sources.md).

## Contents

- [Run it](#run-it)
- [What it does](#what-it-does)
- [How it is computed](#how-it-is-computed)
- [Example results](#example-results)
- [What is real and what is not](#what-is-real-and-what-is-not)
- [Project layout](#project-layout)
- [Tests](#tests)
- [Status and next steps](#status-and-next-steps)
- [Team workflow](#team-workflow)

## Run it

It needs Python 3.11 or newer, and an internet connection for the map tiles. From the repository root, in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:PYTHONPATH = 'src'
.\.venv\Scripts\python.exe -m landslide_triage serve
```

On macOS or Linux:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
export PYTHONPATH=src
.venv/bin/python -m landslide_triage serve
```

`serve` builds the website, serves it on http://127.0.0.1:8791 and opens your browser. Stop it with Ctrl+C.

These commands call the venv's own Python, so they work without activating the venv. If you activate it (`.venv\Scripts\activate`), plain `python` works too.

| Command, after `python -m landslide_triage` | What it does |
| --- | --- |
| `build` | Runs every scenario and writes the website to `build/site/`, with the knowledge graphs in `build/site/graph/`. |
| `serve` | Builds, then serves `build/site/` on http://127.0.0.1:8791 and opens it. `--port 8792` uses another port; `--no-open` skips the browser. |
| `query NAME` | Runs `src/landslide_triage/queries/NAME.rq` on one scenario's graph and prints the rows. `--scenario storm` picks the scenario (the default is `drought_storm`); `--open-only` leaves out the shared inspections. |
| `example-data` | Regenerates the example tables in `data/example/`. |

`python -m pytest` runs the tests. It finds `src/` by itself, through `pyproject.toml`.

### If something goes wrong

- **`No module named 'rdflib'`.** You ran the system Python, not the venv's. Call `.\.venv\Scripts\python.exe` as above. That also gets round PowerShell refusing to run `activate` on machines where scripts are disabled.
- **`No module named landslide_triage`.** Set `PYTHONPATH` to `src` first: `$env:PYTHONPATH = 'src'`.
- **The map stays blank.** The map tiles come from the internet. Everything else works offline.
- **Port 8791 is busy.** Use `serve --port 8792`.
- **Git lists `.claude/skills/*` as deleted (Windows).** This is harmless; never commit it. See [Team workflow](#team-workflow).

## What it does

The website has five pages, in the menu at the top. On a phone, the menu sits behind the menu button. Every page and section has its own address, such as `#/method/me-risk`, so you can link straight to it. The browser remembers your settings.

Two controls in the header work on every page:

- **Simulation**: the scenario that every page shows. You change it on the live map.
- **View as**: Civil protection, Road operator or Resident (see [Roles](#roles)).

### Overview

The question the tool answers: *which roads and homes need action before the next storm?* The page shows the situation now (the scenario and the counts per level), scenarios to try, the three steps, what makes the tool different, and the example-data note. A dot map of Europe shows every cell coloured by level.

### Live map

**Level 1, Europe screening.** Europe on a globe, with one square per 0.5° cell (about 55 × 40 km). That's 3,151 cells.

- Colour the cells by **Level**, **Hazard**, **Rain**, **Ground** (susceptibility) or **People**. In every mode except Level, red and amber dots mark the hotspot cells.
- Hover over a cell to see its numbers; click it for its details.
- The results panel on the right counts the cells at Act now and at Inspect, and the people living in them. It lists the hotspots, Act now first.
- Click the **Pilot valley** pin to fly down to level 2.

**Level 2, Pilot valley.** The 15 roads, bridges and buildings of the pilot valley.

- Slope zones are coloured by **Hazard**, **Rain** or **Ground**. Roads (lines) and places (dots) are coloured by level. Past landslides are triangles; boreholes are squares.
- Click an asset to see:
  - its level;
  - **Why**: the reasons for the level;
  - **Do now**: the actions allowed;
  - **Blocked by guardrails**: the actions refused, each with its rule;
  - **Evidence**: the data behind it, with links to the source records.
- **Show the valley after the plan** recolours the assets as they would be after the budget plan.

**Map tools:**

- **Map**, **Terrain** or **Satellite** base map, and **3D**, which tilts the valley over the terrain.
- Zoom, rotation and a scale bar.
- **Legend:** explains the colours, counts the levels, and links to *What the levels mean*.
- **Smaller screens:** on a tablet, a **Results** button opens the results; on a phone, **Simulate** and **Results** tabs sit over a full-screen map.

**Simulation panel** (on the left). Every change re-runs the model at once and updates every page.

| Control | What it changes | Range |
| --- | --- | --- |
| Weather | The scenario: **Calm week** (light autumn rain), **Storm** (72 hours of heavy rain against the Eastern Alps), **After drought** (a storm after 7 dry weeks) or **Your storm** | 4 choices |
| Your storm | Drag the blue storm marker anywhere on the Europe map, and set its rain and its size | 40–320 mm in 72 h; 60–700 km |
| Forecast amount | Scales all the rain, for forecast uncertainty | ×0.5 to ×2 |
| Warmer climate | Adds 7 % to the rain per degree of warming | Today, +1.5, +2, +3 °C |
| Dry days before the rain | Sets the dry spell everywhere; *As scenario* resets it | 0–90 days |
| Data space | Uses the road operator's inspections, under its usage policy | on or off |
| Model settings | The rain that counts as a full trigger, when a drought counts and how much it adds, and the four level thresholds. *Restore defaults* resets them | 80–250 mm; 10–60 dry days; ×1 to ×2.5; thresholds 0.1–0.95 |
| Reset | Goes back to the storm, with default settings | |

### Assets & actions

- **Asset table.**
  - Columns: **Level**, **Asset**, **Hazard**, **Risk**, **Confidence**, **Main drivers** and **Next step**.
  - Filter by level or by type, search by name, and sort by any column.
  - Click a row for its reasons and its evidence. On a phone, the rows become cards.
- **After the plan** shows the levels as they would be after the budget plan.
- **Budget planner.**
  - Choose a budget from €0 to €3M.
  - It shows the Act now and Inspect counts and the total risk, before and after.
  - It lists the chosen measures for each asset, with their cost and the asset's level before → after.
  - Switch **Guardrails off** to see what an optimiser without rules would pick: controlled blasting, flagged in red.

### Data & sources

- **Sources**:
  - one card per dataset, with its publisher, date, licence and file, marked *example* or *real*;
  - how to connect a real source in three steps.
- **Data space: shared, not copied**:
  - the usage policy on the inspections;
  - *What sharing changes, right now*: which assets change in hazard or confidence with and without the inspections;
  - *Who sees what*, for each role.
- **Knowledge graph**:
  - its size for each scenario, with and without the inspections;
  - the provenance of one result: the result, the records it was derived from, and the datasets behind those records.
- **SPARQL queries**: the three queries the build runs, each with its results.
- **Downloads**: the six knowledge graphs as Turtle, and every input table as CSV.

### How it works

The method, explained in the browser:

- the pipeline;
- the hazard formula, with a chart of hazard against rain for each ground class, with and without a drought;
- the three levels, with their live thresholds and a chart of every asset by hazard and risk;
- the factors for local evidence and confidence;
- the guardrail rules, and the measures the planner can choose;
- a live **model check**, which confirms that the browser gives the same answers as Python;
- the limits of the model, and the credits.

### Roles

| View as | Sees |
| --- | --- |
| Civil protection (the regional authority) | All assets, scores and evidence, and the operator's inspections when the policy is accepted |
| Road operator | Its roads and its bridge, with scores and evidence, including its own inspections; settlements and buildings by level only |
| Resident or traveller | A plain message for each road and place, such as "Road closed. Use the signed diversion."; no scores, no method and no inspection notes |

## How it is computed

The build runs these steps, all in `src/landslide_triage/`:

1. `sources.py` loads every data layer named in `config/sources.toml`.
2. `screening.py` screens the Europe grid (level 1).
3. `triage.py` triages the assets of the pilot valley (level 2).
4. `guardrails.py` decides which actions and measures are allowed, and `whatif.py` plans the budget.
5. `graph.py` turns everything into a knowledge graph and runs the SPARQL queries.
6. `website.py` writes the website to `build/site/`, with every input and Python's own results.

The browser then runs its own copy of steps 2 to 4 (`web/js/model.js`). That's why every control responds at once, without a server.

### Inputs

| Layer | File in `data/example/` | What the example holds |
| --- | --- | --- |
| Europe grid | `europe_cells.csv` | 3,151 land cells of 0.5°, between 35° and 71.5° N and between 11° W and 32° E, each with its mean susceptibility (class 1 to 5) and its population |
| Europe rain | `europe_rain.csv` | The rain over 72 hours and the dry days before it, for each cell and scenario |
| Slope zones | `zones.csv` | 192 zones of 0.0125° (about 1.4 × 1 km), in a 16 × 12 grid over the pilot valley, each with a susceptibility class from 1 to 5 |
| Valley rain | `scenarios.csv` | The rain over 72 hours and the dry days before it, for each zone and scenario |
| Assets | `assets.csv` | 15 assets: 8 road segments, 1 bridge, 4 settlements and 2 buildings, each with its location, criticality (0 to 1) and people |
| Boreholes | `boreholes.csv` | 6 boreholes, each with its soil type, depth to bedrock and a link to its record |
| Past landslides | `landslides.csv` | 8 events, the latest on 30 October 2018, each with a link to its record |
| Inspections (sensitive) | `inspections.csv` | 3 inspections by the road operator: cracks seen, drainage blocked, date and note |
| Measures | `measures.csv` | 7 measures, each with its cost, hazard reduction and the asset types it fits |

| Scenario | Rain in the valley over 72 h | Dry days before | Highest rain in Europe |
| --- | --- | --- | --- |
| Calm week (`calm`) | 10–18 mm | 6 | 22 mm |
| Storm (`storm`) | 70–145 mm | 4 | 187 mm |
| After drought (`drought_storm`) | 60–123 mm | 48 | 159 mm |

The pilot valley (46.22–46.37° N, 11.80–12.00° E) lies inside the Europe cell `E011.5N46.0`, in the Eastern Alps.

### Level 1: Europe screening

For each cell (`screening.py`):

```
ground   = 0.1 + 0.225 × (susceptibility − 1)          class 1 → 0.1, class 5 → 1.0
ratio    = rain over 72 h ÷ 150 mm
           × 1.5 if the soil was dry for 30 days or more and at least 50 mm of rain falls
trigger  = 0.1 + 0.9 × min(1, ratio)
hazard   = min(1, ground × trigger)
exposure = min(1, log10(people) ÷ log10(3,000,000))     0 for an empty cell
risk     = hazard × exposure
```

The level then follows from the hazard and the risk (see [The three levels](#the-three-levels)). The **hotspots** are the cells that are not at Monitor: Act now first, then by risk.

### Level 2: asset triage

For each road, bridge and building (`triage.py`):

1. **Zone hazard.** Every slope zone gets a hazard from the same formula as a cell, using its own class and rain.
2. **Worst zone nearby.** The asset takes the highest hazard among the zone it sits in and that zone's 8 neighbours. A neighbour counts at 70 %, because slides travel downslope.
3. **Soil.** If a borehole lies within 2 km, the soil of the nearest one multiplies the hazard: colluvium ×1.15, clay ×1.10, weathered rock ×1.00, bedrock ×0.85. Without one, the soil is assumed to be average.
4. **History.** Add 0.10 if a past landslide happened within 1 km.
5. **Inspections**, only when they are shared: add 0.15 if cracks were seen, and 0.05 if the drainage is blocked.
6. **Planned measures**, only in the budget plan: multiply by (1 − the measures' combined reduction).
7. **Cap.** The hazard stays at 1 or below.
8. **Exposure** is the larger of the asset's criticality (a main road is 0.9, a farm track 0.3) and its people ÷ 500, capped at 1. **Risk** is hazard × exposure.

Each step that applies adds a reason, shown as *Why*, and an evidence record with its source, shown as *Evidence*. All scores are rounded to 3 decimals, the same way in Python and in the browser.

**Confidence** starts at 0.6, and stays between 0.1 and 0.95:

- +0.15 with a borehole within 2 km;
- +0.15 with an inspection no older than 60 days;
- −0.05 when the landslide inventory is more than 3 years old.

The model's "today" is fixed at 8 December 2026, so results don't change from one day to the next.

### The three levels

Cells and assets follow the same rule:

| Level | Rule, with the default thresholds | What it means |
| --- | --- | --- |
| **3 Act now** | hazard ≥ 0.65 **and** risk ≥ 0.45 | Close, evacuate or secure now |
| **2 Inspect** | hazard ≥ 0.45 **or** risk ≥ 0.25 | Inspect within 48 hours |
| **1 Monitor** | everything else | Routine monitoring |

### How the simulation changes the inputs

In the browser (`web/js/model.js`):

- **Forecast amount and warming** multiply the rain of every cell and zone by scale × (1 + 0.07 × warming in °C). The 7 % per degree is the Clausius–Clapeyron rate, a common stress test.
- **Your storm** adds a bell-shaped rain field to the calm-week rain: peak × exp(−½ × (distance ÷ (size ÷ 2))²), with the distance in km from the storm's centre.
  - By default it puts 170 mm over 260 km, centred at 46.3° N, 13.6° E, after 4 dry days.
- **Dry days** replace the scenario's dry spell in every cell and zone.
- **Model settings** replace the constants in the formulas above, in this browser only.

### Actions and guardrails

What each level proposes now (`guardrails.py`):

| Level | Proposed actions |
| --- | --- |
| Act now | Close to traffic and sign a diversion · Issue evacuation advice · Emergency inspection by a geotechnical engineer · Start construction of protection works |
| Inspect | Inspect within 48 hours · for roads and bridges: clear drainage and culverts · for places: tell residents to prepare and watch for alerts |
| Monitor | Routine monitoring |

The rules then block what must not happen. A blocked proposal stays on screen, with the rule that blocked it.

| Rule | What it blocks |
| --- | --- |
| G1 | Evacuation advice, except for places where people live or gather, and only at Act now |
| G2 | Road closure, except for road segments and bridges |
| G3 | Construction on an Act now asset while the storm is active, that is, while the valley's highest rain over 72 h is 80 mm or more |
| G4 | Blasting or excavating an unstable slope, ever: it can trigger the slide it is meant to prevent |
| G5 | A measure that doesn't fit the asset type |

### Budget planner

In `whatif.py`:

- **Choices per asset.** Every asset not at Monitor may get at most one main measure (drainage, structural or nature-based) and at most one monitoring measure. The planner only considers measures that the guardrails allow (G4 and G5).
- **Combining measures.** Two measures combine as 1 − (1 − a) × (1 − b). The risk they remove is the asset's risk × that reduction.
- **Choosing.** Costs count in steps of €10,000. An exact multiple-choice knapsack (dynamic programming over the budget) picks the combination that removes the most risk within the budget.
- **After the plan.** The valley is triaged again with the chosen reductions, which gives the levels after the plan.

| | Measure | Kind | Cost | Hazard cut | Fits |
| --- | --- | --- | --- | --- | --- |
| M1 | Clear and upgrade drainage | drainage | €40k | 20 % | roads, bridges |
| M2 | Anchored rockfall netting | structural | €220k | 35 % | roads |
| M3 | Retaining wall | structural | €450k | 45 % | roads, buildings, settlements |
| M4 | Slope reforestation and bioengineering | nature-based | €90k | 15 % | any asset |
| M5 | Slope sensors and early-warning link | monitoring | €35k | 8 % | any asset |
| M6 | Debris-flow barrier above the settlement | structural | €300k | 40 % | settlements, buildings |
| M7 | Controlled blasting of the unstable slope | excavation | €60k | 30 % | any asset, but always blocked by G4 |

The budget steps are €0, 100k, 250k, 500k, 750k, 1M, 1.5M, 2M and 3M.

### Data space

The inspections stay with the road operator. One usage policy governs their use (`policies.py`). It is written in the shape of ODRL, the W3C policy language, so it can move to a real data-space connector later:

- **`policy-inspections-safety`**:
  - the provincial road operator lets the regional civil protection authority *use* the inspections;
  - for the purpose *landslide safety triage*, until 31 December 2027;
  - duty: log every use, and don't pass the raw reports on;
  - prohibited: publishing inspection notes to citizens.

The *Data space* switch shows what the inspections change, and the roles decide who sees what.

### Knowledge graph

For each scenario, the build makes two graphs with rdflib (`graph.py`): one with the shared inspections and one with open data only. That gives 6 Turtle files. They hold:

- **Datasets**, with their publisher, licence and date (DCTERMS).
- **Slope zones, assets and Europe cells**, with their geometry (GeoSPARQL, as WKT).
- **Rain**, as an observation for each zone (SOSA).
- **Boreholes and past landslides**, linked to their source records by URL (`rdfs:seeAlso`) instead of copied.
- **The usage policy** (ODRL). The **inspections** appear in the shared graph only.
- **Triage results**, each derived from the records behind it and generated by a triage run (PROV-O: `prov:wasDerivedFrom`, `prov:qualifiedDerivation`, `prov:wasGeneratedBy`).
- **Europe screening:** every cell that isn't at Monitor is an `lst:ScreeningCell` with its result, and the pilot cell contains its assets (`geo:sfContains`).

Our own terms use the `lst:` vocabulary (`https://example.org/landslide-triage/def#`). `ontology/lst.ttl` declares every one of them in OWL and aligns them with the landslide ontology of Luo et al. (2024): basic information, mechanisms and deformation mechanisms, intrinsic and triggering factors, and the promote, inhibit and influence rules the triage applies. It also holds the paper's five hazard grades (extremely low to extremely high, 0.2 wide), its size classes (small, medium, large, extra-large) and its deformation stages (initial, uniform, accelerated), which the triage and the movement level now use for their labels. Each published Turtle file holds the scenario graph, the ontology and what the rules in `ontology/rules/` infer: the hazard grade of every result, the superclasses of every typed thing, and the factors each result considered. The triage does not read the ontology, so scores and query results are the same with or without it (`tests/test_ontology.py`). The build runs three SPARQL queries, which are also available on the command line:

| Query | Returns |
| --- | --- |
| `europe_hotspots.rq` | The cells to look at first, and how many triaged assets each one holds |
| `red_assets.rq` | The Act now assets, the people exposed, and the datasets the triage used |
| `evidence.rq` | The evidence behind every result, and where it came from |

### Website and browser model

- **The build.** `website.py` copies `web/` to `build/site/`, copies the input tables, and writes `data/bundle.js`. The bundle holds every input, the constants from the Python modules, Python's own results, the graph sizes and the query results.
- **The browser model.** The browser runs `web/js/model.js`, a copy of the screening, the triage, the guardrails and the planner, rounding the way Python does.
- **One place for each constant.** The constants come from the Python modules when the site is built, so each threshold is changed in one place.
- **Model check.** The browser compares its answers with Python's for each preset scenario. It checks:
  - the level and hazard of all 3,151 cells;
  - every asset, with and without the inspections;
  - the plan at 9 budgets, with and without guardrails.

  That makes 66 checks. *How it works* shows the result, and pytest runs the same check in Node.js.
- **Map.** MapLibre GL JS 5 on a globe. Its tiles need no API key:
  - OpenFreeMap vector tiles (positron style) for the base map;
  - AWS Terrarium elevation tiles for the hillshade and the 3D terrain;
  - the EOX Sentinel-2 cloudless 2020 mosaic for satellite.

### Constants

They are all placeholders until ticket 08 calibrates them from the literature.

| Constant | Value | Where |
| --- | --- | --- |
| Rain for a full trigger | 150 mm in 72 h | `triage.py`, `RAIN_THRESHOLD_MM` |
| Dry days before a drought counts | 30 | `triage.py`, `DROUGHT_DAYS` |
| Drought amplifier | ×1.5 | `triage.py`, `DROUGHT_AMPLIFIER` |
| Rain the amplifier needs | 50 mm | `triage.py`, `DROUGHT_MIN_RAIN_MM` |
| Level thresholds | Act now: hazard 0.65, risk 0.45; Inspect: hazard 0.45, risk 0.25 | `triage.py`, `RED_HAZARD`, `RED_RISK`, `AMBER_HAZARD`, `AMBER_RISK` |
| Soil factors | colluvium 1.15, clay 1.10, weathered rock 1.00, bedrock 0.85 | `triage.py`, `SOIL_FACTOR` |
| Borehole radius | 2 km | `triage.py`, `BOREHOLE_RADIUS_KM` |
| Past landslides: radius and bonus | 1 km, +0.10 | `triage.py`, `HISTORY_RADIUS_KM`, `HISTORY_BONUS` |
| Inspection bonuses | cracks +0.15, blocked drainage +0.05 | `triage.py`, `CRACKS_BONUS`, `DRAINAGE_BONUS` |
| Weight of a neighbouring zone | 0.70 | `triage.py`, `NEIGHBOUR_WEIGHT` |
| People for full exposure of a cell | 3,000,000 | `screening.py`, `FULL_EXPOSURE_PEOPLE` |
| Rain at which a storm counts as active (G3) | 80 mm in 72 h | `guardrails.py`, `ACTIVE_STORM_MM` |
| Budget steps and cost unit | €0 to €3M; €10k | `whatif.py`, `BUDGET_STEPS`, `UNIT` |
| Extra rain per degree of warming | 7 % | `web/js/model.js`, `CLIMATE_PER_DEGREE` |

## Example results

With the example data and the default settings, guardrails on and the inspections shared:

| Scenario | Europe cells: Act now / Inspect | Valley assets: Act now / Inspect / Monitor | The same without the inspections | Act now assets with a €1M plan | Total risk with a €1M plan |
| --- | --- | --- | --- | --- | --- |
| Calm week | 0 / 0 | 0 / 2 / 13 | 0 / 1 / 14 | 0 → 0 | 2.34 → 2.08 |
| Storm | 16 / 37 | 8 / 7 / 0 | 8 / 7 / 0 | 8 → 3 | 8.15 → 6.51 |
| After drought | 21 / 38 | 12 / 3 / 0 | 12 / 3 / 0 | 12 → 8 | 9.33 → 7.72 |

The inspections matter most when the weather is calm. The cracks found on Hillside Road, segment 2 raise its hazard from 0.32 to 0.47, which moves it from Monitor to Inspect. In the storm, they raise one asset's hazard and another's confidence, but no level changes: both roads are at Act now either way.

## What is real and what is not

- **Real:**
  - the whole chain from data to website, running end to end;
  - the knowledge graph and the queries;
  - the guardrails and the planner;
  - the map tiles.
- **Synthetic:** all the data. The Europe grid is hand-drawn, with mountain ranges as smooth blobs. The storms are invented. The pilot valley is a made-up, Dolomites-like valley.
- **Mocked:** the inspections, and the data space. The policy has ODRL's shape, but no real connector exists yet.
- **Placeholders:** every threshold and factor in [Constants](#constants).
- **Not built yet:** level 2 for any valley other than the pilot. The other hotspot cells are screened but not triaged.

## Project layout

```
config/sources.toml           the region, the pilot cell, and one slot per data layer
data/example/                 the synthetic example tables (9 CSV files)
src/landslide_triage/
  __main__.py                 the command line: build, serve, query, example-data
  sources.py                  loads every layer named in config/sources.toml
  example_data.py             generates the pilot-valley example data
  example_europe.py           generates the Europe-grid example data
  screening.py                level 1: Europe screening
  triage.py                   level 2: hazard, risk, levels, reasons, evidence, confidence
  guardrails.py               the rules G1-G5 and the immediate actions
  whatif.py                   the budget planner
  policies.py                 the usage policy, the roles and the residents' messages
  graph.py                    the knowledge graph and the SPARQL runner
  queries/                    the three SPARQL queries
  ontology/lst.ttl            the lst: vocabulary as an OWL ontology, aligned with Luo et al. (2024)
  ontology/rules/             the reasoning rules (SPARQL CONSTRUCT) run on every published graph
  website.py                  builds the website into build/site/
  web/                        the website: index.html, css/site.css and js/
    js/app.js, js/ui.js       the router, the header and the shared state
    js/map.js                 the MapLibre map
    js/charts.js              the charts on How it works
    js/model.js               the browser's copy of the model, with the model check
    js/pages/                 one file per page
tests/                        test_pipeline.py and test_website.py
docs/                         the knowledge base (an Obsidian vault): plan, data sources, design benchmark, transcripts
scripts/board.py              the ticket board
```

## Tests

`python -m pytest` runs 30 tests.

**`tests/test_pipeline.py`** (25 tests) checks that:

- the example layers load and are marked as example data;
- a calm week has no Act now, a storm raises the levels, and a drought makes it worse;
- the shared inspections change the triage;
- every result has evidence and bounded scores, and an old inventory lowers the confidence;
- each guardrail rule, G1 to G5, works;
- the plan stays within budget and never blasts, more budget never leaves more risk, and an optimiser without rules would blast;
- the evidence comes back through SPARQL, the shared inspections carry their policy, and the open-data graph has no inspections;
- the Act now query matches the triage;
- the Europe grid holds the pilot valley, a calm Europe has no hotspots, the storm puts the pilot among the hotspots, and the hotspot query links the pilot cell to its assets.

**`tests/test_website.py`** (5 tests) checks that:

- the build writes every page and the graphs;
- the page only links files that exist;
- a threshold changed in Python reaches the browser;
- the bundle holds Python's results;
- the browser model gives the same answers as Python. This test needs Node.js and is skipped without it.

## Status and next steps

**Done:**

- ticket 01, the first working version;
- ticket 02, Europe in two levels;
- the website;
- the 3D view from ticket 11.

**Next:**

- pick the real pilot valley;
- replace the example layers with real sources:
  - ticket 03: ELSUS susceptibility;
  - ticket 04: a landslide inventory;
  - ticket 05: the Open-Meteo rain forecast;
  - ticket 06: OpenStreetMap assets;
  - ticket 07: boreholes;
  - ticket 12: GHSL population;
- calibrate the thresholds (ticket 08);
- have a person check the data-space story (ticket 09);
- write the pitch and the demo script (ticket 10).

The plan and the tickets are in [docs/Plan proposal.md](docs/Plan%20proposal.md). The design research is in [docs/Design benchmark.md](docs/Design%20benchmark.md).

To plug in a real layer:

1. In `config/sources.toml`, set the layer's section to `status = "real"`, with the dataset's details.
2. Fill in the loader marked `# TODO real:` in `src/landslide_triage/sources.py`.

Keep the record fields the same, and the rest of the pipeline doesn't change.

## Team workflow

This repository started from the hackathon template, with the [agent-harness](https://github.com/luca-bettermann/agent-harness) skills installed and set up.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/environment-dark.svg">
  <img alt="Instructions sit above Knowledge, Tasks and Code and instruct each of them; retro loops on Instructions. Knowledge and Tasks connect by scope and promote, Tasks and Code by implement and close; verify loops on Code." src=".github/environment-light.svg">
</picture>

Each arrow is a skill you call in your agent:

| Call | What it does |
| --- | --- |
| `/scope` | grills you on an idea, then cuts it into issues with acceptance criteria |
| `/implement` | works one issue on its own branch |
| `/verify` | checks the work against every criterion |
| `/close` | ticks the criteria, writes the outcome, merges |
| `/promote` | moves what lasts into `docs/` |
| `/retro` | proposes changes to `AGENTS.md` and the skills |

`AGENTS.md` says where code, data, knowledge and tasks go. The [agent-harness README](https://github.com/luca-bettermann/agent-harness#readme) explains the concept.

### Start

1. Clone the repository, and run `git config pull.rebase true` in it once.
2. The mission is at the top of `docs/index.md`. The `docs/` folder opens as an [Obsidian](https://obsidian.md) vault.
3. Tasks are local Markdown files in `.scratch/`. For Linear, connect its MCP server (in Claude Code: `claude mcp add --transport http linear-server https://mcp.linear.app/mcp`, then sign in through `/mcp`) and tell your agent: "We use Linear, team ABC."
4. Run `/scope` to turn the plan into tickets.

### See the board

```
python scripts/board.py
```

It fetches, warns if your checkout is behind, then prints every ticket in `.scratch/` with its status, assignee and blockers. It also lists the tickets that are ready to start. Add `--ready` for only those, or `--no-fetch` to stay offline. It needs Python 3.8+ and nothing else.

<details>
<summary><strong>Windows: the skills don't show up, or Git lists them as deleted</strong></summary>

Git on Windows checks out the links in `.claude/skills/` as plain text files unless symbolic links are enabled. Either turn on Developer Mode and clone with `git clone -c core.symlinks=true …`, or replace the folder with a junction from the repository root:

```bat
rmdir /s /q .claude\skills
mklink /J .claude\skills .agents\skills
```

After the junction, `git status` lists `.claude/skills/*` as deleted, because Git tracked them as links. That's harmless, but never commit it: stage files by name (`git add path/to/file`) instead of using `git add -A` or `git commit -a`.

</details>

### Beyond the hackathon

The skills are [agent-harness](https://github.com/luca-bettermann/agent-harness) v1.0.0, built from [Matt Pocock's skills](https://github.com/mattpocock/skills). For your own projects, install them with `npx skills add luca-bettermann/agent-harness -g` and run `/setup-agent-harness` in each project.

## License

MIT, see [LICENSE](LICENSE). The skills carry Matt Pocock's MIT license in each folder they are built from.
