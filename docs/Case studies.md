# Case studies

The pitch runs the triage on two real places:

1. **Brienz/Brinzauls, Switzerland: improve on their case.** A village on a deep-seated landslide, watched by one of the best monitoring systems in the Alps.
2. **Modigliana, Italy: apply on an undeveloped system.** A hill town in the Romagna Apennines, hit by hundreds of shallow landslides in May 2023, with no local warning system.

This page holds what each simulation needs: the facts of the case, what our model makes of the data today, what is missing, and where to get it. Collected on 9 Dec 2026 from the team's downloads (the Modigliana input files, the Geopraevent article, the four data links, 12 papers), OpenStreetMap, Open-Meteo, and published reports.

## What a simulation needs

The model's inputs, and where each case stands. "In hand" means a file in our input format exists or was pulled today.

| Input | Used for | Modigliana | Brienz |
|---|---|---|---|
| Zones: susceptibility 1–5, slope | Static hazard per cell | In hand, but coarse (every zone 3–5) and probably ELSUS v2, which may not be shared | Cantonal hazard-map polygons, WFS tested |
| Scenarios: 72 h rain, dry days | The trigger | In hand, but from reanalysis: 143.1 mm against 254.8 mm at the gauge; the first storm is missing | MeteoSwiss gauges; rain is not what drives Brienz |
| Assets: type, criticality, people | Exposure and risk | 3 in the file; about 30 in OpenStreetMap | Pulled from OpenStreetMap, not yet in our format |
| Boreholes: soil class, depth to bedrock | Soil factor within 2 km | No bulk download; lithology from the 1:10,000 geology instead | Not public |
| Past landslides | +0.10 within 1 km | Pre-event inventory (regional WFS, IFFI) | StorMe, 132 events near Brienz |
| Inspections | Cracks, blocked drainage | None exist: that is the point | The monitoring data plays this role |
| Measures and costs | Budget planner | Local repair costs found | Real costs found |
| Back-test | Proves the model | **RER2023, 80,997 mapped landslides** | The phases the municipality declared |
| **Measured movement** | Not in the model yet | Not needed | **The main input** |
| **Earlier rain (antecedent)** | Not in the model yet | **Likely needed: May 2023 was two storms** (a hypothesis to test) | Useful (30-day rain, snowmelt) |

## Brienz/Brinzauls: improve on their case

