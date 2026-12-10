# Budget Cuts — Before vs. After Pitch Evidence

Open [`before_after_showcase.html`](before_after_showcase.html) in any browser (works 100% offline) to play all **6 videos (3 Before vs. 3 After)** side by side, toggle static screenshots, and view every measured saving.

## Summary of Measured Impact

| Metric | Before | After | Delta |
| --- | ---: | ---: | ---: |
| Operational screening cells | 932 | 195 | **−79.1%** |
| Open-Meteo API batches / sync | 19 | 4 | **−78.9%** |
| 7-day forecast cache (`forecast_daily.json`) | 923.2 KB | 193.7 KB | **−79.0%** |
| Browser payload (`bundle.js`) | 1,492.8 KB | 722.2 KB | **−51.6%** |
| Root RDF graphs (`graph/*.ttl`) | 4,320.1 KB | 3,719.1 KB | **−13.9%** |
| Frontend codebase (HTML/CSS/JS) | 5,733 LOC | 5,333 LOC | **−399 LOC (−7.0%)** |
| Map operating modes | 3 (`Live`, `History`, `What-If`) | 2 (`Live`, `History`) | **−1 mode** |
| External map tile CDNs | 3 hosts | **0 (bundled 1:50m Europe)** | **−100%** |
| Global NASA GLC training catalog (for inference) | 11,033 events | **11,033 events** | **100% preserved** |

## The 3 Cuts & Files

1. **Cut #1 — Global Coverage → Europe-Only Operational Map**
   - **Before**: [`cut1_before_global_globe.webm`](cut1_before_global_globe.webm) ([screenshot](cut1_before_global_globe.png))
   - **After**: [`cut1_after_europe_only.webm`](cut1_after_europe_only.webm) ([online](cut1_after_europe_only.png) · [blackout](cut1_after_europe_blackout.png))
   - **Reason**: Cuts live weather-sync quota and cached forecast storage by **~79%** and drops 3 external map CDNs, while keeping all **11,033 global NASA GLC landslides** on disk for pattern inference and rendering a **100% identical Europe map online and offline**.

2. **Cut #2 — Remove What-If Stress-Test Simulator & Duplicate Method Sandbox**
   - **Before**: [`cut2_before_whatif_storm.webm`](cut2_before_whatif_storm.webm) ([screenshot](cut2_before_whatif_storm.png))
   - **After**: [`cut2_after_live_history_only.webm`](cut2_after_live_history_only.webm) ([screenshot](cut2_after_live_history_only.png))
   - **Reason**: Eliminates UI/QA maintenance of hypothetical storm sliders + duplicate sandbox and prevents operators from confusing synthetic stress-tests with real Open-Meteo alerts. Retains strictly verified `Live` and `History` (`98.6%` Modigliana hit rate) modes plus the fixed 2-panel stacked Hazard/Rain trajectory graph.

3. **Cut #3 — Remove Budget Planner (Knapsack Optimiser UI)**
   - **Before**: [`cut3_before_budget_planner.webm`](cut3_before_budget_planner.webm) ([screenshot](cut3_before_budget_planner.png))
   - **After**: [`cut3_after_triage_only.webm`](cut3_after_triage_only.webm) ([screenshot](cut3_after_triage_only.png))
   - **Reason**: Multi-year €0–€5M capital planning requires maintaining localized construction cost catalogues outside a 72-hour emergency early-warning scope. Retains full ranked asset triage, all **5 safety guardrails (G1–G5)**, OWL/PROV-O RDF provenance, and offline Radio/SMS bulletin export.
