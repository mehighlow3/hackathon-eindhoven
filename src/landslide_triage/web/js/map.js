/* The map: MapLibre GL JS (vendored locally) scoped strictly to Europe.
 * Online: high-detail OpenFreeMap Positron vector tiles + AWS Terrarium DEM hillshade
 * & 3D terrain + Sentinel-2 cloudless satellite.
 * Offline / Blackout Mode: seamless zero-network fallback to bundled Natural Earth 1:50m
 * Europe basemap (borders, rivers, lakes, country labels & 145 cities + local Noto Sans glyphs).
 */
(function () {
  'use strict';
  const LST = window.LST, M = LST.model, U = LST.ui, D = window.LST_DATA;
  const { state, R } = U;

  const STYLE = 'https://tiles.openfreemap.org/styles/positron';
  const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  const S2 = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg';
  const DEM_ATTR = 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Tilezen / AWS Open Data</a>';
  const S2_ATTR = '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless</a> by EOX IT Services GmbH';

  const b = D.region.bbox, pb = D.pilot.bbox;
  const EU_BOUNDS = [[b[1], b[0]], [b[3], b[2]]];
  const PILOT_BOUNDS = [[pb[1], pb[0]], [pb[3], pb[2]]];
  const MAX_EUROPE_BOUNDS = [[-25.0, 26.0], [48.0, 74.0]];
  const STEP = M.STEP;

  const RAMP = {
    hazard: ['#ffedea', '#fed2c9', '#fdb2a2', '#fd8771', '#f4543a', '#d33318', '#ac1d02', '#811402', '#5c0e03'],
    rain: ['#eef5fe', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e', '#0a2a5a'],
    ground: ['#ffefe1', '#f6d8bf', '#e9be9a', '#d8a171', '#be844f', '#a16933', '#854f15', '#653907', '#492702'],
    people: ['#f4efff', '#e3d6fe', '#d1b9ff', '#bc97fc', '#a278e4', '#875cc6', '#6d41a9', '#522d81', '#3d1569'],
  };
  const STOPS = {
    hazard: [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1],
    rain: [0, 20, 40, 60, 90, 120, 160, 220, 300],
    ground: [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5],
    people: [3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7],
  };
  const CLASS_COLOR = ['match', ['coalesce', ['feature-state', 'c'], 0], 2, U.CLS.RED.color, 1, U.CLS.AMBER.color, U.CLS.GREEN.color];
  const EMPTY_FC = { type: 'FeatureCollection', features: [] };

  function europeGraticuleGeo() {
    const feats = [];
    for (let lon = -20; lon <= 45; lon += 10) {
      const pts = [];
      for (let lat = 30; lat <= 75; lat += 3) pts.push([lon, lat]);
      feats.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
    }
    for (let lat = 35; lat <= 70; lat += 10) {
      const pts = [];
      for (let lon = -20; lon <= 45; lon += 3) pts.push([lon, lat]);
      feats.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
    }
    return { type: 'FeatureCollection', features: feats };
  }

  // Zero-network high-detail Europe style for Internet Blackout Mode
  function downloadedEuropeStyle() {
    const bm = window.LST_EUROPE_MAP || {};
    const useGlyphs = typeof location !== 'undefined' && location.protocol !== 'file:';
    const baseUrl = useGlyphs ? new URL('./', location.href).href : '';
    const style = {
      version: 8,
      sources: {
        'eu-grat': { type: 'geojson', data: europeGraticuleGeo() },
        'eu-countries': { type: 'geojson', data: bm.countries || EMPTY_FC },
        'eu-lakes': { type: 'geojson', data: bm.lakes || EMPTY_FC },
        'eu-rivers': { type: 'geojson', data: bm.rivers || EMPTY_FC },
        'eu-country-labels': { type: 'geojson', data: bm.countryLabels || EMPTY_FC },
        'eu-cities': { type: 'geojson', data: bm.cities || EMPTY_FC },
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#d7e5f2' } },
        { id: 'eu-grat-line', type: 'line', source: 'eu-grat', paint: { 'line-color': '#c7d9ea', 'line-width': 0.7 } },
        { id: 'eu-land-fill', type: 'fill', source: 'eu-countries', paint: { 'fill-color': '#f5f6f8' } },
        { id: 'eu-lakes-fill', type: 'fill', source: 'eu-lakes', paint: { 'fill-color': '#cbe0f2' } },
        { id: 'eu-rivers-line', type: 'line', source: 'eu-rivers', paint: { 'line-color': '#b4d1ea', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 7, 1.3] } },
        { id: 'eu-borders', type: 'line', source: 'eu-countries', paint: { 'line-color': '#9eb1c6', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.85, 7, 1.4] } },
        {
          id: 'eu-city-dots',
          type: 'circle',
          source: 'eu-cities',
          minzoom: 3.6,
          filter: ['any', ['==', ['get', 'cap'], 1], ['>=', ['get', 'rank'], 8], ['>=', ['zoom'], 5.2]],
          paint: {
            'circle-radius': ['case', ['==', ['get', 'cap'], 1], 2.7, 2.0],
            'circle-color': '#3f5168',
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 1.1,
            'circle-opacity': 0.85,
          },
        },
      ],
    };
    if (useGlyphs) {
      style.glyphs = baseUrl + 'vendor/glyphs/{fontstack}/{range}.pbf';
      style.layers.push(
        {
          id: 'eu-country-lbl',
          type: 'symbol',
          source: 'eu-country-labels',
          minzoom: 2.5,
          maxzoom: 8.5,
          filter: ['!', ['in', ['get', 'name'], ['literal', ['Vatican', 'San Marino', 'Monaco', 'Andorra', 'Liechtenstein', 'Jersey', 'Guernsey', 'Isle of Man', 'Åland', 'Faeroe Is.', 'Gibraltar', 'Malta']]]],
          layout: {
            'text-field': ['upcase', ['get', 'name']],
            'text-font': ['Noto Sans Bold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 3, 9.5, 6, 12.5],
            'text-letter-spacing': 0.08,
            'text-max-width': 8,
            'text-padding': 4,
            'symbol-sort-key': [
              'match', ['get', 'name'],
              ['France', 'Germany', 'Italy', 'Spain', 'United Kingdom', 'Poland', 'Ukraine', 'Norway', 'Sweden', 'Finland', 'Romania', 'Greece', 'Austria', 'Switzerland', 'Turkey'], 1,
              ['Netherlands', 'Belgium', 'Portugal', 'Czechia', 'Hungary', 'Croatia', 'Serbia', 'Bulgaria', 'Ireland', 'Denmark', 'Slovakia', 'Belarus', 'Iceland'], 2,
              5,
            ],
          },
          paint: {
            'text-color': '#5d6e84',
            'text-halo-color': 'rgba(255,255,255,0.88)',
            'text-halo-width': 1.4,
          },
        },
        {
          id: 'eu-city-lbl',
          type: 'symbol',
          source: 'eu-cities',
          minzoom: 3.6,
          layout: {
            'text-field': ['get', 'name'],
            'text-font': ['case', ['==', ['get', 'cap'], 1], ['literal', ['Noto Sans Bold']], ['literal', ['Noto Sans Regular']]],
            'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 8, 12.5],
            'text-anchor': 'left',
            'text-offset': [0.55, 0],
            'text-padding': 3,
            'symbol-sort-key': ['-', 20, ['+', ['coalesce', ['get', 'rank'], 5], ['*', ['coalesce', ['get', 'cap'], 0], 4]]],
          },
          paint: {
            'text-color': '#233349',
            'text-halo-color': 'rgba(255,255,255,0.92)',
            'text-halo-width': 1.5,
          },
        }
      );
    }
    return style;
  }

  let map = null, ready = false, booted = false, usingOffline = false, eventsBound = false;
  let pilotPin = null, liveMarker = null, tip = null;
  let hoverCell = null, hoverAsset = null, hoverZone = null;
  const prev = { h: null, c: null, r: null };

  function wantOfflineStyle() {
    return !!(state.blackout || state.basemap === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false));
  }

  function interp(input, key) {
    const e = ['interpolate', ['linear'], input];
    STOPS[key].forEach((s, i) => e.push(s, RAMP[key][i]));
    return e;
  }

  function rect(lat, lon, dlat, dlon) {
    return [[[lon, lat], [lon + dlon, lat], [lon + dlon, lat + dlat], [lon, lat + dlat], [lon, lat]]];
  }
  function cellsGeo() {
    const C = D.cells, f = [];
    for (let i = 0; i < C.id.length; i++) {
      f.push({ type: 'Feature', id: i + 1, properties: { s: C.susc[i], lp: Math.log10(Math.max(1, C.pop[i])) },
        geometry: { type: 'Polygon', coordinates: rect(C.lat[i], C.lon[i], STEP, STEP) } });
    }
    return { type: 'FeatureCollection', features: f };
  }
  function centersGeo() {
    const C = D.cells, f = [];
    for (let i = 0; i < C.id.length; i++) {
      f.push({ type: 'Feature', id: i + 1, properties: {}, geometry: { type: 'Point', coordinates: [C.lon[i] + STEP / 2, C.lat[i] + STEP / 2] } });
    }
    return { type: 'FeatureCollection', features: f };
  }
  function pilotFrameGeo() {
    const i = M.PILOT_INDEX, C = D.cells;
    return { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { k: 'cell' }, geometry: { type: 'Polygon', coordinates: rect(C.lat[i], C.lon[i], STEP, STEP) } },
      { type: 'Feature', properties: { k: 'valley' }, geometry: { type: 'Polygon', coordinates: rect(pb[0], pb[1], pb[2] - pb[0], pb[3] - pb[1]) } },
    ] };
  }
  function zonesGeo() {
    return { type: 'FeatureCollection', features: D.zones.map((z, i) => ({ type: 'Feature', id: i + 1,
      properties: { zid: z.zone_id, s: z.susceptibility },
      geometry: { type: 'Polygon', coordinates: rect(z.lat_min, z.lon_min, z.lat_max - z.lat_min, z.lon_max - z.lon_min) } })) };
  }
  const isLine = a => a.lat2 !== '' && a.lat2 !== null && a.lat2 !== undefined;
  const linePath = a => a.path ? a.path.split(';').map(p => p.trim().split(/\s+/).map(Number)) : [[a.lon, a.lat], [a.lon2, a.lat2]];
  function assetsGeo() {
    return { type: 'FeatureCollection', features: D.assets.map((a, i) => ({ type: 'Feature', id: i + 1,
      properties: { aid: a.asset_id, name: a.name, kind: isLine(a) ? 'line' : 'point', type: a.type },
      geometry: isLine(a) ? { type: 'LineString', coordinates: linePath(a) } : { type: 'Point', coordinates: [a.lon, a.lat] } })) };
  }
  function compGeo() {
    const f = [];
    (D.compartments || []).forEach((c, i) => {
      if (!c.outline.length) return;
      f.push({ type: 'Feature', id: i + 1, properties: { name: c.name, cid: c.compartment_id }, geometry: { type: 'MultiLineString', coordinates: c.outline } });
    });
    return { type: 'FeatureCollection', features: f };
  }
  function compLabelGeo() {
    const f = [];
    (D.compartments || []).forEach(c => {
      if (!c.outline.length) return;
      const pts = c.outline.flat();
      const top = pts.reduce((m, p) => (p[1] > m[1] ? p : m), pts[0]);
      const lon = pts.filter(p => p[1] === top[1]).reduce((s, p) => s + p[0], 0) / pts.filter(p => p[1] === top[1]).length;
      f.push({ type: 'Feature', properties: { name: c.name }, geometry: { type: 'Point', coordinates: [lon, top[1]] } });
    });
    return { type: 'FeatureCollection', features: f };
  }
  function assetLabelsGeo() {
    return { type: 'FeatureCollection', features: D.assets.map((a, i) => {
      const [lat, lon] = M.midpoint(a);
      return { type: 'Feature', id: i + 1, properties: { name: shortName(a.name), kind: isLine(a) ? 'line' : 'point' }, geometry: { type: 'Point', coordinates: [lon, lat] } };
    }) };
  }
  const shortName = n => n.replace(/, segment (\d)/, ' $1').replace(/\s*\(\d+ catalog events\)/, '');
  const pointsGeo = (rows, idKey) => ({ type: 'FeatureCollection', features: rows.map((r, i) => ({ type: 'Feature', id: i + 1,
    properties: { rid: r[idKey], label: r[idKey] }, geometry: { type: 'Point', coordinates: [r.lon, r.lat] } })) });
  const ASSET_INDEX = Object.fromEntries(D.assets.map((a, i) => [a.asset_id, i + 1]));

  function glyph(kind, fill) {
    const s = 44, c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.lineWidth = 5; g.strokeStyle = '#ffffff'; g.fillStyle = fill; g.lineJoin = 'round';
    g.beginPath();
    if (kind === 'triangle') { g.moveTo(s / 2, 5); g.lineTo(s - 5, s - 7); g.lineTo(5, s - 7); g.closePath(); }
    else { g.rect(9, 9, s - 18, s - 18); }
    g.stroke(); g.fill();
    if (kind === 'square') { g.fillStyle = '#ffffff'; g.fillRect(s / 2 - 2.5, 14, 5, s - 28); }
    return g.getImageData(0, 0, s, s);
  }

  function switchToOffline(reason) {
    if (!map || usingOffline) return;
    usingOffline = true;
    ready = false;
    prev.h = prev.c = prev.r = null;
    if (state.is3d) state.is3d = false;
    if (reason) U.toast(reason);
    map.setStyle(downloadedEuropeStyle());
  }

  function init(container) {
    if (!window.maplibregl) { offline(container); return null; }
    usingOffline = wantOfflineStyle();
    map = new maplibregl.Map({
      container,
      style: usingOffline ? downloadedEuropeStyle() : STYLE,
      bounds: EU_BOUNDS,
      fitBoundsOptions: { padding: 24 },
      maxBounds: MAX_EUROPE_BOUNDS,
      minZoom: 2.6,
      maxPitch: 72,
      dragRotate: true,
      touchPitch: true,
      attributionControl: false,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 110 }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    tip = document.createElement('div');
    tip.className = 'map-tip';
    tip.setAttribute('role', 'tooltip');
    container.appendChild(tip);

    // If online vector style fails to load within 4.5 s (air-gapped blackout), fall back to bundled 1:50m Europe map
    let bootTimer = !usingOffline ? setTimeout(() => {
      if (!ready && !usingOffline) {
        U.set({ blackout: true, basemap: 'offline' }, { recompute: false });
        switchToOffline('No internet detected — switched to bundled 1:50m Europe map');
      }
    }, 4500) : null;

    map.on('style.load', () => {
      if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; }
      prev.h = prev.c = prev.r = null;
      addLayers();
      if (!eventsBound) { bindEvents(); eventsBound = true; }
      ready = true;
      if (!booted) {
        booted = true;
        if (state.level === 'europe') goEurope(false);
      }
      refresh(true);
      if (state.is3d && !usingOffline) map.setTerrain({ source: 'dem3d', exaggeration: 1.4 });
      document.dispatchEvent(new CustomEvent('lst:map-ready'));
    });
    map.on('error', e => {
      const msg = e && e.error ? (e.error.message || String(e.error)) : '';
      if (!ready && !usingOffline && /Failed to fetch|NetworkError|ERR_INTERNET|openfreemap/i.test(msg)) {
        U.set({ blackout: true, basemap: 'offline' }, { recompute: false });
        switchToOffline('Offline detected — using bundled 1:50m Europe map');
      } else if (msg && !/AbortError|aborted/i.test(msg)) {
        console.warn('[map]', msg);
      }
    });
    return map;
  }

  function offline(container) {
    container.classList.add('map-offline');
    container.innerHTML = '<div class="offline-card">' + U.icon('globe') + '<h3>Map renderer unavailable</h3><p>Forecasts, alerts, guardrails and tables continue locally.</p></div>';
  }

  function firstSymbolId() {
    const l = map.getStyle().layers.find(x => x.type === 'symbol');
    return l ? l.id : undefined;
  }

  function addLayers() {
    const styleObj = map.getStyle() || {};
    const hasGlyphs = !!styleObj.glyphs;
    const before = usingOffline
      ? (map.getLayer('eu-lakes-fill') ? 'eu-lakes-fill' : firstSymbolId())
      : (map.getLayer('waterway') ? 'waterway' : firstSymbolId());
    const labels = usingOffline
      ? (map.getLayer('eu-city-dots') ? 'eu-city-dots' : firstSymbolId())
      : firstSymbolId();

    if (!usingOffline) {
      map.addSource('sat', { type: 'raster', tiles: [S2], tileSize: 256, maxzoom: 15, attribution: S2_ATTR });
      map.addSource('dem', { type: 'raster-dem', tiles: [TERRARIUM], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: DEM_ATTR });
      map.addSource('dem3d', { type: 'raster-dem', tiles: [TERRARIUM], encoding: 'terrarium', tileSize: 256, maxzoom: 14 });
    }
    map.addSource('cells', { type: 'geojson', data: cellsGeo() });
    map.addSource('centers', { type: 'geojson', data: centersGeo() });
    map.addSource('pilot-frame', { type: 'geojson', data: pilotFrameGeo() });
    map.addSource('zones', { type: 'geojson', data: zonesGeo() });
    map.addSource('assets', { type: 'geojson', data: assetsGeo() });
    map.addSource('asset-labels', { type: 'geojson', data: assetLabelsGeo() });
    map.addSource('boreholes', { type: 'geojson', data: pointsGeo(D.boreholes, 'borehole_id') });
    map.addSource('landslides', { type: 'geojson', data: pointsGeo(D.landslides, 'event_id') });
    map.addSource('comp', { type: 'geojson', data: compGeo() });
    map.addSource('comp-labels', { type: 'geojson', data: compLabelGeo() });
    if (!map.hasImage('g-slide')) map.addImage('g-slide', glyph('triangle', '#8a3b12'), { pixelRatio: 2 });
    if (!map.hasImage('g-bh')) map.addImage('g-bh', glyph('square', '#1d4e5f'), { pixelRatio: 2 });

    if (!usingOffline) {
      const firstFill = map.getStyle().layers.find(x => x.type === 'fill');
      map.addLayer({ id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 150 } }, firstFill ? firstFill.id : before);
      map.addLayer({ id: 'hillshade', type: 'hillshade', source: 'dem', layout: { visibility: 'none' },
        paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#3b4a5c', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#55667a' } }, before);
    }

    map.addLayer({ id: 'cells-fill', type: 'fill', source: 'cells', paint: { 'fill-color': CLASS_COLOR, 'fill-opacity': 0.72, 'fill-antialias': false } }, before);
    map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', layout: { visibility: 'none' }, paint: { 'fill-color': '#fff', 'fill-opacity': 0.5, 'fill-antialias': false } }, before);
    if (!usingOffline && map.getLayer('water') && map.getLayer('waterway')) map.moveLayer('water', 'waterway');

    map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', layout: { visibility: 'none' }, minzoom: 9,
      paint: { 'line-color': '#ffffff', 'line-width': 0.6, 'line-opacity': 0.55 } }, labels);
    map.addLayer({ id: 'cells-hover', type: 'line', source: 'cells', filter: ['==', ['id'], -1], paint: { 'line-color': '#142033', 'line-width': 1.4 } }, labels);
    map.addLayer({ id: 'cells-sel', type: 'line', source: 'cells', filter: ['==', ['id'], -1], paint: { 'line-color': '#142033', 'line-width': 2.8 } }, labels);
    map.addLayer({ id: 'hot', type: 'circle', source: 'centers', layout: { visibility: 'none' },
      paint: {
        'circle-color': CLASS_COLOR,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['match', ['coalesce', ['feature-state', 'c'], 0], 2, 6, 1, 4.2, 0], 7, ['match', ['coalesce', ['feature-state', 'c'], 0], 2, 9, 1, 6.5, 0]],
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': ['match', ['coalesce', ['feature-state', 'c'], 0], 0, 0, 1.4],
      } }, labels);
    map.addLayer({ id: 'pilot-cell', type: 'line', source: 'pilot-frame', filter: ['==', ['get', 'k'], 'cell'],
      paint: { 'line-color': '#12355b', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.8, 8, 3], 'line-dasharray': [2, 1.2] } }, labels);
    map.addLayer({ id: 'pilot-valley', type: 'line', source: 'pilot-frame', filter: ['==', ['get', 'k'], 'valley'], minzoom: 6,
      paint: { 'line-color': '#12355b', 'line-width': 1.4, 'line-opacity': 0.75, 'line-dasharray': [3, 2] } }, labels);

    const vis = { visibility: 'none' };
    map.addLayer({ id: 'asset-sel-line', type: 'line', source: 'assets', filter: ['all', ['==', ['get', 'kind'], 'line'], ['==', ['id'], -1]],
      layout: Object.assign({ 'line-cap': 'round' }, vis), paint: { 'line-color': '#142033', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 10, 14, 18], 'line-opacity': 0.9 } });
    map.addLayer({ id: 'asset-casing', type: 'line', source: 'assets', filter: ['==', ['get', 'kind'], 'line'],
      layout: Object.assign({ 'line-cap': 'round', 'line-join': 'round' }, vis), paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 6.5, 14, 13] } });
    map.addLayer({ id: 'comp-line', type: 'line', source: 'comp', layout: Object.assign({ 'line-join': 'round' }, vis),
      paint: { 'line-color': '#5b2a86', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.6, 15, 3], 'line-dasharray': [2.2, 1.4], 'line-opacity': 0.9 } });
    map.addLayer({ id: 'asset-line', type: 'line', source: 'assets', filter: ['==', ['get', 'kind'], 'line'],
      layout: Object.assign({ 'line-cap': 'round', 'line-join': 'round' }, vis),
      paint: { 'line-color': CLASS_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3.8, 14, 8] } });
    map.addLayer({ id: 'asset-rail', type: 'line', source: 'assets', filter: ['==', ['get', 'type'], 'railway_segment'],
      layout: Object.assign({ 'line-join': 'round' }, vis),
      paint: { 'line-color': '#142033', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 15, 2.2], 'line-dasharray': [1, 1.6] } });
    if (hasGlyphs) {
      map.addLayer({ id: 'comp-label', type: 'symbol', source: 'comp-labels', minzoom: 12, layout: Object.assign({
        'text-field': ['get', 'name'], 'text-font': ['Noto Sans Italic'], 'text-size': 11.5, 'text-anchor': 'bottom', 'text-offset': [0, -0.3], 'text-max-width': 12,
      }, vis), paint: { 'text-color': '#5b2a86', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 } });
    }
    map.addLayer({ id: 'landslides', type: 'symbol', source: 'landslides',
      layout: Object.assign({ 'icon-image': 'g-slide', 'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.45, 12, 0.85, 14, 1.1], 'icon-allow-overlap': false }, vis) });
    map.addLayer({ id: 'boreholes', type: 'symbol', source: 'boreholes',
      layout: Object.assign({ 'icon-image': 'g-bh', 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 14, 1.1], 'icon-allow-overlap': true }, vis) });
    map.addLayer({ id: 'asset-point', type: 'circle', source: 'assets', filter: ['==', ['get', 'kind'], 'point'], layout: vis,
      paint: {
        'circle-color': CLASS_COLOR,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 5.5, 13, 11],
        'circle-stroke-color': ['case', ['boolean', ['feature-state', 'sel'], false], '#142033', '#ffffff'],
        'circle-stroke-width': ['case', ['boolean', ['feature-state', 'sel'], false], 4, 2.2],
      } });
    if (hasGlyphs) {
      map.addLayer({ id: 'asset-label', type: 'symbol', source: 'asset-labels', minzoom: 8.5, layout: Object.assign({
        'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10.5, 14, 13.5],
        'text-offset': ['case', ['==', ['get', 'kind'], 'point'], ['literal', [0, 1.35]], ['literal', [0, 1.1]]], 'text-anchor': 'top',
        'text-max-width': 10, 'text-padding': 4, 'symbol-sort-key': ['case', ['==', ['get', 'kind'], 'point'], 0, 1],
      }, vis), paint: { 'text-color': '#142033', 'text-halo-color': 'rgba(255,255,255,0.96)', 'text-halo-width': 1.8 } });
    }
  }

  function showTip(e, html) {
    tip.innerHTML = html;
    tip.style.display = 'block';
    const w = tip.offsetWidth, h = tip.offsetHeight, cw = map.getContainer().clientWidth;
    let x = e.point.x + 14, y = e.point.y + 14;
    if (x + w > cw - 8) x = e.point.x - w - 14;
    if (y + h > map.getContainer().clientHeight - 8) y = e.point.y - h - 14;
    tip.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }

  function cellTip(i) {
    const C = D.cells, sc = R.screen, c = U.CLS_BY_CODE[sc.cls[i]];
    if (U.isCitizen()) return '<b>' + U.esc(C.near[i]) + '</b><div>' + U.badge(c, { small: true }) + '</div>';
    const terrain = (C.terrain && C.terrain[i]) || 'natural_slope';
    const pred = M.predictOutcome(terrain, sc.rain[i], sc.ant14[i], sc.dry[i], sc.ft[i], sc.melt[i], [], state.P, C.lat[i]);
    const evN = (C.events && C.events[i]) || 0;
    return '<b>' + U.esc(C.near[i]) + '</b><span class="tip-id">' + C.id[i] + '</span>' +
      '<div class="tip-row">' + U.badge(c, { small: true }) + (pred ? ' <span class="tag">' + U.esc(pred.top_category_label) + '</span>' : '') + '</div>' +
      '<dl><dt>Hazard / Risk</dt><dd>' + sc.hazard[i].toFixed(2) + ' / ' + sc.risk[i].toFixed(2) + '</dd>' +
      '<dt>Rain 72 h / 14 d</dt><dd>' + U.fmt.mm(sc.rain[i]) + ' / ' + U.fmt.mm(sc.ant14[i]) + '</dd>' +
      '<dt>Terrain</dt><dd>' + U.esc(pred ? pred.terrain_label : terrain.replace(/_/g, ' ')) + '</dd>' +
      (pred ? '<dt>Rate vs baseline</dt><dd>' + pred.relative_risk.toFixed(1) + '×</dd>' : '') +
      '<dt>Catalog history</dt><dd>' + evN + ' event' + (evN === 1 ? '' : 's') + '</dd></dl>' +
      (i === M.PILOT_INDEX ? '<div class="tip-hint">' + U.esc(U.NAMES.pilot) + ' inside: click to open</div>' : '');
  }

  function bindEvents() {
    map.on('click', e => {
      if (state.pinMode) {
        if (LST.pages.map && LST.pages.map.inspectPoint) {
          LST.pages.map.inspectPoint(e.lngLat.lat, e.lngLat.lng);
        }
      }
    });
    map.on('mousemove', 'cells-fill', e => {
      if (state.level !== 'europe' || !e.features.length) return;
      const id = e.features[0].id;
      map.getCanvas().style.cursor = state.pinMode ? 'crosshair' : 'pointer';
      if (hoverCell !== id) { hoverCell = id; map.setFilter('cells-hover', ['==', ['id'], id]); }
      showTip(e, cellTip(id - 1));
    });
    map.on('mouseleave', 'cells-fill', () => {
      hoverCell = null; if (map.getLayer('cells-hover')) map.setFilter('cells-hover', ['==', ['id'], -1]);
      map.getCanvas().style.cursor = state.pinMode ? 'crosshair' : ''; hideTip();
    });
    map.on('click', 'cells-fill', e => {
      if (state.pinMode || state.level !== 'europe' || !e.features.length) return;
      const i = e.features[0].id - 1;
      if (i === M.PILOT_INDEX && state.selCell === i) { LST.app.goPilot(); return; }
      U.set({ selCell: i, livePoint: null }, { recompute: false });
    });

    const assetMove = e => {
      if (state.level !== 'pilot' || !e.features.length) return;
      const f = e.features[0];
      map.getCanvas().style.cursor = state.pinMode ? 'crosshair' : 'pointer';
      hoverAsset = f.properties.aid;
      const r = R.byId[hoverAsset], a = r.asset, c = U.shownClass(a.asset_id);
      const pred = r.prediction ? '<dt>Predicted</dt><dd>' + U.esc(r.prediction.top_category_label) + ' (' + U.esc(r.prediction.top_size_label) + ')</dd>' : '';
      showTip(e, '<b>' + U.esc(a.name) + '</b><div class="tip-row">' + U.badge(c, { small: true }) + '</div>' +
        (U.isCitizen() ? '<div class="tip-msg">' + U.esc(M.citizenMessage(a.type, c)) + '</div>'
          : '<dl><dt>Hazard</dt><dd>' + r.hazard.toFixed(2) + '</dd><dt>Risk</dt><dd>' + r.risk.toFixed(2) + '</dd>' + pred + '<dt>Confidence</dt><dd>' + U.fmt.pct(r.confidence) + '</dd></dl>'));
    };
    const assetLeave = () => { hoverAsset = null; map.getCanvas().style.cursor = state.pinMode ? 'crosshair' : ''; hideTip(); };
    const assetClick = e => { if (!state.pinMode && state.level === 'pilot' && e.features.length) U.set({ selAsset: e.features[0].properties.aid, livePoint: null }, { recompute: false }); };
    ['asset-line', 'asset-point'].forEach(id => {
      map.on('mousemove', id, assetMove); map.on('mouseleave', id, assetLeave); map.on('click', id, assetClick);
    });

    map.on('mousemove', 'zones-fill', e => {
      if (state.level !== 'pilot' || hoverAsset || !e.features.length || U.isCitizen()) return;
      const p = e.features[0].properties, z = R.zh[p.zid];
      hoverZone = p.zid;
      const mv = z.movement;
      showTip(e, '<b>Zone ' + p.zid + '</b><dl><dt>Ground</dt><dd>class ' + p.s + ' / 5</dd><dt>Hazard</dt><dd>' + z.hazard.toFixed(2) + '</dd><dt>Rain 72 h / 14 d</dt><dd>' + U.fmt.mm(z.rain) + ' / ' + U.fmt.mm(z.ant14 || 0) + '</dd><dt>Dry days</dt><dd>' + Math.round(z.dry) + '</dd>' +
        (mv ? '<dt>Movement</dt><dd>' + U.esc(mv.class_name) + ' (' + mv.hazard.toFixed(2) + ')</dd>' : '') + '</dl>' + (mv ? '<div class="tip-hint">' + U.esc(mv.name) + ': ' + U.esc(mv.reported) + ' on ' + mv.date + '</div>' : ''));
    });
    map.on('mouseleave', 'zones-fill', () => { hoverZone = null; if (!hoverAsset) hideTip(); });
    ['landslides', 'boreholes'].forEach(id => {
      map.on('mousemove', id, e => {
        if (state.level !== 'pilot' || !e.features.length) return;
        map.getCanvas().style.cursor = 'default';
        const rid = e.features[0].properties.rid;
        if (id === 'landslides') {
          const ev = D.landslides.find(x => x.event_id === rid);
          if (!ev) return;
          showTip(e, '<b>Past landslide ' + U.esc(rid) + '</b><div>' + U.esc(ev.kind) + (ev.date ? ', ' + U.fmt.date(ev.date) : '') + '</div>' +
            (ev.trigger ? '<div class="tip-hint">Cause: ' + U.esc(ev.trigger.replace(/_/g, ' ')) + (ev.setting ? ' · ' + U.esc(ev.setting.replace(/_/g, ' ')) : '') + '</div>' : ''));
        } else {
          const bh = D.boreholes.find(x => x.borehole_id === rid);
          if (!bh) return;
          showTip(e, '<b>Borehole ' + U.esc(rid) + '</b><div>' + U.esc(bh.soil.replace(/_/g, ' ')) + ', bedrock at ' + bh.depth_to_bedrock_m + ' m</div>');
        }
      });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; hideTip(); });
    });
    map.on('movestart', hideTip);
  }

  function cellPaint() {
    const m = state.colorBy;
    if (m === 'class') return [CLASS_COLOR, ['match', ['coalesce', ['feature-state', 'c'], 0], 2, 0.80, 1, 0.72, 0.28]];
    if (m === 'hazard') return [interp(['coalesce', ['feature-state', 'h'], 0], 'hazard'), 0.80];
    if (m === 'rain') return [interp(['coalesce', ['feature-state', 'r'], 0], 'rain'), 0.80];
    if (m === 'ground') return [interp(['get', 's'], 'ground'), 0.76];
    return [interp(['get', 'lp'], 'people'), 0.76];
  }
  function zonePaint() {
    const m = state.zoneColorBy;
    if (m === 'rain') return interp(['coalesce', ['feature-state', 'r'], 0], 'rain');
    if (m === 'ground') return interp(['get', 's'], 'ground');
    if (m === 'move') return interp(['coalesce', ['feature-state', 'm'], 0], 'hazard');
    return interp(['coalesce', ['feature-state', 'h'], 0], 'hazard');
  }

  function setVis(id, on) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  const BASE_FILLS = ['park', 'water', 'landcover_ice_shelf', 'landcover_glacier', 'landuse_residential', 'landcover_wood', 'building', 'aeroway-area', 'road_area_pier'];
  function applyBasemap() {
    if (usingOffline) return;
    const sat = state.basemap === 'satellite';
    setVis('sat', sat);
    setVis('hillshade', state.basemap === 'terrain' || (state.level === 'pilot' && !sat));
    BASE_FILLS.forEach(id => setVis(id, !sat));
    if (map.getLayer('background')) map.setPaintProperty('background', 'background-opacity', sat ? 0 : 1);
    if (map.getLayer('hillshade')) map.setPaintProperty('hillshade', 'hillshade-exaggeration', state.level === 'pilot' ? 0.6 : 0.42);
  }

  function applyCells() {
    const sc = R.screen, n = M.NC;
    const first = !prev.h;
    if (first) { prev.h = new Float64Array(n).fill(-1); prev.c = new Int8Array(n).fill(-1); prev.r = new Float64Array(n).fill(-1); }
    for (let i = 0; i < n; i++) {
      const h = sc.hazard[i], c = sc.cls[i], r = Math.round(sc.rain[i] * 10) / 10;
      if (h === prev.h[i] && c === prev.c[i] && r === prev.r[i]) continue;
      prev.h[i] = h; prev.c[i] = c; prev.r[i] = r;
      map.setFeatureState({ source: 'cells', id: i + 1 }, { h, c, r });
      map.setFeatureState({ source: 'centers', id: i + 1 }, { c });
    }
  }
  function applyPilot() {
    D.zones.forEach((z, i) => {
      const v = R.zh[z.zone_id];
      map.setFeatureState({ source: 'zones', id: i + 1 }, { h: v.hazard, r: v.rain, m: v.movement ? v.movement.hazard : 0 });
    });
    D.assets.forEach((a, i) => {
      map.setFeatureState({ source: 'assets', id: i + 1 }, { c: M.CODE[U.shownClass(a.asset_id)], sel: state.selAsset === a.asset_id });
    });
    const sel = state.selAsset ? ASSET_INDEX[state.selAsset] : -1;
    if (map.getLayer('asset-sel-line')) map.setFilter('asset-sel-line', ['all', ['==', ['get', 'kind'], 'line'], ['==', ['id'], sel]]);
  }

  function applyLevel() {
    const eu = state.level === 'europe';
    setVis('cells-fill', true);
    map.setPaintProperty('cells-fill', 'fill-opacity-transition', { duration: 350 });
    setVis('hot', eu && state.colorBy !== 'class');
    setVis('cells-hover', eu); setVis('cells-sel', eu);
    ['zones-fill', 'zones-line', 'asset-sel-line', 'asset-casing', 'asset-line', 'asset-rail', 'asset-point', 'asset-label', 'landslides', 'boreholes', 'comp-line', 'comp-label']
      .forEach(id => setVis(id, !eu));
    setVis('pilot-valley', true);
    if (!eu) {
      map.setPaintProperty('cells-fill', 'fill-opacity', 0);
      map.setPaintProperty('zones-fill', 'fill-color', zonePaint());
      const k = (!usingOffline && state.basemap === 'satellite') ? 0.85 : 1;
      map.setPaintProperty('zones-fill', 'fill-opacity', ['interpolate', ['linear'], ['zoom'], 8, 0.55 * k, 13, 0.38 * k, 15, 0.30 * k]);
    } else {
      const [color, opacity] = cellPaint();
      map.setPaintProperty('cells-fill', 'fill-color', color);
      map.setPaintProperty('cells-fill', 'fill-opacity', (!usingOffline && state.basemap === 'satellite' && typeof opacity === 'number') ? opacity * 0.85 : opacity);
    }
    if (map.getLayer('cells-sel')) map.setFilter('cells-sel', ['==', ['id'], state.selCell === null ? -1 : state.selCell + 1]);
    map.getCanvas().style.cursor = state.pinMode ? 'crosshair' : '';
    pin(eu);
    syncLiveMarker();
  }

  function syncLiveMarker() {
    const lp = state.livePoint;
    if (!lp) {
      if (liveMarker) { liveMarker.remove(); liveMarker = null; }
      return;
    }
    if (!liveMarker) {
      const el = document.createElement('div');
      el.className = 'live-pin';
      el.innerHTML = U.icon('pin');
      liveMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([lp.lon, lp.lat]).addTo(map);
    } else {
      liveMarker.setLngLat([lp.lon, lp.lat]);
    }
  }

  function pin(show) {
    if (!show) { if (pilotPin) { pilotPin.remove(); pilotPin = null; } return; }
    if (pilotPin) return;
    const i = M.PILOT_INDEX, el = document.createElement('button');
    el.type = 'button';
    el.className = 'pilot-pin';
    el.innerHTML = '<span class="pin-dot"></span>' + U.esc(U.NAMES.pilot) + U.icon('chevron');
    el.title = 'Open corridor triage for ' + U.NAMES.pilot;
    el.addEventListener('click', ev => { ev.stopPropagation(); LST.app.goPilot(); });
    pilotPin = new maplibregl.Marker({ element: el, anchor: 'left', offset: [6, 0] })
      .setLngLat([D.cells.lon[i] + STEP, D.cells.lat[i] + STEP / 2]).addTo(map);
  }

  function refresh() {
    if (!map) return;
    const wantOff = wantOfflineStyle();
    if (wantOff !== usingOffline) {
      usingOffline = wantOff;
      ready = false;
      prev.h = prev.c = prev.r = null;
      if (usingOffline && state.is3d) state.is3d = false;
      map.setStyle(usingOffline ? downloadedEuropeStyle() : STYLE);
      return;
    }
    if (!ready) return;
    applyCells();
    applyPilot();
    applyBasemap();
    applyLevel();
  }

  function goPilot(animate) {
    if (!map) return;
    map.fitBounds(PILOT_BOUNDS, { padding: 48, duration: animate === false ? 0 : 1800, pitch: (state.is3d && !usingOffline) ? 58 : 0, bearing: (state.is3d && !usingOffline) ? -18 : 0, essential: true });
  }
  function fitView(bounds, pad) {
    const [[w, s], [e, n]] = bounds, c = map.getContainer(), W = c.clientWidth, H = c.clientHeight;
    const center = [(w + e) / 2, (s + n) / 2], edge = [];
    for (let k = 0; k <= 6; k++) {
      const x = w + (e - w) * k / 6, y = s + (n - s) * k / 6;
      edge.push([x, s], [x, n], [w, y], [e, y]);
    }
    const saved = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
    let lo = 2.6, hi = 14;
    for (let it = 0; it < 16; it++) {
      const z = (lo + hi) / 2;
      map.jumpTo({ center, zoom: z, bearing: 0, pitch: 0 });
      const fits = edge.every(p => { const q = map.project(p); return q.x >= pad.left && q.x <= W - pad.right && q.y >= pad.top && q.y <= H - pad.bottom; });
      if (fits) lo = z; else hi = z;
    }
    map.jumpTo(saved);
    return { center, zoom: lo };
  }
  function euPad() {
    const h = map.getContainer().clientHeight;
    return { top: h > 560 ? 64 : 52, bottom: h > 560 ? 28 : 16, left: 20, right: 20 };
  }
  function goEurope(animate) {
    if (!map) return;
    if (state.is3d) set3d(false, true);
    const v = fitView(EU_BOUNDS, euPad());
    if (animate === false) map.jumpTo({ center: v.center, zoom: v.zoom, pitch: 0, bearing: 0 });
    else map.flyTo({ center: v.center, zoom: v.zoom, pitch: 0, bearing: 0, duration: 1500, essential: true });
  }
  function flyToCell(i) {
    if (!map) return;
    const C = D.cells;
    map.flyTo({ center: [C.lon[i] + STEP / 2, C.lat[i] + STEP / 2], zoom: Math.max(map.getZoom(), 5.4), duration: 950, essential: true });
  }
  function flyToAsset(id) {
    if (!map) return;
    const a = M.ASSET[id], [lat, lon] = M.midpoint(a);
    map.easeTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 12.2), duration: 750 });
  }
  function set3d(on, silent) {
    if (on && usingOffline) {
      U.toast('3D terrain requires online tiles — using bundled 1:50m Europe map offline');
      state.is3d = false;
      return;
    }
    state.is3d = on;
    if (!map) return;
    if (on) {
      map.setTerrain({ source: 'dem3d', exaggeration: 1.4 });
      if (!silent) map.easeTo({ pitch: 58, bearing: -18, duration: 1000 });
    } else {
      map.setTerrain(null);
      if (!silent) map.easeTo({ pitch: 0, bearing: 0, duration: 800 });
    }
  }
  function resize() { if (map) map.resize(); }

  LST.map = {
    init, refresh, goPilot, goEurope, flyToCell, flyToAsset, set3d, resize,
    RAMP, STOPS, IS_GLOBAL: false, isOffline: () => usingOffline, get: () => map, isReady: () => ready,
  };
})();
