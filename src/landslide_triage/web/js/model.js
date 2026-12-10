/* The triage & predictive-pattern model, in the browser.
 *
 * Line-by-line port of pattern.py, triage.py, screening.py, guardrails.py and
 * whatif.py. Also provides live Open-Meteo Forecast API point queries so users
 * can inspect any coordinate on Earth in real time.
 *
 * No DOM here, so the same file runs in Node for tests/test_website.py.
 */
(function () {
  'use strict';
  const D = window.LST_DATA;
  const K = D.constants;
  const PAT = D.pattern || null;
  const CLASSES = ['RED', 'AMBER', 'GREEN'];
  const CODE = { GREEN: 0, AMBER: 1, RED: 2 };
  const STEP = D.region.grid_step_deg;
  const CASE = D.case || {};
  const BASE = CASE.base_scenario || D.scenarios[0].id;
  const TRACKED_CATEGORIES = ['landslide', 'mudslide', 'rock_fall', 'debris_flow', 'complex', 'riverbank_collapse'];
  const TRACKED_SIZES = ['small', 'medium', 'large', 'extra_large'];  // Luo et al. (2024) size classes
  const largeShare = p => p.large + p.extra_large;

  // ---- Python-compatible arithmetic ---------------------------------------

  function pyRound(x, n) {
    const m = n === 3 ? 1000 : n === 2 ? 100 : Math.pow(10, n);
    const y = x * m, fl = Math.floor(y), fr = y - fl;
    if (Math.abs(fr - 0.5) > 1e-7) return (fr < 0.5 ? fl : fl + 1) / m;
    return exactRound(x, n);
  }
  function exactRound(x, n) {
    const neg = x < 0, s = Math.abs(x).toFixed(n + 25);
    const dot = s.indexOf('.');
    const frac = s.slice(dot + 1);
    let digits = s.slice(0, dot) + frac.slice(0, n);
    const d = +frac[n], rest = frac.slice(n + 1), tail = /[1-9]/.test(rest);
    const up = d > 5 || (d === 5 && (tail || (+digits[digits.length - 1]) % 2 === 1));
    if (up) {
      const a = digits.split('');
      let i = a.length - 1;
      while (i >= 0 && a[i] === '9') { a[i] = '0'; i--; }
      if (i < 0) a.unshift('1'); else a[i] = String(+a[i] + 1);
      digits = a.join('');
    }
    const v = parseFloat(n ? digits.slice(0, digits.length - n) + '.' + digits.slice(digits.length - n) : digits);
    return neg ? -v : v;
  }
  const pyRoundInt = x => exactRound(x, 0);

  function pySum(xs) {
    let s = 0, c = 0;
    for (const x of xs) {
      const t = s + x;
      if (Math.abs(s) >= Math.abs(x)) c += (s - t) + x; else c += (x - t) + s;
      s = t;
    }
    return c ? s + c : s;
  }

  function km(lat1, lon1, lat2, lon2) {
    const p1 = lat1 * Math.PI / 180, p2 = lat2 * Math.PI / 180;
    const dphi = p2 - p1, dlmb = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dphi / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dlmb / 2) ** 2;
    return 6371.0 * 2 * Math.asin(Math.sqrt(a));
  }

  const daysBetween = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

  // ---- parameters ---------------------------------------------------------

  function defaults() {
    const defScen = CASE.default_scenario || D.scenarios[0].id;
    const scObj = D.scenarios.find(s => s.id === defScen) || D.scenarios[0];
    const defKind = (scObj && scObj.kind) || (defScen === 'live_forecast' || defScen === 'peak_7d' ? 'forecast' : 'history');
    return {
      mode: defKind,          // 'forecast' | 'history' | 'whatif'
      scenario: defScen,
      forecastDay: null,      // null (scenario default) | 0..6 (day index in D.forecastDaily)
      rainScale: 1,
      climate: 0,
      dryDays: null,
      ant14: null,
      gaugeRain: null,        // Blackout local rain gauge / VHF override (scoped to active corridor!)
      gaugeSource: '',
      extraCauses: [],
      terrainOverride: '',
      storm: Object.assign({ lat: 45.5, lon: -123.0, peak: 160, radius: 260 }, CASE.storm || {}),
      rainThreshold: K.RAIN_THRESHOLD_MM,
      droughtDays: K.DROUGHT_DAYS,
      droughtAmp: K.DROUGHT_AMPLIFIER,
      redHazard: K.RED_HAZARD, redRisk: K.RED_RISK,
      amberHazard: K.AMBER_HAZARD, amberRisk: K.AMBER_RISK,
      shared: true,
    };
  }
  const CLIMATE_PER_DEGREE = 0.07;
  function isWhatIf(P) { return P && P.mode === 'whatif'; }
  function effScale(P) { return isWhatIf(P) ? P.rainScale * (1 + CLIMATE_PER_DEGREE * P.climate) : 1; }
  function effExtras(P) { return isWhatIf(P) ? (P.extraCauses || []) : []; }
  function effTerrainOverride(P) { return isWhatIf(P) ? (P.terrainOverride || '') : ''; }
  function effAnt14(P) { return isWhatIf(P) ? P.ant14 : null; }
  function effDryDays(P) { return isWhatIf(P) ? P.dryDays : null; }
  function hasCorridorGauge(P) { return P && P.mode !== 'history' && P.gaugeRain !== null && P.gaugeRain !== undefined; }
  function rainFactor(P) { return effScale(P); }
  function isDefault(P) {
    const d = defaults();
    return ['rainScale', 'climate', 'dryDays', 'ant14', 'gaugeRain', 'forecastDay', 'terrainOverride', 'rainThreshold', 'droughtDays', 'droughtAmp',
      'redHazard', 'redRisk', 'amberHazard', 'amberRisk'].every(k => P[k] === d[k])
      && !(P.extraCauses && P.extraCauses.length) && P.scenario !== 'custom';
  }

  // ---- inferred predictive pattern (pattern.py) ---------------------------

  function combineProbs(pT, pC, prior, keys) {
    const raw = {};
    let s = 0;
    for (const k of keys) {
      const pt = Math.max(1e-4, Number(pT[k] || 1e-4));
      const pc = Math.max(1e-4, Number(pC[k] || 1e-4));
      const pr = Math.max(1e-4, Number(prior[k] || 1e-4));
      raw[k] = (pt * pc) / Math.pow(pr, 0.7);
      s += raw[k];
    }
    if (!s) s = 1.0;
    const out = {};
    for (const k of keys) out[k] = pyRound(raw[k] / s, 3);
    return out;
  }

  function lookupRainRR(rain72) {
    if (!PAT) return 1.0;
    for (const row of PAT.weather_response.rain72_curve) {
      if ((row.lo <= rain72 && rain72 < row.hi) || row.bin.endsWith('+')) {
        return Number(row.relative_risk || 1.0);
      }
    }
    return 1.0;
  }

  function lookupAnt14RR(ant14) {
    if (!PAT) return 1.0;
    for (const row of PAT.weather_response.ant14_curve) {
      if ((row.lo <= ant14 && ant14 < row.hi) || row.bin.endsWith('+')) {
        return Number(row.relative_risk || 1.0);
      }
    }
    return 1.0;
  }

  function detectActiveCause(rain72, ant14, ft, melt, extraCauses, lat) {
    const extras = new Set(extraCauses || []);
    const absLat = Math.abs(lat === undefined || lat === null ? 45.0 : lat);
    if (extras.has('earthquake') && rain72 < 120.0) return 'earthquake';
    if (extras.has('mining') && rain72 < 70.0) return 'mining';
    if (extras.has('construction') && rain72 < 60.0) return 'construction';
    if (extras.has('leaking_pipe') && rain72 < 40.0) return 'leaking_pipe';
    if (rain72 >= 180.0 && absLat <= 32.0) return 'tropical_cyclone';
    if (rain72 >= 55.0) return 'downpour';
    if (ant14 >= 110.0 && rain72 >= 20.0) return 'continuous_rain';
    if (melt >= 1 && rain72 >= 8.0) return 'snowfall_snowmelt';
    if (rain72 >= 15.0) return 'rain';
    if (ft >= 1) return 'freeze_thaw';
    if (melt >= 1) return 'snowfall_snowmelt';
    return 'no_apparent_trigger';
  }

  function predictOutcome(terrain, rain72, ant14, dry, ft, melt, extraCauses, P, lat) {
    if (!PAT || !PAT.calibration) return null;
    const cal = PAT.calibration;
    const extras = extraCauses || [];
    const baseTerrain = (P && effTerrainOverride(P)) ? effTerrainOverride(P) : terrain;
    const effTerrain = extras.indexOf('wildfire_burn') >= 0
      ? 'burned_area'
      : (baseTerrain && PAT.terrains[baseTerrain] ? baseTerrain : 'default');
    const tp = PAT.terrains[effTerrain] || PAT.terrains.default;
    const activeCause = detectActiveCause(rain72, ant14, ft, melt, extras, lat);
    const cp = PAT.causes[activeCause] || PAT.causes.rain;

    const thr = P ? Number(P.rainThreshold) : Number(cal.rain_full_mm);
    const ddThr = P ? Number(P.droughtDays) : Number(cal.drought_days);
    const dAmp = P ? Number(P.droughtAmp) : Number(cal.drought_amp);

    const wetThr = Number(cal.ant14_wet_mm);
    const wetFrac = Math.max(0.0, Math.min(1.0, (ant14 - wetThr * 0.4) / Math.max(1.0, wetThr * 0.9)));
    const satAmp = 1.0 + (Number(cal.ant14_max_amp) - 1.0) * wetFrac;

    const droughtActive = dry >= ddThr && rain72 >= Number(cal.drought_min_rain_mm);
    const effRain = rain72 * tp.sensitivity * satAmp * (droughtActive ? dAmp : 1.0);
    const rainRatio = effRain / Math.max(1.0, thr);
    const trigger = 0.1 + 0.9 * Math.min(1.0, rainRatio);

    let extraBoost = 0.0;
    if (ft >= 1) {
      const ftScale = (effTerrain === 'bluff' || effTerrain === 'above_coast' || effTerrain === 'above_road') ? 1.35 : 1.0;
      extraBoost += Number(cal.freeze_thaw_bonus) * ftScale;
    }
    if (melt >= 1) extraBoost += Number(cal.snowmelt_bonus);
    for (const key of extras) {
      const spec = PAT.extra_causes[key];
      if (spec) {
        const aff = Number((spec.affinities && spec.affinities[effTerrain]) || 1.0);
        extraBoost += Number(spec.hazard_boost) * aff;
      }
    }

    const rrRain = lookupRainRR(rain72);
    const rrAnt = lookupAnt14RR(ant14);
    const rrTotal = pyRound(Math.max(0.2, rrRain * Math.pow(rrAnt, 0.4) * (1.0 + extraBoost * 4.0)), 1);

    const catProbs = combineProbs(tp.category_probs, cp.category_probs, PAT.priors.category, TRACKED_CATEGORIES);
    let sizeProbs = combineProbs(tp.size_probs, cp.size_probs, PAT.priors.size, TRACKED_SIZES);

    if (rain72 >= tp.rain72_p75 * 1.4 || extras.indexOf('earthquake') >= 0) {
      const bump = Math.min(0.18, 0.08 + 0.08 * Math.min(1.0, rain72 / Math.max(1.0, thr)));
      const big = largeShare(sizeProbs);
      const lp = Math.min(0.65, big + bump);
      const rem = Math.max(1e-4, 1.0 - lp);
      const smTot = Math.max(1e-4, sizeProbs.small + sizeProbs.medium);
      const part = big > 0 ? sizeProbs.large / big : 1.0;
      sizeProbs = {
        small: pyRound(sizeProbs.small / smTot * rem, 3),
        medium: pyRound(sizeProbs.medium / smTot * rem, 3),
        large: pyRound(lp * part, 3),
        extra_large: pyRound(lp - lp * part, 3),
      };
    }

    const sortedCats = TRACKED_CATEGORIES.slice().sort((a, b) => catProbs[b] - catProbs[a]);
    const topCat = sortedCats[0], secCat = sortedCats[1];
    const topCatP = catProbs[topCat], secCatP = catProbs[secCat];
    const topSize = TRACKED_SIZES.slice().sort((a, b) => sizeProbs[b] - sizeProbs[a])[0];
    const fatalP = pyRound(Math.min(0.85, 0.55 * tp.fatal_rate + 0.45 * cp.fatal_rate + 0.15 * largeShare(sizeProbs)), 3);

    const tLbl = tp.label, cLbl = cp.label;
    const catLbl = PAT.labels.categories[topCat] || topCat;
    const secLbl = PAT.labels.categories[secCat] || secCat;
    const sizeLbl = PAT.labels.sizes[topSize] || topSize;

    let narrative;
    if (rain72 >= tp.rain72_median || extraBoost >= 0.14) {
      const vsMed = rain72 >= tp.rain72_median
        ? ('exceeds the ' + f0(tp.rain72_median) + ' mm median trigger')
        : 'combines with active non-weather stressors';
      const satTxt = ant14 >= wetThr * 0.6 ? (' on wet ground (' + f0(ant14) + ' mm in prior 14 d)') : '';
      narrative = 'Under ' + cLbl.toLowerCase() + ' (' + f0(rain72) + ' mm/72 h' + satTxt + '), ' +
        tLbl.toLowerCase() + ' ' + vsMed + ' (' + rrTotal.toFixed(1) + '× baseline rate). Most likely outcome: ' +
        catLbl.toLowerCase() + ' (' + Math.round(topCatP * 100) + '%) or ' + secLbl.toLowerCase() + ' (' +
        Math.round(secCatP * 100) + '%), ' + sizeLbl.toLowerCase() + ' scale; historical fatality risk ' +
        Math.round(fatalP * 100) + '%.';
    } else {
      narrative = 'Forecast ' + f0(rain72) + ' mm/72 h stays below the ' + f0(tp.rain72_median) +
        ' mm median trigger for ' + tLbl.toLowerCase() + ' (' + rrTotal.toFixed(1) + '× baseline). ' +
        'Residual risk is mainly ' + catLbl.toLowerCase() + ' (' + Math.round(topCatP * 100) + '%) from ' +
        cLbl.toLowerCase() + '.';
    }

    return {
      terrain: effTerrain, terrain_label: tLbl,
      active_cause: activeCause, active_cause_label: cLbl,
      trigger: pyRound(trigger, 4), extra_boost: pyRound(extraBoost, 3),
      sat_amp: pyRound(satAmp, 3), drought_active: droughtActive,
      relative_risk: rrTotal,
      top_category: topCat, top_category_label: catLbl, category_probs: catProbs,
      top_size: topSize, top_size_label: sizeLbl, size_probs: sizeProbs,
      fatal_risk: fatalP, narrative,
    };
  }

  // ---- hazard, exposure, classes (triage.py, screening.py) ----------------

  function zoneHazard(susc, rain, dry, P, extra) {
    const s = 0.1 + 0.225 * (susc - 1);
    const e = extra || {};
    const ant14 = e.ant14 || 0;
    const ft = e.ft || 0;
    const melt = e.melt || 0;
    const terrain = e.terrain || 'natural_slope';
    const lat = e.lat === undefined ? 45.0 : e.lat;
    if (PAT && PAT.calibration) {
      const pred = predictOutcome(terrain, rain, ant14, dry, ft, melt, effExtras(P), P, lat);
      const h = s * pred.trigger + pred.extra_boost * (0.45 + 0.55 * s);
      return pyRound(Math.min(1.0, h), 3);
    }
    let ratio = rain / P.rainThreshold;
    if (dry >= P.droughtDays && rain >= K.DROUGHT_MIN_RAIN_MM) ratio *= P.droughtAmp;
    const trigger = 0.1 + 0.9 * Math.min(1.0, ratio);
    return pyRound(Math.min(1.0, s * trigger), 3);
  }
  function triggerOf(rain, dry, P) {
    let ratio = rain / P.rainThreshold;
    if (dry >= P.droughtDays && rain >= K.DROUGHT_MIN_RAIN_MM) ratio *= P.droughtAmp;
    return 0.1 + 0.9 * Math.min(1.0, ratio);
  }
  function classify(h, r, P) {
    if (h >= P.redHazard && r >= P.redRisk) return 'RED';
    if (h >= P.amberHazard || r >= P.amberRisk) return 'AMBER';
    return 'GREEN';
  }
  function cellExposure(pop) {
    if (pop <= 1) return 0.0;
    return pyRound(Math.min(1.0, Math.log10(pop) / Math.log10(K.FULL_EXPOSURE_PEOPLE)), 3);
  }
  function assetExposure(a) {
    return pyRound(Math.max(a.criticality, Math.min(1.0, a.population / 500.0)), 3);
  }

  // ---- level 1: global/regional screening ---------------------------------

  const C = D.cells, NC = C.id.length;
  const EXPO = Float64Array.from(C.pop, cellExposure);
  const CELL_INDEX = new Map(C.id.map((id, i) => [id, i]));
  const PILOT_INDEX = CELL_INDEX.has(D.region.pilot_cell) ? CELL_INDEX.get(D.region.pilot_cell) : 0;

  function stormBump(lat, lon, P) {
    const s = P.storm, sig = s.radius / 2, d = km(lat, lon, s.lat, s.lon);
    return s.peak * Math.exp(-0.5 * (d / sig) * (d / sig));
  }

  function forecastDayDates() {
    const fc = D.forecastDaily || {};
    const rows = fc.pilot || (fc.cells && fc.cells[D.region.pilot_cell]) || [];
    return rows.map(r => r.date);
  }

  function cellWeather(P) {
    const rain = new Float64Array(NC), dry = new Float64Array(NC), ant14 = new Float64Array(NC);
    const ft = new Uint8Array(NC), melt = new Uint8Array(NC);
    const f = effScale(P);
    const pDry = effDryDays(P), pAnt = effAnt14(P);
    const useDay = P.mode === 'forecast' && P.forecastDay !== null && P.forecastDay !== undefined && D.forecastDaily && D.forecastDaily.cells;
    if (useDay) {
      const cellsFc = D.forecastDaily.cells;
      const base = D.cellRain[P.scenario] || D.cellRain[BASE];
      for (let i = 0; i < NC; i++) {
        const rows = cellsFc[C.id[i]];
        const row = rows && rows[P.forecastDay];
        if (row) {
          rain[i] = row.rain_72h_mm;
          dry[i] = row.dry_days || 0;
          ant14[i] = row.ant_14d_mm || 0;
          ft[i] = row.ft || 0;
          melt[i] = row.snowmelt || 0;
        } else {
          rain[i] = base.rain[i];
          dry[i] = base.dry[i];
          ant14[i] = base.ant14 ? base.ant14[i] : 0;
          ft[i] = base.ft ? base.ft[i] : 0;
          melt[i] = base.melt ? base.melt[i] : 0;
        }
      }
    } else if (isWhatIf(P) && P.scenario === 'custom') {
      const base = D.cellRain[BASE];
      for (let i = 0; i < NC; i++) {
        rain[i] = (base.rain[i] + stormBump(C.lat[i] + STEP / 2, C.lon[i] + STEP / 2, P)) * f;
        dry[i] = pDry === null ? 4 : pDry;
        ant14[i] = pAnt === null ? (base.ant14 ? base.ant14[i] : 0) : pAnt;
        ft[i] = base.ft ? base.ft[i] : 0;
        melt[i] = base.melt ? base.melt[i] : 0;
      }
    } else {
      const w = D.cellRain[P.scenario] || D.cellRain[BASE];
      for (let i = 0; i < NC; i++) {
        rain[i] = f === 1 ? w.rain[i] : w.rain[i] * f;
        dry[i] = pDry === null ? w.dry[i] : pDry;
        ant14[i] = pAnt === null ? (w.ant14 ? w.ant14[i] : 0) : pAnt;
        ft[i] = w.ft ? w.ft[i] : 0;
        melt[i] = w.melt ? w.melt[i] : 0;
      }
    }
    // Blackout local rain gauge / VHF radio override is scoped ONLY to the active corridor cell (PILOT_INDEX), never globally!
    if (hasCorridorGauge(P) && PILOT_INDEX >= 0 && PILOT_INDEX < NC) {
      rain[PILOT_INDEX] = P.gaugeRain;
    }
    return { rain, dry, ant14, ft, melt };
  }

  function screen(P) {
    const { rain, dry, ant14, ft, melt } = cellWeather(P);
    const hazard = new Float64Array(NC), risk = new Float64Array(NC), cls = new Uint8Array(NC);
    const terrains = C.terrain || [];
    for (let i = 0; i < NC; i++) {
      const h = zoneHazard(C.susc[i], rain[i], dry[i], P, {
        ant14: ant14[i], ft: ft[i], melt: melt[i], terrain: terrains[i] || 'natural_slope', lat: C.lat[i],
      });
      const r = pyRound(h * EXPO[i], 3);
      hazard[i] = h; risk[i] = r; cls[i] = CODE[classify(h, r, P)];
    }
    return { hazard, risk, cls, rain, dry, ant14, ft, melt, exposure: EXPO };
  }

  function hotspots(sc, n) {
    const idx = [];
    for (let i = 0; i < NC; i++) if (sc.cls[i]) idx.push(i);
    idx.sort((a, b) => (sc.cls[b] - sc.cls[a]) || (sc.risk[b] - sc.risk[a]));
    return n ? idx.slice(0, n) : idx;
  }

  // ---- level 2: asset triage (triage.py) ----------------------------------

  const Z = D.zones, NZ = Z.length;
  const ZONE_AT_CELL = new Map(Z.map(z => [z.col + ',' + z.row, z]));
  const ASSETS = D.assets;
  const ASSET = Object.fromEntries(ASSETS.map(a => [a.asset_id, a]));
  const INSPECTION = Object.fromEntries(D.inspections.map(i => [i.asset_id, i]));
  const LATEST_INVENTORY = D.landslides.reduce((m, e) => (e.date && e.date > m ? e.date : m), '');

  function zoneWeather(P) {
    const rain = new Float64Array(NZ), dry = new Float64Array(NZ), ant14 = new Float64Array(NZ);
    const ft = new Uint8Array(NZ), melt = new Uint8Array(NZ);
    const f = effScale(P);
    const pDry = effDryDays(P), pAnt = effAnt14(P);
    const hasGauge = hasCorridorGauge(P);
    const useDay = P.mode === 'forecast' && P.forecastDay !== null && P.forecastDay !== undefined && D.forecastDaily;
    const dayRow = useDay ? ((D.forecastDaily.pilot || (D.forecastDaily.cells && D.forecastDaily.cells[D.region.pilot_cell]) || [])[P.forecastDay] || null) : null;
    if (dayRow) {
      for (let i = 0; i < NZ; i++) {
        rain[i] = hasGauge ? P.gaugeRain : dayRow.rain_72h_mm;
        dry[i] = dayRow.dry_days || 0;
        ant14[i] = dayRow.ant_14d_mm || 0;
        ft[i] = dayRow.ft || 0;
        melt[i] = dayRow.snowmelt || 0;
      }
    } else if (isWhatIf(P) && P.scenario === 'custom') {
      const base = D.zoneRain[BASE];
      for (let i = 0; i < NZ; i++) {
        const z = Z[i];
        rain[i] = hasGauge ? P.gaugeRain : (base.rain[i] + stormBump((z.lat_min + z.lat_max) / 2, (z.lon_min + z.lon_max) / 2, P)) * f;
        dry[i] = pDry === null ? 4 : pDry;
        ant14[i] = pAnt === null ? (base.ant14 ? base.ant14[i] : 0) : pAnt;
        ft[i] = base.ft ? base.ft[i] : 0;
        melt[i] = base.melt ? base.melt[i] : 0;
      }
    } else {
      const w = D.zoneRain[P.scenario] || D.zoneRain[BASE];
      for (let i = 0; i < NZ; i++) {
        rain[i] = hasGauge ? P.gaugeRain : (f === 1 ? w.rain[i] : w.rain[i] * f);
        dry[i] = pDry === null ? w.dry[i] : pDry;
        ant14[i] = pAnt === null ? (w.ant14 ? w.ant14[i] : 0) : pAnt;
        ft[i] = w.ft ? w.ft[i] : 0;
        melt[i] = w.melt ? w.melt[i] : 0;
      }
    }
    return { rain, dry, ant14, ft, melt };
  }

  function zoneMovement(P) {
    return (D.zoneMove || {})[P.scenario === 'custom' ? BASE : P.scenario] || [];
  }

  function zoneHazards(P) {
    const { rain, dry, ant14, ft, melt } = zoneWeather(P);
    const move = zoneMovement(P);
    const out = {};
    Z.forEach((z, i) => {
      const h = zoneHazard(z.susceptibility, rain[i], dry[i], P, {
        ant14: ant14[i], ft: ft[i], melt: melt[i], terrain: z.terrain || 'natural_slope', lat: z.lat_min,
      });
      const mv = move[i] || null;
      out[z.zone_id] = {
        hazard: mv ? Math.max(h, mv.hazard) : h, rainHazard: h, movement: mv,
        rain: rain[i], dry: dry[i], ant14: ant14[i], ft: ft[i], melt: melt[i],
      };
    });
    return out;
  }

  function movementReason(mv, rainHazard) {
    const speed = mv.reported || (mv.velocity_m_per_day + ' m/day');
    const trend = mv.stage ? ', ' + mv.stage + ' (power-law x = ' + mv.x.toFixed(2) + ')' : '';
    const lead = mv.hazard > rainHazard ? 'sets the hazard' : 'below the rain hazard';
    return 'Measured movement, ' + mv.name + ': ' + speed + ' on ' + mv.date + ', ' + mv.class_name + trend + '; ' + lead;
  }

  function midpoint(a) {
    if (a.lat2 !== '' && a.lat2 !== null && a.lat2 !== undefined) return [(a.lat + a.lat2) / 2, (a.lon + a.lon2) / 2];
    return [a.lat, a.lon];
  }

  function zoneAt(lat, lon) {
    for (const z of Z) if (z.lat_min <= lat && lat < z.lat_max && z.lon_min <= lon && lon < z.lon_max) return z;
    let best = null, bd = Infinity;
    for (const z of Z) {
      const d = km(lat, lon, (z.lat_min + z.lat_max) / 2, (z.lon_min + z.lon_max) / 2);
      if (d < bd) { bd = d; best = z; }
    }
    return best;
  }

  const f0 = x => exactRound(x, 0).toFixed(0);
  const f1 = x => exactRound(x, 1).toFixed(1);

  function triage(P, opts) {
    opts = opts || {};
    const shared = 'shared' in opts ? opts.shared : P.shared;
    const cut = opts.cut || {};
    const zh = opts.zh || zoneHazards(P);
    const results = [];
    for (const a of ASSETS) {
      const [lat, lon] = midpoint(a);
      const home = zoneAt(lat, lon);
      let best = zh[home.zone_id].hazard, bz = home;
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          const n = ZONE_AT_CELL.get((home.col + dc) + ',' + (home.row + dr));
          if (n && n !== home) {
            const h = zh[n.zone_id].hazard * K.NEIGHBOUR_WEIGHT;
            if (h > best) { best = h; bz = n; }
          }
        }
      }
      let hazard = best;
      const zi = zh[bz.zone_id];
      const terrain = a.terrain || bz.terrain || 'natural_slope';
      const pred = predictOutcome(terrain, zi.rain, zi.ant14, zi.dry, zi.ft, zi.melt, effExtras(P), P, lat);

      const reasons = ['Susceptibility class ' + bz.susceptibility + ' at zone ' + bz.zone_id + (bz === home ? '' : ' (upslope neighbour)')];
      const ev = [
        { kind: 'zone', label: 'Susceptibility zone ' + bz.zone_id, value: 'class ' + bz.susceptibility + ', ' + terrain.replace(/_/g, ' '), layer: 'zones', record_id: bz.zone_id, url: '', shared_under: '' },
        { kind: 'rainfall', label: 'Weather at ' + bz.zone_id, value: f0(zi.rain) + ' mm/72 h, ' + f0(zi.ant14) + ' mm prior 14 d, ' + f0(zi.dry) + ' dry d', layer: 'scenarios', record_id: P.scenario + '/' + bz.zone_id, url: '', shared_under: '' },
      ];
      reasons.push(f0(zi.rain) + ' mm rain in 72 h (calibrated full trigger ' + f0(P.rainThreshold) + ' mm)');
      if (zi.ant14 >= 60) reasons.push('Wet ground: ' + f0(zi.ant14) + ' mm rainfall over prior 14 days amplifies slope instability');
      const drought = zi.dry >= P.droughtDays && zi.rain >= K.DROUGHT_MIN_RAIN_MM;
      if (drought) reasons.push('Storm after ' + f0(zi.dry) + ' dry days: cracked soil lets water in deeper');
      if (zi.ft >= 1) reasons.push('Freeze-thaw cycling (' + zi.ft + ' day(s) crossing 0 °C) weakens fractured rock');
      if (zi.melt >= 1) reasons.push('Active snowmelt adds meltwater infiltration on top of rainfall');
      if (pred) {
        reasons.push('Inferred pattern (' + pred.terrain_label + '): ' + pred.active_cause_label + ' -> likely ' +
          pred.top_category_label.toLowerCase() + ' (' + Math.round(pred.category_probs[pred.top_category] * 100) + '%), ' +
          pred.top_size_label.toLowerCase() + ' scale (' + pred.relative_risk.toFixed(1) + '× baseline rate)');
        ev.push({
          kind: 'pattern', label: 'Predictive pattern: ' + pred.terrain_label,
          value: pred.top_category_label + ' (' + Math.round(pred.category_probs[pred.top_category] * 100) + '%), ' + pred.top_size_label + ', ' + pred.relative_risk.toFixed(1) + '× baseline',
          layer: D.sources.pattern ? 'pattern' : 'landslides',
          record_id: pred.terrain + '/' + pred.active_cause, url: '', shared_under: '',
        });
      }

      let confidence = pred ? 0.65 : 0.60;
      if (hasCorridorGauge(P)) {
        confidence -= 0.10;
        const gsrc = P.gaugeSource || 'manual gauge / VHF radio';
        reasons.push('Offline local input (' + gsrc + '): ' + f0(P.gaugeRain) + ' mm/72 h; confidence lowered without live cloud forecast');
        ev.push({ kind: 'rainfall', label: 'Offline local input', value: f0(P.gaugeRain) + ' mm/72 h (' + gsrc + ')', layer: 'scenarios', record_id: 'offline-local-input', url: '', shared_under: '' });
      }
      const mv = zi.movement;
      if (mv) {
        reasons.push(movementReason(mv, zi.rainHazard));
        ev.push({ kind: 'movement', label: 'Movement of ' + mv.name, value: (mv.reported || mv.velocity_m_per_day) + ' on ' + mv.date + ' (' + mv.class_name + ')', layer: 'movement', record_id: mv.compartment_id + '/' + mv.date, url: mv.url, shared_under: '' });
        if (mv.age_days <= K.MOVEMENT_FRESH_DAYS) confidence += 0.15;
      }
      const nearBh = D.boreholes.map(b => [km(lat, lon, b.lat, b.lon), b])
        .filter(x => x[0] <= K.BOREHOLE_RADIUS_KM).sort((x, y) => x[0] - y[0]);
      if (nearBh.length) {
        const [d, b] = nearBh[0];
        const factor = b.soil in K.SOIL_FACTOR ? K.SOIL_FACTOR[b.soil] : 1.0;
        hazard *= factor;
        confidence += 0.15;
        reasons.push('Borehole ' + b.borehole_id + ' (' + f1(d) + ' km): ' + b.soil.replace(/_/g, ' ') + ', bedrock at ' + f1(b.depth_to_bedrock_m) + ' m');
        ev.push({ kind: 'borehole', label: 'Borehole ' + b.borehole_id, value: b.soil + ', bedrock ' + f1(b.depth_to_bedrock_m) + ' m', layer: 'boreholes', record_id: b.borehole_id, url: b.record_url, shared_under: '' });
      }

      const past = D.landslides.map(e => [km(lat, lon, e.lat, e.lon), e])
        .sort((x, y) => x[0] - y[0]).filter(x => x[0] <= K.HISTORY_RADIUS_KM);
      if (past.length) {
        hazard += K.HISTORY_BONUS;
        confidence += 0.10;
        const latest = past.reduce((m, x) => (x[1].date > m ? x[1].date : m), '');
        reasons.push(past.length + ' past landslide(s) within ' + f0(K.HISTORY_RADIUS_KM) + ' km, latest ' + latest);
        for (const [d, e] of past.slice(0, 5)) {
          ev.push({ kind: 'landslide', label: 'Past landslide ' + e.event_id, value: e.kind + ', ' + e.date + ', ' + f1(d) + ' km away', layer: 'landslides', record_id: e.event_id, url: e.record_url, shared_under: '' });
        }
      }
      if (LATEST_INVENTORY && daysBetween(K.TODAY, LATEST_INVENTORY) > 3 * 365) {
        confidence -= 0.05;
        reasons.push('Historical inventory runs to ' + LATEST_INVENTORY.slice(0, 4) + ': newer unrecorded slides may exist');
      }

      const insp = shared ? INSPECTION[a.asset_id] : undefined;
      if (insp) {
        const bonus = (insp.cracks_observed ? K.CRACKS_BONUS : 0) + (insp.drainage_blocked ? K.DRAINAGE_BONUS : 0);
        hazard += bonus;
        if (daysBetween(K.TODAY, insp.date) <= 60) confidence += 0.15;
        const found = [['tension cracks', insp.cracks_observed], ['blocked drainage', insp.drainage_blocked]].filter(x => x[1]).map(x => x[0]);
        reasons.push('Operator inspection ' + insp.date + ': ' + (found.length ? found.join(', ') : 'no defects'));
        ev.push({ kind: 'inspection', label: 'Inspection ' + insp.inspection_id, value: insp.note, layer: 'inspections', record_id: insp.inspection_id, url: '', shared_under: 'policy-inspections-safety' });
      }

      const c = cut[a.asset_id] || 0;
      if (c) {
        hazard *= (1 - c);
        reasons.push('Planned measures reduce hazard by ' + Math.round(c * 100) + '%');
      }
      hazard = pyRound(Math.min(1.0, hazard), 3);
      const exp = assetExposure(a);
      const risk = pyRound(hazard * exp, 3);
      results.push({
        id: a.asset_id, asset: a, cls: classify(hazard, risk, P), hazard, risk, exposure: exp,
        confidence: pyRound(Math.max(0.1, Math.min(0.95, confidence)), 2),
        reasons, evidence: ev, zone: bz.zone_id, home: home.zone_id,
        rain: zi.rain, dry: zi.dry, ant14: zi.ant14, ft: zi.ft, melt: zi.melt,
        drought, movement: mv, prediction: pred,
      });
    }
    results.sort((x, y) => (CLASSES.indexOf(x.cls) - CLASSES.indexOf(y.cls)) || (y.risk - x.risk));
    return results;
  }

  function stormRain(zh) {
    let m = 0;
    for (const k in zh) m = Math.max(m, zh[k].rain);
    return m;
  }

  // ---- 7-day forecast trajectory & live browser Open-Meteo query ----------

  function predictDailyForecast(terrain, dailyRows, susc, expo, P, lat) {
    if (!dailyRows || !dailyRows.length) return [];
    const f = effScale(P);
    const pAnt = effAnt14(P), pDry = effDryDays(P), ex = effExtras(P);
    return dailyRows.map(d => {
      const r72 = d.rain_72h_mm * f;
      const ant = pAnt === null ? (d.ant_14d_mm || 0) : pAnt;
      const dry = pDry === null ? (d.dry_days || 0) : pDry;
      const h = zoneHazard(susc, r72, dry, P, { ant14: ant, ft: d.ft || 0, melt: d.snowmelt || 0, terrain, lat });
      const risk = pyRound(h * expo, 3);
      const cls = classify(h, risk, P);
      const pred = predictOutcome(terrain, r72, ant, dry, d.ft || 0, d.snowmelt || 0, ex, P, lat);
      return {
        date: d.date, rain_mm: pyRound(d.rain_mm * f, 1), peak_mm_h: pyRound((d.peak_mm_h || 0) * f, 1),
        rain_72h_mm: pyRound(r72, 1), ant_14d_mm: pyRound(ant, 1), dry_days: dry, ft: d.ft || 0, snowmelt: d.snowmelt || 0,
        tmin: d.tmin, tmax: d.tmax, hazard: h, risk, cls, pred,
      };
    });
  }

  function fetchLivePointForecast(lat, lon) {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(4) +
      '&longitude=' + lon.toFixed(4) +
      '&daily=precipitation_sum,rain_sum,snowfall_sum,temperature_2m_max,temperature_2m_min' +
      '&hourly=precipitation' +
      '&past_days=14&forecast_days=7&timezone=UTC';
    return fetch(url).then(res => {
      if (!res.ok) throw new Error('Open-Meteo HTTP ' + res.status);
      return res.json();
    }).then(data => {
      const dl = data.daily || {};
      const dates = dl.time || [];
      const precip = (dl.precipitation_sum || []).map(v => Number(v || 0));
      const snow = (dl.snowfall_sum || []).map(v => Number(v || 0));
      const tmax = (dl.temperature_2m_max || []).map(v => Number(v || 0));
      const tmin = (dl.temperature_2m_min || []).map(v => Number(v || 0));
      // Peak hourly intensity (mm/h) per calendar date from hourly=precipitation
      const hr = data.hourly || {};
      const hTimes = hr.time || [], hPrecip = hr.precipitation || [];
      const maxHByDate = {};
      for (let i = 0; i < hTimes.length; i++) {
        const dt = String(hTimes[i]).slice(0, 10);
        const val = Number(hPrecip[i] || 0);
        if (val > (maxHByDate[dt] || 0)) maxHByDate[dt] = val;
      }
      const n = dates.length;
      const feats = [];
      for (let t = 0; t < n; t++) {
        let r72 = 0, ant14 = 0, snow7 = 0, ft = 0;
        for (let k = Math.max(0, t - 2); k <= t; k++) {
          r72 += precip[k];
          if (tmin[k] < 0 && tmax[k] > 1) ft++;
        }
        for (let k = Math.max(0, t - 16); k < Math.max(0, t - 2); k++) ant14 += precip[k];
        for (let k = Math.max(0, t - 6); k <= t; k++) snow7 += snow[k];
        let dry = 0, idx = t - 3;
        while (idx >= 0 && dry < 90 && precip[idx] < 1.0) { dry++; idx--; }
        feats.push({
          date: dates[t], rain_mm: pyRound(precip[t], 1), peak_mm_h: pyRound(maxHByDate[dates[t]] || 0, 1),
          rain_72h_mm: pyRound(r72, 1), ant_14d_mm: pyRound(ant14, 1), dry_days: dry, snow_cm: pyRound(snow7, 1),
          snowmelt: (snow7 >= 2.0 && tmax[t] >= 2.0) ? 1 : 0, ft,
          tmin: pyRound(tmin[t], 1), tmax: pyRound(tmax[t], 1),
        });
      }
      const split = Math.min(14, Math.max(0, n - 7));
      const daily = feats.slice(split);
      return { lat, lon, elevation_m: Math.round(Number(data.elevation || 0)), daily, fetched_at: new Date().toISOString() };
    });
  }

  function offlinePointFallback(lat, lon) {
    const fc = D.forecastDaily || {};
    const cells = fc.cells || {};
    let bestId = null, bestI = -1, bestD = Infinity;
    for (let i = 0; i < NC; i++) {
      const id = C.id[i];
      if (!cells[id] || !cells[id].length) continue;
      const d = km(lat, lon, C.lat[i] + STEP / 2, C.lon[i] + STEP / 2);
      if (d < bestD) { bestD = d; bestI = i; bestId = id; }
    }
    const daily = bestId ? cells[bestId] : (fc.pilot || []);
    const fm = (D.meta && D.meta.forecastMeta) || {};
    return {
      lat, lon,
      elevation_m: (bestI >= 0 && C.elev && C.elev[bestI]) ? Math.round(C.elev[bestI]) : 0,
      daily,
      fetched_at: fm.fetched_at || (fm.forecast_start ? fm.forecast_start + 'T00:00:00Z' : 'cached'),
      offline: true,
      cachedCell: bestId || D.region.pilot_cell,
      cachedPlace: bestI >= 0 ? C.near[bestI] : D.pilot.name,
      cachedDistKm: isFinite(bestD) ? Math.round(bestD) : 0,
    };
  }

  function buildOfflineBulletin(results, P, pilotName, blackout) {
    const fm = (D.meta && D.meta.forecastMeta) || {};
    const rainMax = results.reduce((m, r) => Math.max(m, r.rain || 0), 0);
    const red = results.filter(r => r.cls === 'RED');
    const amber = results.filter(r => r.cls === 'AMBER');
    const green = results.filter(r => r.cls === 'GREEN');
    const hasGauge = hasCorridorGauge(P);
    const extras = effExtras(P);
    const weatherSrc = hasGauge
      ? ('LOCAL CORRIDOR INPUT (' + (P.gaugeSource || 'rain gauge / VHF radio') + '): ' + f0(P.gaugeRain) + ' mm / 72 h')
      : ('Cached local forecast (' + P.scenario + (fm.forecast_start ? ', window ' + fm.forecast_start + ' to ' + (fm.forecast_end || '') : '') + ')');
    const lines = [
      '================================================================',
      'GRIP · LOCAL GOVERNMENT LANDSLIDE TRIAGE BULLETIN — ' + (blackout ? 'OFFLINE BLACKOUT MODE' : 'LOCAL STANDALONE'),
      'Corridor: ' + (pilotName || D.pilot.name) + ' | Cell: ' + D.region.pilot_cell,
      'Generated locally: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC (0 cloud calls)',
      'Weather input: ' + weatherSrc,
      (extras.length ? 'Active non-weather causes: ' + extras.join(', ') : 'Active non-weather causes: none'),
      'Summary: ' + red.length + ' ACT NOW (RED) | ' + amber.length + ' INSPECT (AMBER) | ' + green.length + ' MONITOR (GREEN)',
      '================================================================',
      '',
    ];
    if (red.length) {
      lines.push('*** LEVEL 3 — ACT NOW (IMMEDIATE PROTECTIVE ACTION) ***');
      for (const r of red) {
        const a = r.asset;
        const acts = immediateActions(a, r, rainMax).filter(x => x.allowed).map(x => x.name).join('; ');
        const pred = r.prediction ? (r.prediction.top_category_label + ', ' + r.prediction.top_size_label + ', ' + r.prediction.relative_risk.toFixed(1) + 'x baseline') : '';
        lines.push('- ' + a.name + ' [' + a.type.replace(/_/g, ' ') + (a.population ? ', pop ' + a.population : '') + ']');
        lines.push('  Hazard ' + r.hazard.toFixed(2) + ' | Risk ' + r.risk.toFixed(2) + ' | Conf ' + Math.round(r.confidence * 100) + '%' + (pred ? ' | Likely: ' + pred : ''));
        lines.push('  DO NOW: ' + acts);
        lines.push('  PUBLIC: ' + citizenMessage(a.type, 'RED'));
      }
      lines.push('');
    }
    if (amber.length) {
      lines.push('--- LEVEL 2 — INSPECT WITHIN 48 HOURS ---');
      for (const r of amber) {
        const a = r.asset;
        const acts = immediateActions(a, r, rainMax).filter(x => x.allowed).map(x => x.name).join('; ');
        lines.push('- ' + a.name + ' (Hazard ' + r.hazard.toFixed(2) + ', Risk ' + r.risk.toFixed(2) + ', Conf ' + Math.round(r.confidence * 100) + '%): ' + acts);
      }
      lines.push('');
    }
    if (!red.length && !amber.length) {
      lines.push('ALL MONITORED ASSETS AT LEVEL 1 (GREEN) — routine monitoring.');
      lines.push('');
    }
    lines.push('GUARDRAILS ENFORCED LOCALLY: G1 no evacuation for unpopulated/AMBER | G2 road closures for roads/rail only | G3 no construction during >=120 mm storm | G4 no toe excavation.');
    lines.push('DISTRIBUTION: Ready for VHF/FM voice read-out, SMS gateway, printed noticeboard, or USB/LAN copy of graph/*.ttl (RDF + ODRL policy).');
    return lines.join('\n');
  }

  // ---- guardrails (guardrails.py) -----------------------------------------

  const PEOPLE_TYPES = new Set(['settlement', 'building']);
  const ROAD_TYPES = new Set(['road_segment', 'bridge', 'railway_segment']);

  function immediateActions(asset, result, rain72h) {
    const t = asset.type, cls = result.cls, out = [];
    const propose = (name, rule) => out.push({ name, kind: 'action', allowed: !rule, rule: rule || '' });
    if (cls === 'RED') {
      propose('Close to traffic and sign a diversion', ROAD_TYPES.has(t) ? null : 'G2');
      propose('Issue evacuation advice', (PEOPLE_TYPES.has(t) && asset.population > 0) ? null : 'G1');
      propose('Emergency inspection by a geotechnical engineer', null);
      propose('Start construction of protection works', rain72h >= K.ACTIVE_STORM_MM ? 'G3' : null);
    } else if (cls === 'AMBER') {
      propose('Inspect within 48 hours', null);
      if (ROAD_TYPES.has(t)) propose('Clear drainage and culverts', null);
      if (PEOPLE_TYPES.has(t)) {
        propose('Issue evacuation advice', 'G1');
        propose('Tell residents to prepare and watch for alerts', null);
      }
    } else {
      propose('Routine monitoring', null);
    }
    return out;
  }

  function measureAllowed(m, asset, enforce) {
    if (enforce === undefined) enforce = true;
    const applies = m.applies_to;
    if (applies.indexOf('any') < 0 && applies.indexOf(asset.type) < 0) return { name: m.name, allowed: false, rule: 'G5', measure_id: m.measure_id };
    if (enforce && m.category === 'excavation') return { name: m.name, allowed: false, rule: 'G4', measure_id: m.measure_id };
    return { name: m.name, allowed: true, rule: '', measure_id: m.measure_id };
  }

  const CITIZEN = new Map(D.citizen.map(([t, c, msg]) => [t + '|' + c, msg]));
  const citizenMessage = (type, cls) => CITIZEN.get(type + '|' + cls) || 'No action needed.';

  // ---- what-if budget planner (whatif.py) ---------------------------------

  function choices(risk, allowed) {
    const mains = allowed.filter(m => m.category !== 'monitoring');
    const monitors = allowed.filter(m => m.category === 'monitoring');
    const out = [[0, 0.0, [], 0.0]];
    for (const main of [null, ...mains]) {
      for (const mon of [null, ...monitors]) {
        const picked = [main, mon].filter(m => m !== null);
        if (!picked.length) continue;
        let keep = 1.0;
        for (const m of picked) keep *= 1 - m.hazard_reduction;
        let cost = 0;
        for (const m of picked) cost += pyRoundInt(m.cost_eur / K.UNIT);
        out.push([cost, risk * (1 - keep), picked, 1 - keep]);
      }
    }
    return out;
  }

  function plan(P, budget, opts) {
    opts = opts || {};
    const shared = 'shared' in opts ? opts.shared : P.shared;
    const guardrails = 'guardrails' in opts ? opts.guardrails : true;
    const zh = zoneHazards(P);
    const base = triage(P, { shared, zh });
    const groups = [], blocked = [];
    for (const r of base) {
      if (r.cls === 'GREEN') continue;
      const allowed = [];
      for (const m of D.measures) {
        const v = measureAllowed(m, ASSET[r.id], guardrails);
        if (v.allowed) allowed.push(m);
        else if (v.rule === 'G4') blocked.push({ asset_id: r.id, measure: m.name, rule: 'G4' });
      }
      groups.push([r.id, choices(r.risk, allowed)]);
    }
    const cap = Math.floor(budget / K.UNIT);
    let best = new Array(cap + 1).fill(0.0);
    let picksAt = Array.from({ length: cap + 1 }, () => []);
    for (const [aid, ch] of groups) {
      const nb = best.slice(), np = picksAt.map(p => p.slice());
      for (let b = 0; b <= cap; b++) {
        for (const [cost, gain, ms, c] of ch) {
          if (cost && cost <= b && best[b - cost] + gain > nb[b] + 1e-12) {
            nb[b] = best[b - cost] + gain;
            np[b] = picksAt[b - cost].concat([[aid, ms, c]]);
          }
        }
      }
      best = nb; picksAt = np;
    }
    const chosen = picksAt[cap];
    const cut = {};
    for (const [aid, , c] of chosen) cut[aid] = c;
    const picks = [];
    for (const [aid, ms] of chosen) for (const m of ms) picks.push({ asset_id: aid, measure_id: m.measure_id, name: m.name, cost: m.cost_eur, category: m.category });
    const after = triage(P, { shared, zh, cut });
    const count = (rs, c) => rs.filter(r => r.cls === c).length;
    return {
      budget, spent: picks.reduce((s, p) => s + p.cost, 0), picks, blocked,
      risk_before: pyRound(pySum(base.map(r => r.risk)), 3), risk_after: pyRound(pySum(after.map(r => r.risk)), 3),
      red_before: count(base, 'RED'), red_after: count(after, 'RED'),
      amber_before: count(base, 'AMBER'), amber_after: count(after, 'AMBER'),
      after: Object.fromEntries(after.map(r => [r.id, r.cls])), base, afterResults: after, cut,
    };
  }

  // ---- model check: Python <-> JS exact parity ----------------------------

  function selfCheck() {
    const fails = [];
    let total = 0;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const s of D.scenarios) {
      const ref = D.reference[s.id];
      const P = Object.assign(defaults(), { scenario: s.id });
      const sc = screen(P);
      let cs = '';
      for (let i = 0; i < NC; i++) cs += 'GAR'[sc.cls[i]];
      total++;
      if (cs !== ref.cell_classes) {
        const i = [...cs].findIndex((ch, k) => ch !== ref.cell_classes[k]);
        fails.push(s.id + ': cell ' + C.id[i] + ' is ' + cs[i] + ' here, ' + ref.cell_classes[i] + ' in Python');
      }
      total++;
      const bad = ref.cell_hazard.findIndex((h, i) => h !== sc.hazard[i]);
      if (bad >= 0) fails.push(s.id + ': hazard of cell ' + C.id[bad] + ' is ' + sc.hazard[bad] + ' here, ' + ref.cell_hazard[bad] + ' in Python');
      for (const mode of ['shared', 'open']) {
        total++;
        const mine = triage(P, { shared: mode === 'shared' }).map(r => [
          r.id, r.cls, r.hazard, r.risk, r.confidence,
          r.prediction ? r.prediction.top_category : '', r.prediction ? r.prediction.active_cause : '',
        ]);
        if (!same(mine, ref.assets[mode])) {
          const k = mine.findIndex((row, j) => !same(row, ref.assets[mode][j]));
          fails.push(s.id + '/' + mode + ': asset row ' + JSON.stringify(mine[k]) + ' vs Python ' + JSON.stringify(ref.assets[mode][k]));
        }
      }
      for (const key of Object.keys(ref.plans)) {
        total++;
        const [b, g] = key.split('/');
        const p = plan(P, +b, { shared: true, guardrails: g === 'guarded' });
        const mine = {
          spent: p.spent, risk_before: p.risk_before, risk_after: p.risk_after,
          red_after: p.red_after, amber_after: p.amber_after,
          picks: p.picks.map(x => x.asset_id + ':' + x.measure_id).sort(),
        };
        if (!same(mine, ref.plans[key])) fails.push(s.id + ' plan ' + key + ': ' + JSON.stringify(mine) + ' vs Python ' + JSON.stringify(ref.plans[key]));
      }
    }
    return { total, passed: total - fails.length, fails };
  }

  // Hazard grade of Luo et al. (2024), Table 3: [upper bound, id, label], as triage.hazard_grade.
  function hazardGrade(h) {
    const g = K.HAZARD_GRADES.find(x => h <= x[0]) || K.HAZARD_GRADES[K.HAZARD_GRADES.length - 1];
    return { id: g[1], label: g[2] };
  }

  window.LST = window.LST || {};
  window.LST.model = {
    K, PAT, CLASSES, CODE, STEP, NC, PILOT_INDEX, CELL_INDEX, ASSET, INSPECTION, CLIMATE_PER_DEGREE, BASE,
    TRACKED_CATEGORIES, TRACKED_SIZES,
    defaults, isDefault, isWhatIf, effExtras, hasCorridorGauge, forecastDayDates, rainFactor, pyRound, pySum, km,
    predictOutcome, detectActiveCause, predictDailyForecast, fetchLivePointForecast, offlinePointFallback, buildOfflineBulletin,
    zoneHazard, triggerOf, classify, cellExposure, assetExposure,
    cellWeather, screen, hotspots, zoneWeather, zoneHazards, triage, stormRain, midpoint,
    immediateActions, measureAllowed, citizenMessage, plan, selfCheck, hazardGrade,
  };
})();