Starting article: [Geopraevent, Monitoring system in Brienz/Brinzauls](https://www.geopraevent.ch/project/monitoring-system-in-brienz-brinzauls-switzerland/?lang=en).

### The case

- **Where:** municipality of Albula/Alvra, canton of Graubünden. The village is at 46.668 N, 9.595 E, about 1,150 m.
- **Size:** the moving slope runs from about 1,800 m down to the Albula river at about 870 m. It covers about 2.4 km² and holds just under 170 million m³ ([cantonal technical report on the drainage tunnel, Dec 2022](https://www.gr.ch/DE/institutionen/verwaltung/diem/awn/dokumentenliste_afw/pa_20230206_02_230120_K102.201_Brienz_Techn%20Bericht.pdf), p. 2).
- **Two parts:**
  - the lower **village slide** ("Rutschung Dorf"), which carries the village;
  - the upper **mountain slide** ("Rutschung Berg"), split into compartments the bulletins track one by one: Insel, Plateau, Front, West, the Caltgeras ridge, and the debris field.
- **Mechanism:**
  - The village slide is deep-seated and driven by water pressure in and under the slide mass (technical report, p. 2). It reacts to wet autumns, winters and snowmelt, and slows in dry spells.
  - The Insel compartment (about 2 million m³) did not react to rain ([Loew et al. 2023](https://blogs.agu.org/landslideblog/wp-json/wp/v2/posts/44011)).

### Timeline

| Date | Event |
|---|---|
| 2009, 2011 | Instruments from 2009; early-warning system built up from 2011 |
| 2017 | Village placed in the red hazard zone |
| 2019 | Ground-based interferometric radar installed on the opposite slope ([Geopraevent](https://www.geopraevent.ch/project/monitoring-system-in-brienz-brinzauls-switzerland/?lang=en)) |
| 2021–22 | Exploration tunnel (635 m, CHF 10.6 M). Velocities fall by up to 50 % in its reach |
| 9–12 May 2023 | Phase orange; first evacuation, about 85 residents ([SRF](https://www.srf.ch/news/schweiz/von-felssturz-bedroht-buendner-bergdorf-brienz-muss-evakuiert-werden)) |
| 15 June 2023 | The Insel collapses, about 1.2 million m³. The debris stops just before the school |
| 3 July 2023 | Residents return after 52 days |
| June 2024 | Drainage tunnel works begin (CHF 39.8 M). The village moves at a record 2 m/yr |
| 12–17 Nov 2024 | Second evacuation ([canton](https://www.gr.ch/DE/Medien/Mitteilungen/MMStaka/2024/Seiten/2024111203.aspx)) |
| July 2025 | Automatic traffic lights on the cantonal road and the railway, switched by the rockfall radar |
| Nov 2025 | Plateau Ost accelerates to 17 m/day and breaks up; the debris stops about 400 m from the village |
| 9 Dec 2025 | Cantonal parliament approves CHF 50 M for a preventive resettlement |
| 26 Jan 2026 | Phase green: the evacuation ends after 62 weeks |
| 13 Nov 2026 | Village under 5 cm/yr; the red zone stays for 10+ years ([bulletin 139](https://www.albula-alvra.ch/_doc/7348000)) |

### Movement

Village slide:

| When | Velocity |
|---|---|
| 1930s | about 10 cm/yr |
| April 2021 | about 1.3 m/yr |
| Autumn 2024 | just under 250 cm/yr ([canton](https://www.gr.ch/DE/Medien/Mitteilungen/MMStaka/2025/Seiten/2025091601.aspx)) |
| August 2025, after the first drainage boreholes | well under 100 cm/yr (same source) |
| December 2025 | 10–25 cm/yr |
| November 2026 | under 5 cm/yr (bulletin 139) |

The Insel before its collapse, from ground radar and satellite radar ([Manconi et al. 2024](https://nhess.copernicus.org/articles/24/3833/2024/)):

| Date (2023) | Velocity |
|---|---|
| 28 May | 0.25 m/day |
| 3 June | 0.5 m/day |
| 11 June | about 1 m/day |
| 15 June | 4 m/day |

Geopraevent reports over 40 m/day locally just before the failure. Time-to-failure forecasts with the inverse-velocity method had to be revised again and again for the Insel (Loew et al. 2023).

### Monitoring, phases and decisions

- **Sensors (June 2023):** a ground-based interferometric radar scanning every few minutes, a Doppler rockfall radar (over 10,000 rockfall events recorded), a robotic total station, time-lapse and deformation cameras, 14 permanent GNSS stations, two seismic stations, climate stations, and drone and lidar campaigns.
- **Where the data goes:** Geopraevent's GRAVX portal, for emergency services and decision-makers. The drainage tunnel adds piezometers, borehole manometers and a discharge gauge.
- **Phases:** tied to the expected time until an event ([SRF, 9 May 2023](https://www.srf.ch/news/schweiz/von-felssturz-bedroht-buendner-bergdorf-brienz-muss-evakuiert-werden)):

  | Phase | Expected event | Consequence |
  |---|---|---|
  | Green | none imminent | normal life |
  | Yellow | in 2–6 weeks | residents ready to leave |
  | Orange | in 1–3 weeks | evacuation ordered; homes empty within 3 days |
  | Red | imminent | no entry, even by day |
  | Blue | may be imminent | houses in Surava evacuated; Rhaetian Railway Albula line, Landwasserstrasse and part of the Tiefencastel–Lenzerheide road closed |

- **Who decides:**
  - The municipal command staff declares the phase, on the analysis of the municipal early-warning service and a geology expert group.
  - The municipal council orders an evacuation.
  - A cantonal commission sets the hazard zones.
- **Thresholds:** a formal alarm protocol has existed since March 2023. **The numeric thresholds are not published.**
- **Informing residents:** a monthly PDF bulletin (139 so far), SMS, a hotline, sirens, and information evenings.

### At risk, and what it cost

- **People:**
  - just under 100 residents, plus up to 200 guests in season;
  - 42 resettlement applications covering about 95 homes in 45 buildings.
- **Infrastructure:**
  - the cantonal road through the village, the Landwasserstrasse and the Tiefencastel–Lenzerheide road;
  - the **Rhaetian Railway Albula line**, part of a UNESCO World Heritage site;
  - power, water and sewer lines, which are already damaged.
- **Damage potential of the village:** CHF 177 M in a 2022 risk analysis: buildings 76.8 M, roads 22.2 M, land 19.0 M, water and sewer 8.7 M ([SRF, 16 Jan 2023](https://www.srf.ch/wissen/mensch/buendner-bergdorf-rutscht-wie-teuer-darf-die-rettung-von-brienz-werden)).

| Measure or cost | CHF |
|---|---|
| Exploration tunnel (2021–22) | 10.6 M |
| Spent on exploration, monitoring and geology by Jan 2023 | about 28 M |
| Drainage tunnel and boreholes, with monitoring | 39.83 M (the Confederation and canton pay 90 %) |
| Highest drainage spend the economics justified (benefit/cost = 1) | about 80 M |
| Evacuation, emergency aid (canton, Nov 2024) | 0.5 M |
| Evacuation cost to the municipality, Nov 2024 – Nov 2025 | 0.6 M |
| Resettlement, cantonal credit | 50 M |
| Resettlement, municipal gross credit (mostly refunded) | 82.5 M |
| Monitoring system on its own | not published |

The drainage worked: the village went from about 250 cm/yr to under 5 cm/yr.

### Where we improve on their case

The system measures very well. What the sources show it lacks is the layer our tool adds on top of the measurements:

1. **One shared data layer.** The data sits with separate owners:
   - sensors in the vendor's portal, for responders only;
   - drainage data with the canton and the geologists;
   - seismics with the Swiss Seismological Service;
   - damage evidence with the regional court;
   - the railway's own radar link.

   Residents get PDFs. The public inventory (StorMe) still lacks the 2023 and 2025 collapses. → Our data space: each owner's data linked, with usage policies on the sensitive parts.
2. **Decisions people can follow.** The thresholds are private, and failure-time forecasts failed for the Insel. The second evacuation lasted 62 weeks, and residents said they did not know what they were waiting for ([Blick, 26 Jan 2026](https://www.blick.ch/schweiz/graubuenden/nach-rueckkehr-brienzerinnen-und-brienzer-voller-freude-aber-auch-mit-kritik-ich-kann-den-behoerden-noch-nicht-verzeihen-id21635214.html)). → Every level shows which zone, which velocity and which rule set it, and what would lift it.
3. **Village, road and railway in one view.** The phase model is built around the village. The road and railway are closed only in phase blue or by the automatic lights. → A level per asset, with criticality, for the railway line, the roads, power and water.
4. **A budget across measures.** The drainage tunnel could not be put through the federal cost-benefit tool, the municipality carries costs it cannot pass on, and redrilling sheared drainage boreholes is not priced. → The planner with Brienz's real costs: drainage, monitoring, traffic lights, resettlement.
5. **The long tail.** The red zone stays for 10+ years, and the upper slope needs decades of monitoring. The job shifts from crisis to cheap, explainable, continuous triage.

**Caution:** our drought amplifier points the wrong way here (dry spells slow Brienz), and the 72 h rain trigger fits only the upper slope and the debris field.

### What our model makes of Brienz today

Rain does not explain Brienz. Open-Meteo reanalysis at the nearest grid point (46.714 N, 9.581 E, 1,152 m):

| Moment | Rain in the 72 h before | Rain in the 30 days before |
|---|---|---|
| Evacuation, 12 May 2023 | 43 mm | 168 mm |
| Rock avalanche, 15 June 2023 | 3 mm | 98 mm |
| Evacuation, 17 Nov 2024 | 1 mm | 27 mm |

The wettest 72 h of 2022–2025 was 115 mm (28 Aug 2023), below our 150 mm full trigger. A rain-only hazard would have flagged none of the three moments. Brienz needs **measured movement** as an input, so the simulation adds a level our model does not have yet: see [Model changes](#model-changes-the-cases-call-for).

### Exposed assets (OpenStreetMap)

Around the village (bbox 46.645–46.69 N, 9.56–9.63 E):

- **The village:** node at 46.6688 N, 9.5957 E, 1,144 m. The rock compartment "Insel" is mapped at 46.6755 N, 9.5944 E, above it.
- **Roads:** main road 3 (Julierstrasse, through Tiefencastel and Lantsch/Lenz), road 417 (Albulastrasse, Landwasserstrasse), and the village access road Voia da Brinzauls (2 bridges).
- **Railway:** the Rhaetian Railway (metre gauge) between Tiefencastel and Surava stations: 30 track sections with 6 bridges and 2 tunnels.
- **Neighbouring villages:** Tiefencastel, Surava, Lantsch/Lenz and Mon; 1,530 buildings in the box; schools in Tiefencastel, Lantsch and Mon; fire station in Surava.

### Data we can load for Brienz

| Layer | Source | Access | Licence |
|---|---|---|---|
| Landslide and rockfall hazard areas, with levels | [geodienste.ch hazard maps](https://geodienste.ch/db/gefahrenkarten_v1_3_0/deu?SERVICE=WFS&REQUEST=GetCapabilities), layers `ms:gefahrengebiet_ruschtung` (sic), `ms:gefahrengebiet_sturz` | WFS 2.0 (GeoJSON tested), WMS, download | Graubünden "freely available", [cantonal terms](https://geo.gr.ch/geodaten/nutzungsbedingungen) |
| Red zone (land-use plan) | [geodienste.ch Nutzungsplanung](https://www.geodienste.ch/services/npl_nutzungsplanung) | WMS, WFS | same |
| Past events (StorMe): 132 near Brienz, 1603 – Aug 2026 | [geodienste.ch event cadastre](https://geodienste.ch/db/naturereigniskataster_v1_0/deu?SERVICE=WFS&REQUEST=GetCapabilities) | WFS 2.0 (GeoJSON tested) | same |
| Elevation, 0.5 m and 2 m, epochs 2019 and 2023 | [swisstopo swissALTI3D](https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissalti3d) | STAC → GeoTIFF tiles | swisstopo free geodata, attribution |
| Daily rain, Tiefencastel (1.7 km, since 1961) | [MeteoSwiss open data](https://data.geo.admin.ch/ch.meteoschweiz.ogd-nime/tic/ogd-nime_tic_d_historical.csv) | CSV | CC BY |
| 10-minute rain, Savognin (8.2 km) | [MeteoSwiss open data](https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn-precip/svg/ogd-smn-precip_svg_t_recent.csv) | CSV | CC BY |
| Zone velocities, monthly since 2018 | [Albula/Alvra bulletins](https://www.albula-alvra.ch/infobrienzerrutsch) | PDF text, extracted by hand | no open licence |
| Insel velocities before the collapse | [Manconi et al. 2024](https://nhess.copernicus.org/articles/24/3833/2024/) | values in the article | CC BY 4.0 |
| Roads, railway, buildings | OpenStreetMap (pulled); swissTLM3D; federal building register `ch.bfs.gebaeude_wohnungs_register` | Overpass; geo.admin.ch | ODbL; swisstopo free geodata |
| Geology, loose-deposit thickness | swisstopo GeoCover, `ch.swisstopo.geologie-lockergestein_maechtigkeitsmodell` | WMS, download | swisstopo free geodata |

**Not available:**
- the live sensor data (GRAVX, responders only);
- the 12–15 deep boreholes (held by the cantonal natural-hazards office);
- the numeric alarm thresholds;
- a machine-readable velocity series.

Two of the team's four links don't help for Brienz:
- **EGMS** most likely does not cover Switzerland. This is not confirmed: the EU servers were down on 9 Dec.
- **The NASA Landslide Viewer** has one record nearby, the 2014 debris flow that derailed a train near Tiefencastel, and nothing on Brienz.

BAFU's page points back to the cantonal maps for landslides.

### The Brienz simulation

1. **Replay the Insel, May–June 2023:** feed the published velocities into the movement level (see [Model changes](#model-changes-the-cases-call-for)), and set the levels it gives beside the phases the municipality declared (orange on 9 May, the collapse on 15 June).
2. **One view of every asset:** the village, the cantonal roads, the Rhaetian Railway line, power and water, each with its own level and reasons.
3. **The budget:** the planner with Brienz's real measures and costs (drainage CHF 39.8 M, exploration tunnel CHF 10.6 M, monitoring, traffic lights, resettlement CHF 50 M) against the CHF 177 M damage potential.
4. **The data space:** sensor data from the operator, damage evidence and inspections shared under policies; residents see their own view.

## Modigliana: apply on an undeveloped system

### The case

- **Where:** province of Forlì-Cesena, in the upper Marzeno/Lamone valley of the Romagna Apennines.
  - 4,301 inhabitants (ISTAT estimate, 1 Jan 2026) on 101 km²; the town centre is at about 44.162 N, 11.795 E ([tuttitalia](https://www.tuttitalia.it/emilia-romagna/77-modigliana/)).
- **Ground:** the Marnoso-arenacea formation, Miocene turbidites in which sandstone alternates with marl and clay.
  - Most of the May 2023 landslides were shallow slides in silty-sandy soil, a few centimetres to a few metres thick, that turned into flows ([Pizziolo et al., Ecoscienza 5/2023](https://www.arpae.it/it/ecoscienza/numeri-ecoscienza/anno-2023/numero-5-anno-2023/alluvione-emilia-romagna/pizziolo_et_al_es2023_5.pdf)).
- **The region in May 2023:**
  - 80,997 landslides mapped ([RER2023](https://zenodo.org/records/13742643));
  - 17 deaths, 15 in floods and 2 in landslides;
  - about €8.86 bn of damage, with 1,890 buildings hit by landslides.
  - Only about 25 % of the landslides fell inside the existing hazard plans; about 75 % were new ([Po District Authority plan](https://www.adbpo.it/download/PSP/PSP_Relazione_v2.pdf)).
- **Modigliana in May 2023** (press reports):
  - the town was cut off for 9 days, mostly without power, water or phone;
  - about 20 roads were cut, including every link to the plain;
  - over 200 landslides were counted by late May;
  - about 50 families were evacuated on 5 May ([Il Resto del Carlino](https://www.ilrestodelcarlino.it/forli/cronaca/ambra-angiolini-modigliana-5acd8292), [MeteoWeb](https://www.meteoweb.eu/2023/05/emilia-romagna-allarme-frane-modigliana/1001238599/)).
  - Across the 2023 and 2024 events the town counts 6,973 landslides and over €180 M of damage ([Il Resto del Carlino, Mar 2026](https://www.ilrestodelcarlino.it/forli/cronaca/avanti-con-la-ricostruzione-modigliana-c3f46707)).

| Date | Event |
|---|---|
| 1–3 May 2023 | First storm: 254.4 mm in 72 h at the Trebbio gauge in Modigliana. It fell on ground dry after a long drought |
| 5 May | About 50 families evacuated; 8 workers rescued by helicopter; road SP21 at Trebbio closed |
| 6–7 May | Alert zone A2 green: the dry gap the "calm 6–8 May" scenario replays |
| 9–10, 12–14 May | Smaller storms |
| 15 May, 12:52 | [Bulletin 061/2023](https://allertameteo.regione.emilia-romagna.it/documents/20181/2236021/allerta061_2023.pdf) puts zone A2 on red, hydraulic and hydrogeological, for 16 May |
| 16–17 May | Second storm, on saturated soil: Trebbio 205.6 mm on 16 May, 254.8 mm in 48 h, 609.8 mm since 1 May, the most of any gauge in the region ([ARPAE event report](https://www.arpae.it/it/temi-ambientali/meteo/report-meteo/rapporti-post-evento/rapporto_idro_meteo_20230516-18.pdf)) |
| 17–19 Sep 2024 | 334.8 mm in 72 h at a gauge named "Modigliana"; the river floods the town, but the preliminary report lists only "tens" of landslides ([ARPAE quick report](https://aggiornati.arpae.it/it/notizie/report-speditivo-evento-17-19-sett-2024.pdf)) |

### What "undeveloped" means here

There is a regional warning: Modigliana is in alert zone A2 ("Alta collina romagnola"). On 15 May it gave red for the next day. The gap is below that scale:

- An alert zone covers about 2,000–4,000 km². The warning names a day, not a slope, a road or a building.
- The regional procedures say short-term, instrument-based landslide forecasting during an event is not possible.
- The cell-broadcast alert (IT-Alert) was not active for landslide risk.
- About 75 % of the landslides fell outside the hazard plans, so a map of past landslides alone misses most new ones.
- Nothing local: no slope monitoring, no ranking of which road or farmstead to check first, no budget comparison.

For the pitch, "no local system" is more accurate than "undeveloped system".

### What our model makes of the teammate's files

The files load into the pipeline unchanged: 380 zones (a 19 × 20 grid of about 200 × 200 m), 3 assets, three scenarios, empty boreholes, landslides and inspections.

| Scenario | Rain | Zone hazard | Zones at red hazard (≥ 0.65) | Assets |
|---|---|---|---|---|
| Calm, 6–8 May 2023 | 0.3 mm | 0.06–0.10 | 0 | 3 green |
| Storm, 15–17 May 2023 | 143.1 mm, every zone | 0.53–0.96 | **357 of 380** | 2 red, 1 amber |
| Post-drought storm (illustrative) | 110 mm after 49 dry days | 0.55–1.00 | 357 of 380 | 2 red, 1 amber |

Two things make the storm map uniformly red:

- **Susceptibility:** every zone is class 3 (23 zones), 4 (230) or 5 (127). Slope takes only 7 values (0, 2, 5, 9, 13, 18, 26°), so the source is coarse. The map cannot tell one slope from another.
- **Rain:** one value for all 380 zones.

Confidence stays at 0.60 for every asset: no boreholes, past landslides or inspections move it.

### Rain in May 2023 (reanalysis)

Open-Meteo reanalysis (ERA5 / ERA5-Land) at the nearest grid point (44.183 N, 11.799 E, 171 m):

| | Value |
|---|---|
| Wettest 72 h, 14–17 May | **169.8 mm** (the file has 143.1: ERA5 alone, at 0.25°, gives exactly that for 15–17 May) |
| Wettest 24 h, 16–17 May | 129.1 mm |
| First storm, 1–3 May | **136.6 mm** |
| Rain on 1–20 May | 415 mm |
| Dry days before 16 May | 0 |
| Longest dry spell, Jun 2022 – May 2023 | 16 days (the post-drought scenario assumes 49) |

The "calm 6–8 May" scenario sits between the two storms.

Reanalysis smooths peaks over a 10–25 km cell, so the rain gauges are the better source. Gauges around Modigliana on 16–17 May 2023, in mm ([ARPAE event report](https://www.arpae.it/it/temi-ambientali/meteo/report-meteo/rapporti-post-evento/rapporto_idro_meteo_20230516-18.pdf), Marzeno basin table):

| Gauge (elevation) | 24 h | 48 h | 1–17 May |
|---|---|---|---|
| **Trebbio, Modigliana (570 m)** | 222.4 | 254.8 | 609.8 |
| Tredozio (330 m) | 169.1 | 215.1 | 446.1 |
| Lodolone, Brisighella (250 m) | 197.2 | 219.4 | 447.0 |
| Marzeno basin mean | 196.2 | 239.9 | – |

The file's 143.1 mm is 56 % of Trebbio's 48 h total. On the gauges, both May storms passed our 150 mm trigger by about 1.7 times.

**Drought:**
- The region had been in drought since February 2021, and April 2023 was the third driest since 1961 (−66 %).
- But it rained on several days in April, so there was no dry spell of 30 days or more.
- The first storm fell on dry ground and the second on soaked ground ([World Weather Attribution](https://www.worldweatherattribution.org/limited-net-role-for-climate-change-in-heavy-spring-rainfall-in-emilia-romagna/)).

**Saturation:** our model has a drought amplifier but no term for earlier rain. The September 2024 storm suggests saturation mattered in May 2023: it brought more rain in 72 h but far fewer landslides. Berti et al. 2012, though, found antecedent rain over 14 or 30 days not significant for Emilia-Romagna. So the earlier-rain term is a hypothesis for the back-test to settle, not a fact.

### Exposed assets (OpenStreetMap)

In the teammate's box (44.1433–44.1767 N, 11.77–11.82 E), OpenStreetMap has far more than the 3 assets in the file:

- **Roads:** provincial roads SP19 (Via Marradese, Via A. Spazzoli), SP20 (Via Provinciale Faentina, Via Tredoziese, Via Dante Alighieri, Viale della Repubblica), SP21 (Via Monte Trebbio), SP66 (Via Casale) and SP129 (Via Corbari, Via Ibola), with about 14 bridge sections.
- **Health and emergency:**
  - Casa della Salute Modigliana, with the 118 ambulance post and the out-of-hours doctor. It hosts a 14-bed community hospital (2015 figure); the nearest full hospital is in Forlì, about 40 minutes away ([Quotidiano Sanità](https://www.quotidianosanita.it/?p=101358)).
  - The care home CRA Madonna del Cantone, the volunteer fire station and the Carabinieri.
- **Schools:** OpenStreetMap maps one. The town has four: the infant schools Giacomo Puntaroli and Aldo Moro, the primary school Pietro Alpi, and the lower secondary school S. Lega ([tuttitalia](https://www.tuttitalia.it/emilia-romagna/77-modigliana/64-scuole/)).
- **Other services:** the town hall, two pharmacies, six power substations and the wastewater plant.
- **Farmsteads that can be cut off:** Fagnola, Fusina Vecchia, Maioli di Sopra, Maioli di Sotto and Miano Vecchio.
- **Buildings:** 1,017 in the box.

Roads that slid in 2023, and what fixing them cost:

| Road | Repair |
|---|---|
| SP21 at Trebbio | about €3 M over 9 months: concrete walls on bored piles ([Il Resto del Carlino, Sep 2025](https://www.ilrestodelcarlino.it/forli/cronaca/monte-trebbio-il-ripristino-i-67b9cf31)) |
| SP129, Modigliana to Rocca San Casciano | €5.8 M |
| SP Ibola | €5.8 M |
| SP Modiglianese | €5 M |
| SP Casale | €1.7 M |

### Data we can load for Modigliana

| Layer | Source | Access | Licence |
|---|---|---|---|
| May 2023 landslides, 80,997 polygons | [RER2023 on Zenodo](https://zenodo.org/records/13742643) | shapefile in a 43.6 MB .rar | CC BY 4.0 |
| Pre-event landslides and slope deposits, lithology, geological units | [Regional 1:10,000 geology WFS](https://servizigis.regione.emilia-romagna.it/wfs/geologia10k), layers `Frane_depositi_versante_10k`, `Ambienti_deposiz_litologie_10k`, `Unita_geol_10k` | WFS: GeoJSON, GeoPackage, shapefile | access constraints "none"; formal licence not stated |
| National landslide inventory (IFFI), hazard-plan mosaic | [ISPRA IdroGEO](https://idrogeo.isprambiente.it/app/page/open-data) | shapefile, GeoPackage, WMS | IFFI CC BY-SA 4.0 |
| Hourly rain since 2001 (Trebbio, Tredozio, Lodolone, …) | [ARPAE Dext3r](https://simc.arpae.it/dext3r/) | CSV from a web form | not stated (ARPAE open data is usually CC BY 4.0) |
| Gridded rain, about 5 km, hourly since 1991 | ARPAE ERG5 ([open-data guide](https://aggiornati.arpae.it/it/temi-ambientali/clima/dati-e-indicatori/open-data-meteo-clima/guida-open-data-meteo-climatici)) | grid download | not stated |
| Daily alert levels for zone A2 | [Allerta Meteo bulletins](https://allertameteo.regione.emilia-romagna.it/) | PDF | not stated |
| Damage and landslide mapping, Modigliana as AoI05 | [Copernicus EMS EMSR659](https://mapping.emergency.copernicus.eu/activations/EMSR659), [EMSN156](https://mapping.emergency.copernicus.eu/activations/EMSN156) | geojson, gdb, PDF | Copernicus EMS, free with attribution |
| Ground motion | [EGMS](https://egms.land.copernicus.eu/) | download with EU Login | free with attribution; only about 7.5 % of the region's landslide areas suit radar ([Vecchi et al. 2024](https://www.mdpi.com/2072-4292/16/14/2562)) |
| Roads, buildings, services | OpenStreetMap (pulled) | Overpass | ODbL |

**Not available:**
- a bulk download of boreholes: the ISPRA archive and the regional database are viewers with PDF logs only;
- the regional working inventory, for institutional use only;
- the final report of the regional technical commission (404).

**Don't feed RER2023 into a replay.** It maps the landslides the storm caused, so using it as "past landslides" would leak the answer. It is the back-test. The input is the pre-event inventory.

### The Modigliana simulation

1. **Replay both May storms with gauge rain:** Trebbio hourly from Dext3r, spread over the zones with the 5 km ERG5 grid. 1–3 May and 16–17 May each bring about 254 mm.
2. **Zones that tell slopes apart:** slope from a 10 m DEM, lithology and pre-event landslides from the 1:10,000 WFS.
3. **The assets above:** about 30 from OpenStreetMap, each with criticality and people.
4. **The back-test against RER2023:** the share of mapped landslides that fell in red zones, and the share of red zones with none. Run September 2024 as the false-alarm test: more rain, few landslides.
5. **The budget with local costs:**
   - an emergency intervention, about €60 k;
   - a road landslide repair with piles and walls, €1–3 M;
   - a large stabilisation, about €5.5 M (from the town's 2023–24 averages).

   The Po District Authority is preparing a parametric cost catalogue per m, m² and m³; its final values are not confirmed published.

## Model changes the cases call for

None of these is built yet. Each is what one of the cases needs before its simulation means something.

1. **Measured movement (Brienz).** A new input: displacement over time at monitored points (GNSS, radar, total station, or EGMS satellite measurements). Following Cascini et al. 2022, refit a power law at every reading and read the stage from its exponent x:

   | x | Stage | Level |
   |---|---|---|
   | below 1 | steady or seasonal | Monitor |
   | 1 to 2 | accelerating | Inspect |
   | 2 or more | failure very probable (3 or more: inevitable) | Act now |

   The movement level and the rain level combine by taking the higher. A guardrail then lets "evacuate" pass only on a measured trend, never on rain alone. The operator's sensor data arrives through the data space under a usage policy, the same way inspections do now.
2. **Earlier rain (Modigliana).** A term for rain in the days before the 72 h window, so a storm on wet soil counts for more. At Trebbio, 254.4 mm fell on 1–3 May, two weeks before the 254.8 mm of 16–17 May.
   - For: Kuradusenge et al. 2020 found that adding 5-day antecedent rain improves prediction, and September 2024 brought more rain but far fewer landslides.
   - Against: Berti et al. 2012 found 14- and 30-day antecedent rain not significant in Emilia-Romagna.
   - The back-test decides.
3. **A real rain threshold for Modigliana.** No paper gives a calibrated 72 h threshold for the Romagna hills. What exists:
   - [Brunetti et al. 2010](https://nhess.copernicus.org/articles/10/447/2010/nhess-10-447-2010.pdf), national: the lowest rain known to trigger landslides in Italy is I = 7.74·D^−0.64 (T1) and I = 12.17·D^−0.64 (T5), with I in mm/h and D in hours. T5 means about 57 mm in 72 h.
   - Berti et al. 2012, Emilia-Romagna: 80 mm in 48 h gives about a 15 % chance of a landslide in a gauge's area (about 65 km²). From the research summary; not checked against the paper.
   - The regional operational model (SIGMA) works in standard deviations of cumulative rain and publishes no mm values.

   Proposal, to be labelled as our own calibration: hazard starts rising at about 55 mm in 72 h and reaches full trigger at about 200 mm. Both May 2023 storms brought about 254 mm at Trebbio.
4. **Finer susceptibility (Modigliana).** Zones that tell slopes apart: slope from a 10 m DEM, lithology from the regional geological map, or the regional landslide hazard zones.
5. **A back-test.** Compare the zones the model marks red in the storm replay with the landslides mapped after May 2023: the share of landslides that fell in red zones, and the share of red zones that had none. This is the strongest claim the Modigliana demo can make.
6. **Two regions in one site.** `website.build()` reads one `config/sources.toml`. Showing both cases needs a config per case (`config/modigliana.toml`, `config/brienz.toml`) and a way to choose one, for example `python -m landslide_triage build --config config/modigliana.toml`.

## What the papers support

The team's 12 papers (three of the 15 PDFs are duplicates), and the ones that matter for the cases:

| Paper | What it gives us | Case |
|---|---|---|
| Cascini et al. 2022, "Forecasting the landslide evolution: from theory to practice", *Landslides* 19:2839 | Fit a power law to displacement at each reading. Its exponent x sets the stage: x ≥ 2 failure very probable, x ≥ 3 inevitable. In blind tests it flagged Vajont 46 and 19 days ahead, and La Saxe 10 and 5 days ahead. | Brienz |
| Liu et al. 2020, displacement prediction with LSTM/GRU/random forest (Three Gorges) | Seasonal displacement forecast from rain and reservoir level, error about 8–15 %. Forecasts movement, not failure time. | Brienz |
| Kuradusenge et al. 2020, rainfall-induced landslides in Ngororero, Rwanda | Adding 5-day antecedent rain lifts AUC from 0.973 to 0.995. Most slides came near 100 mm antecedent rain. | Modigliana |
| Yi et al. 2025, runout of shallow rainfall-induced landslides, SE China | 34,376 slides: runout mostly 20–100 m, at most 498 m; cumulative rain above 175 mm lengthens runout. | Modigliana |
| O'Leary et al. 2025, hazard maps for shallow colluvial soils | Infinite-slope safety factor from public soil and moisture data, AUC 0.88. | Modigliana |
| Mrozek et al. 2016, Koronowo, Poland | The top 6 % of the area held 62 % of slides; remediation pays when cost/benefit is below 1. | Both (planner) |

No paper gives a calibrated 72 h threshold for the Apennines or supports our soil factors and bonuses: those stay expert-set parameters. The PDFs are in the team's shared "Papers" folder.

## Open questions

- **Pitch storyline:** [[Plan proposal]] §7 opens with "a storm after a drought". That holds for Modigliana only loosely:
  - the region had a two-year drought before May 2023, and the first storm fell on dry ground, but most of the landslides came with the second storm, on soaked ground;
  - at Brienz, dry spells slow the slide down.

  The hazard line needs rewording for each case.
- **Where the teammate's zones come from, and whether we may publish them:**
  - The evidence points to ELSUS v2:
    - classes 3–5 in 200 m-sized cells;
    - about 377 such cells fit the box (the file has 380);
    - the slope values 2, 5, 9, 13, 18, 26° are the midpoints of slope classes.
  - The [ELSUS v2 terms](https://esdac.jrc.ec.europa.eu/content/european-landslide-susceptibility-map-elsus-v2) say "under NO CIRCUMSTANCES are these data passed to third parties", and the map "should not be used to deduce local information".
  - The repository is public, so these zones should not be committed until the teammate names the source. The same applies to the plan to use ELSUS v2 for the Europe screening (`config/sources.toml`).
- **"Undeveloped":** Modigliana has a regional alert that worked at zone scale, so "no local system" is the defensible wording.

## Sources

### Pulled on 9 Dec, and how to pull them again

- **Rain, Modigliana:** Open-Meteo archive (ERA5 / ERA5-Land), CC BY 4.0. `https://archive-api.open-meteo.com/v1/archive?latitude=44.16&longitude=11.795&start_date=2022-06-01&end_date=2023-05-31&daily=precipitation_sum&timezone=Europe%2FRome`; the same with `hourly=precipitation` for 25 Apr – 25 May 2023 gives the 24, 48 and 72 h maxima.
- **Rain, Brienz:** the same API at `latitude=46.6688&longitude=9.5957`, 2022–2025, `daily=precipitation_sum,snowfall_sum,temperature_2m_mean&timezone=Europe%2FZurich`.
- **Assets:** OpenStreetMap through the Overpass API (ODbL). Modigliana box `(44.1433,11.77,44.1767,11.82)`: ways with `highway` primary to track, nodes and ways with `amenity` hospital, clinic, doctors, school, kindergarten, fire_station, police, townhall, pharmacy, social_facility; `place` nodes; `power=substation`; water and wastewater works; `building` counted. Brienz box `(46.645,9.56,46.69,9.63)`: the same, plus `railway=narrow_gauge` for the Rhaetian Railway. The main Overpass server often answers 502; `https://overpass.kumi.systems/api/interpreter` is a mirror.
- **Model run on the Modigliana files:** `config/sources.toml` with the six Level 2 paths pointed at the teammate's files and `[pilot] bbox = [44.1433, 11.77, 44.1767, 11.82]`, then `load_all(ROOT, config)` and `triage(data, scenario)`.

### Checked against the source on 9 Dec

These figures were read in the primary document, not only in a summary:

- Geopraevent's page: the 2019 radar, 40 m/day before the failure, over 10,000 rockfall events.
- The canton's 16 Sep 2025 release: 250 cm/yr, under 100 cm/yr, CHF 50 M.
- Bulletin 139: the village under five centimetres a year.
- The ARPAE event report: the Trebbio values.
- Bulletin 061/2023: A2 red.
- The RER2023 Zenodo record.
- The Po District Authority plan: 25 % / 75 %, over 80,000 landslides.
- Brunetti et al. 2010: the threshold equations.
- Cascini et al. 2022: the Vajont and La Saxe lead times.
- The ELSUS v2 terms.

Everything else comes from the research summaries, with its link given where it is used.
