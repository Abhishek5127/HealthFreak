'use dom';

import React, { useEffect, useRef } from 'react';
import {
  GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  type MapMouseEvent,
  getVersion as getMapLibreVersion,
  getWorkerUrl,
  setWorkerUrl,
} from 'maplibre-gl';

let workerSetupPromise: Promise<void> | null = null;
async function ensureMapLibreWorkerUrl(): Promise<void> {
  if (typeof window === 'undefined' || getWorkerUrl()) return;
  if (!workerSetupPromise) {
    workerSetupPromise = (async () => {
      const version = getMapLibreVersion();
      const cdnCandidates = [
        `https://cdn.jsdelivr.net/npm/maplibre-gl@${version}/dist/maplibre-gl-worker.mjs`,
        `https://unpkg.com/maplibre-gl@${version}/dist/maplibre-gl-worker.mjs`,
      ];
      for (const cdnUrl of cdnCandidates) {
        try {
          const res = await fetch(cdnUrl, { cache: 'force-cache' });
          if (res.ok) {
            const code = await res.text();
            const blobUrl = URL.createObjectURL(
              new Blob([code], { type: 'text/javascript' })
            );
            setWorkerUrl(blobUrl);
            return;
          }
        } catch {
          // Try next CDN mirror
        }
      }
      // Last-resort same-origin Blob shim avoids MapLibre Yl/Hl import.meta.url failure
      const shimBlobUrl = URL.createObjectURL(
        new Blob([`import ${JSON.stringify(cdnCandidates[0])};`], {
          type: 'text/javascript',
        })
      );
      setWorkerUrl(shimBlobUrl);
    })();
  }
  await workerSetupPromise;
}

export type VectorMapStyleMode = 'satellite' | 'streets' | 'dark';

export interface VectorPoint {
  lat: number;
  lng: number;
  elevationM?: number;
  accuracyM?: number;
}

export interface VectorTrackOverlay {
  id: string;
  coordinates: VectorPoint[];
}

export interface StravaVectorMapProps {
  dom?: import('expo/dom').DOMProps;
  width: number;
  height: number;
  borderRadius?: number;
  styleMode: VectorMapStyleMode;
  interactive: boolean;
  isTracking: boolean;
  showKmMarkers: boolean;
  showZoneHighlight: boolean;
  pinAdjustMode: boolean;
  focusRevision: number;
  zoomSeq: number;
  zoomDelta: number;
  recenterSeq: number;
  currentPosition: VectorPoint | null;
  courseCoords: VectorPoint[];
  courseDistanceKm: number;
  liveTrace: VectorPoint[];
  nearbyTracks: VectorTrackOverlay[];
  zonePolygon: VectorPoint[];
  zoneBeacons: VectorPoint[];
  onPressMap?: () => Promise<void> | void;
  onPinCenterMove?: (pt: VectorPoint) => Promise<void> | void;
  onTapCoordinate?: (pt: VectorPoint) => Promise<void> | void;
}

const LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const DARK_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';

let cachedLibertyStyle: Record<string, any> | null = null;
let cachedDarkStyle: Record<string, any> | null = null;

async function fetchCachedStyleJson(
  url: string,
  cacheKind: 'liberty' | 'dark'
): Promise<Record<string, any>> {
  if (cacheKind === 'liberty' && cachedLibertyStyle) {
    return JSON.parse(JSON.stringify(cachedLibertyStyle));
  }
  if (cacheKind === 'dark' && cachedDarkStyle) {
    return JSON.parse(JSON.stringify(cachedDarkStyle));
  }
  const res = await fetch(url);
  const json = await res.json();
  if (cacheKind === 'liberty') cachedLibertyStyle = json;
  if (cacheKind === 'dark') cachedDarkStyle = json;
  return JSON.parse(JSON.stringify(json));
}

function tuneStravaLibertyStyle(base: Record<string, any>): Record<string, any> {
  const style = JSON.parse(JSON.stringify(base));
  const layers: any[] = Array.isArray(style.layers) ? style.layers : [];
  for (const layer of layers) {
    if (layer.id === 'park' && layer.paint) {
      layer.paint['fill-color'] = '#cde6bd';
      layer.paint['fill-opacity'] = 0.85;
    }
    if (
      (layer.id === 'road_path_pedestrian' || layer.id === 'bridge_path_pedestrian') &&
      layer.paint
    ) {
      layer.paint['line-color'] = '#e88b5a';
    }
  }
  return style;
}

function buildHybridSatelliteStyle(liberty: Record<string, any>): Record<string, any> {
  const sources: Record<string, any> = {
    'esri-imagery': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 18,
    },
  };
  if (liberty.sources?.openmaptiles) {
    sources.openmaptiles = liberty.sources.openmaptiles;
  }

  const keepLayerIds = new Set([
    'park_outline',
    'waterway_river',
    'waterway_other',
    'road_path_pedestrian',
    'bridge_path_pedestrian',
    'road_service_track',
    'road_minor',
    'road_secondary_tertiary',
    'road_trunk_primary',
    'road_motorway',
  ]);

  const hybridLayers: any[] = [
    {
      id: 'esri-satellite-base',
      type: 'raster',
      source: 'esri-imagery',
      paint: {
        'raster-saturation': 0.08,
        'raster-contrast': 0.04,
      },
    },
  ];

  const srcLayers: any[] = Array.isArray(liberty.layers) ? liberty.layers : [];
  for (const rawLayer of srcLayers) {
    if (rawLayer.source !== 'openmaptiles') continue;
    const isSymbol = rawLayer.type === 'symbol';
    const isKeptLine = keepLayerIds.has(rawLayer.id);
    if (!isSymbol && !isKeptLine) continue;

    const layer = JSON.parse(JSON.stringify(rawLayer));
    if (layer.type === 'line' && layer.paint) {
      if (layer.id === 'park_outline') {
        layer.paint['line-color'] = 'rgba(122, 230, 158, 0.55)';
        layer.paint['line-width'] = 1.2;
      } else if (
        layer.id === 'road_path_pedestrian' ||
        layer.id === 'bridge_path_pedestrian'
      ) {
        layer.paint['line-color'] = 'rgba(255, 160, 110, 0.65)';
      } else if (layer.id?.includes('waterway')) {
        layer.paint['line-color'] = 'rgba(96, 165, 250, 0.45)';
      } else {
        layer.paint['line-color'] =
          layer.id === 'road_motorway' || layer.id === 'road_trunk_primary'
            ? 'rgba(253, 230, 138, 0.68)'
            : 'rgba(255, 255, 255, 0.42)';
      }
    }

    if (layer.type === 'symbol' && layer.paint) {
      layer.paint['text-color'] = '#FFFFFF';
      layer.paint['text-halo-color'] = 'rgba(8, 13, 10, 0.92)';
      layer.paint['text-halo-width'] = 1.6;
      layer.paint['text-halo-blur'] = 0.5;
    }

    hybridLayers.push(layer);
  }

  return {
    version: 8,
    sources,
    sprite: liberty.sprite,
    glyphs: liberty.glyphs,
    layers: hybridLayers,
  };
}

async function resolveStyleSpec(mode: VectorMapStyleMode): Promise<Record<string, any>> {
  if (mode === 'dark') {
    return fetchCachedStyleJson(DARK_STYLE_URL, 'dark');
  }
  const liberty = await fetchCachedStyleJson(LIBERTY_STYLE_URL, 'liberty');
  if (mode === 'streets') {
    return tuneStravaLibertyStyle(liberty);
  }
  return buildHybridSatelliteStyle(liberty);
}

const OVERLAY_SOURCE_IDS = [
  'hf-zone-poly-src',
  'hf-zone-beacons-src',
  'hf-nearby-src',
  'hf-course-src',
  'hf-km-src',
  'hf-live-src',
  'hf-runner-src',
] as const;

function makeCircleMetersPolygon(center: VectorPoint, radiusMeters: number): [number, number][] {
  const latDegPerM = 1 / 111132;
  const lngDegPerM = 1 / (Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)) * 111320);
  const ring: [number, number][] = [];
  const steps = 36;
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([
      center.lng + Math.cos(theta) * radiusMeters * lngDegPerM,
      center.lat + Math.sin(theta) * radiusMeters * latDegPerM,
    ]);
  }
  return ring;
}

function emptyFeatureCollection() {
  return { type: 'FeatureCollection' as const, features: [] as any[] };
}

function ensureOverlaySourcesAndLayers(map: MapLibreMap): void {
  for (const srcId of OVERLAY_SOURCE_IDS) {
    if (!map.getSource(srcId)) {
      map.addSource(srcId, { type: 'geojson', data: emptyFeatureCollection() });
    }
  }

  if (!map.getLayer('hf-zone-fill')) {
    map.addLayer({
      id: 'hf-zone-fill',
      type: 'fill',
      source: 'hf-zone-poly-src',
      paint: {
        'fill-color': '#4ADE80',
        'fill-opacity': 0.14,
      },
    });
  }
  if (!map.getLayer('hf-zone-outline')) {
    map.addLayer({
      id: 'hf-zone-outline',
      type: 'line',
      source: 'hf-zone-poly-src',
      paint: {
        'line-color': '#EAB308',
        'line-width': 1.8,
        'line-dasharray': [3, 2.5],
        'line-opacity': 0.92,
      },
    });
  }
  if (!map.getLayer('hf-zone-beacons-glow')) {
    map.addLayer({
      id: 'hf-zone-beacons-glow',
      type: 'circle',
      source: 'hf-zone-beacons-src',
      paint: {
        'circle-radius': 10,
        'circle-color': '#FB923C',
        'circle-opacity': 0.32,
        'circle-blur': 0.7,
      },
    });
  }
  if (!map.getLayer('hf-zone-beacons-core')) {
    map.addLayer({
      id: 'hf-zone-beacons-core',
      type: 'circle',
      source: 'hf-zone-beacons-src',
      paint: {
        'circle-radius': 3,
        'circle-color': '#FDE68A',
      },
    });
  }
  if (!map.getLayer('hf-nearby-lines')) {
    map.addLayer({
      id: 'hf-nearby-lines',
      type: 'line',
      source: 'hf-nearby-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#7AE69E',
        'line-width': 3,
        'line-dasharray': [3, 2.5],
        'line-opacity': 0.65,
      },
    });
  }
  if (!map.getLayer('hf-course-casing')) {
    map.addLayer({
      id: 'hf-course-casing',
      type: 'line',
      source: 'hf-course-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#FF715F',
        'line-width': 8,
        'line-opacity': 0.25,
      },
    });
  }
  if (!map.getLayer('hf-course-line')) {
    map.addLayer({
      id: 'hf-course-line',
      type: 'line',
      source: 'hf-course-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#FF5E1A',
        'line-width': 3.6,
        'line-opacity': 0.96,
      },
    });
  }
  if (!map.getLayer('hf-live-casing')) {
    map.addLayer({
      id: 'hf-live-casing',
      type: 'line',
      source: 'hf-live-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#34D399',
        'line-width': 10,
        'line-opacity': 0.35,
      },
    });
  }
  if (!map.getLayer('hf-live-line')) {
    map.addLayer({
      id: 'hf-live-line',
      type: 'line',
      source: 'hf-live-src',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#34D399',
        'line-width': 4.4,
      },
    });
  }
  if (!map.getLayer('hf-km-circle')) {
    map.addLayer({
      id: 'hf-km-circle',
      type: 'circle',
      source: 'hf-km-src',
      paint: {
        'circle-radius': 9,
        'circle-color': '#111815',
        'circle-stroke-width': 1.8,
        'circle-stroke-color': '#FF7A38',
      },
    });
  }
  if (!map.getLayer('hf-km-label')) {
    map.addLayer({
      id: 'hf-km-label',
      type: 'symbol',
      source: 'hf-km-src',
      layout: {
        'text-field': ['get', 'km'],
        'text-size': 10,
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': '#FFFFFF',
      },
    });
  }
  if (!map.getLayer('hf-accuracy-fill')) {
    map.addLayer({
      id: 'hf-accuracy-fill',
      type: 'fill',
      source: 'hf-runner-src',
      filter: ['==', ['get', 'kind'], 'accuracy'],
      paint: {
        'fill-color': '#38BDF8',
        'fill-opacity': 0.14,
      },
    });
  }
  if (!map.getLayer('hf-accuracy-stroke')) {
    map.addLayer({
      id: 'hf-accuracy-stroke',
      type: 'line',
      source: 'hf-runner-src',
      filter: ['==', ['get', 'kind'], 'accuracy'],
      paint: {
        'line-color': '#38BDF8',
        'line-width': 1.2,
        'line-opacity': 0.5,
      },
    });
  }
  if (!map.getLayer('hf-runner-halo')) {
    map.addLayer({
      id: 'hf-runner-halo',
      type: 'circle',
      source: 'hf-runner-src',
      filter: ['==', ['get', 'kind'], 'runner'],
      paint: {
        'circle-radius': 13,
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.28,
      },
    });
  }
  if (!map.getLayer('hf-runner-dot')) {
    map.addLayer({
      id: 'hf-runner-dot',
      type: 'circle',
      source: 'hf-runner-src',
      filter: ['==', ['get', 'kind'], 'runner'],
      paint: {
        'circle-radius': 6.5,
        'circle-color': ['get', 'color'],
        'circle-stroke-width': 2.2,
        'circle-stroke-color': '#FFFFFF',
      },
    });
  }
}

export default function StravaVectorMap(props: StravaVectorMapProps) {
  const {
    width,
    height,
    borderRadius = 18,
    styleMode,
    interactive,
    isTracking,
    pinAdjustMode,
    focusRevision,
    zoomSeq,
    zoomDelta,
    recenterSeq,
    currentPosition,
    courseCoords,
    liveTrace,
    onPressMap,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const loadedStyleModeRef = useRef<VectorMapStyleMode | null>(null);
  const styleReadyRef = useRef<boolean>(false);
  const lastFocusRevRef = useRef<number>(-1);
  const lastZoomSeqRef = useRef<number>(0);
  const lastRecenterSeqRef = useRef<number>(0);
  const hadInitialSeedRef = useRef<boolean>(false);
  const latestDataRef = useRef(props);

  const syncAllOverlaySources = (p: StravaVectorMapProps) => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    ensureOverlaySourcesAndLayers(map);

    const zonePolySrc = map.getSource('hf-zone-poly-src') as
      | GeoJSONSource
      | undefined;
    if (zonePolySrc) {
      if (
        p.showZoneHighlight &&
        !p.pinAdjustMode &&
        p.courseCoords.length === 0 &&
        p.zonePolygon.length >= 3
      ) {
        const ring = [
          ...p.zonePolygon.map((pt) => [pt.lng, pt.lat]),
          [p.zonePolygon[0].lng, p.zonePolygon[0].lat],
        ];
        zonePolySrc.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: { type: 'Polygon', coordinates: [ring] },
            },
          ],
        });
      } else {
        zonePolySrc.setData(emptyFeatureCollection());
      }
    }

    const beaconSrc = map.getSource('hf-zone-beacons-src') as
      | GeoJSONSource
      | undefined;
    if (beaconSrc) {
      if (p.showZoneHighlight && !p.pinAdjustMode && p.courseCoords.length === 0) {
        beaconSrc.setData({
          type: 'FeatureCollection',
          features: p.zoneBeacons.map((b) => ({
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: [b.lng, b.lat] },
          })),
        });
      } else {
        beaconSrc.setData(emptyFeatureCollection());
      }
    }

    const nearbySrc = map.getSource('hf-nearby-src') as
      | GeoJSONSource
      | undefined;
    if (nearbySrc) {
      if (p.courseCoords.length === 0 && !p.pinAdjustMode && p.nearbyTracks.length > 0) {
        nearbySrc.setData({
          type: 'FeatureCollection',
          features: p.nearbyTracks
            .filter((t) => t.coordinates.length >= 2)
            .map((t) => ({
              type: 'Feature',
              properties: { id: t.id },
              geometry: {
                type: 'LineString',
                coordinates: t.coordinates.map((pt) => [pt.lng, pt.lat]),
              },
            })),
        });
      } else {
        nearbySrc.setData(emptyFeatureCollection());
      }
    }

    const courseSrc = map.getSource('hf-course-src') as
      | GeoJSONSource
      | undefined;
    if (courseSrc) {
      if (p.courseCoords.length >= 2 && !p.pinAdjustMode) {
        courseSrc.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: p.courseCoords.map((pt) => [pt.lng, pt.lat]),
              },
            },
          ],
        });
      } else {
        courseSrc.setData(emptyFeatureCollection());
      }
    }

    const kmSrc = map.getSource('hf-km-src') as GeoJSONSource | undefined;
    if (kmSrc) {
      if (p.showKmMarkers && p.courseCoords.length >= 4 && p.courseDistanceKm >= 1.5) {
        const pins: any[] = [];
        const targetPins = Math.min(4, Math.floor(p.courseDistanceKm));
        for (let k = 1; k <= targetPins; k += 1) {
          const frac = k / p.courseDistanceKm;
          const idx = Math.min(
            p.courseCoords.length - 2,
            Math.max(1, Math.round(frac * (p.courseCoords.length - 1)))
          );
          pins.push({
            type: 'Feature',
            properties: { km: String(k) },
            geometry: {
              type: 'Point',
              coordinates: [p.courseCoords[idx].lng, p.courseCoords[idx].lat],
            },
          });
        }
        kmSrc.setData({ type: 'FeatureCollection', features: pins });
      } else {
        kmSrc.setData(emptyFeatureCollection());
      }
    }

    const liveSrc = map.getSource('hf-live-src') as GeoJSONSource | undefined;
    if (liveSrc) {
      if (p.liveTrace.length >= 2) {
        liveSrc.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: p.liveTrace.map((pt) => [pt.lng, pt.lat]),
              },
            },
          ],
        });
      } else {
        liveSrc.setData(emptyFeatureCollection());
      }
    }

    const runnerSrc = map.getSource('hf-runner-src') as
      | GeoJSONSource
      | undefined;
    if (runnerSrc) {
      const features: any[] = [];
      const runnerPt =
        p.currentPosition ||
        p.liveTrace[p.liveTrace.length - 1] ||
        p.courseCoords[0] ||
        null;
      if (runnerPt && !p.pinAdjustMode) {
        if (
          !p.showZoneHighlight &&
          !p.isTracking &&
          runnerPt.accuracyM &&
          runnerPt.accuracyM > 12
        ) {
          features.push({
            type: 'Feature',
            properties: { kind: 'accuracy' },
            geometry: {
              type: 'Polygon',
              coordinates: [
                makeCircleMetersPolygon(runnerPt, Math.min(350, runnerPt.accuracyM)),
              ],
            },
          });
        }
        features.push({
          type: 'Feature',
          properties: {
            kind: 'runner',
            color: p.isTracking ? '#34D399' : p.showZoneHighlight ? '#7AE69E' : '#38BDF8',
          },
          geometry: {
            type: 'Point',
            coordinates: [runnerPt.lng, runnerPt.lat],
          },
        });
      }
      runnerSrc.setData({ type: 'FeatureCollection', features });
    }
  };

  // Initialize MapLibre GL map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    const seed =
      latestDataRef.current.currentPosition ||
      latestDataRef.current.liveTrace[0] ||
      latestDataRef.current.courseCoords[0];

    const initialCenter: [number, number] = seed ? [seed.lng, seed.lat] : [77.209, 28.6139];
    const initialMode = latestDataRef.current.styleMode;

    void Promise.all([ensureMapLibreWorkerUrl(), resolveStyleSpec(initialMode)])
      .then(([, styleSpec]) => {
      if (cancelled || !containerRef.current) return;

      const map = new MapLibreMap({
        container: containerRef.current,
        style: styleSpec as any,
        center: initialCenter,
        zoom: seed ? 15.6 : 12,
        interactive: latestDataRef.current.interactive,
        attributionControl: false,
      });

      // Gentle Strava-smooth wheel zoom speed (eliminates jumpy mouse/trackpad zoom)
      map.scrollZoom.setWheelZoomRate(1 / 480);
      map.scrollZoom.setZoomRate(1 / 120);

      map.on('error', (evt) => {
        if (evt?.error) {
          console.warn('[StravaVectorMap] MapLibre error:', evt.error.message || evt.error);
        }
      });

      loadedStyleModeRef.current = initialMode;
      mapRef.current = map;

      map.on('load', () => {
        if (cancelled) return;
        styleReadyRef.current = true;
        syncAllOverlaySources(latestDataRef.current);

        // If user switched theme while initial style JSON was still fetching, apply it now
        const activeMode = latestDataRef.current.styleMode;
        if (activeMode !== loadedStyleModeRef.current) {
          void resolveStyleSpec(activeMode).then((nextSpec) => {
            if (cancelled || !mapRef.current) return;
            loadedStyleModeRef.current = activeMode;
            styleReadyRef.current = false;
            map.once('style.load', () => {
              if (cancelled) return;
              styleReadyRef.current = true;
              syncAllOverlaySources(latestDataRef.current);
            });
            map.setStyle(nextSpec as any, { diff: false });
          });
        }
        if (latestDataRef.current.courseCoords.length >= 2) {
          const bounds = new LngLatBounds();
          for (const c of latestDataRef.current.courseCoords) {
            bounds.extend([c.lng, c.lat]);
          }
          map.fitBounds(bounds, {
            padding: { top: 80, bottom: 130, left: 42, right: 42 },
            duration: 350,
            maxZoom: 16.5,
          });
        }
      });

      map.on('moveend', () => {
        if (!latestDataRef.current.interactive) return;
        const c = map.getCenter();
        void latestDataRef.current.onPinCenterMove?.({
          lat: c.lat,
          lng: c.lng,
          elevationM: latestDataRef.current.currentPosition?.elevationM ?? 200,
        });
      });

      map.on('click', (e: MapMouseEvent) => {
        const p = latestDataRef.current;
        if (!p.interactive && p.onPressMap) {
          void p.onPressMap();
          return;
        }
        if (p.pinAdjustMode && p.onTapCoordinate) {
          const clicked: VectorPoint = {
            lat: e.lngLat.lat,
            lng: e.lngLat.lng,
            elevationM: p.currentPosition?.elevationM ?? 200,
          };
          map.easeTo({ center: [clicked.lng, clicked.lat], duration: 240 });
          void p.onTapCoordinate(clicked);
        }
      });
    });

    return () => {
      cancelled = true;
      styleReadyRef.current = false;
      loadedStyleModeRef.current = null;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Resize MapLibre cleanly whenever card/window dimensions change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.resize();
  }, [width, height]);

  // Toggle interactivity dynamically
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (interactive) {
      map.dragPan.enable();
      map.scrollZoom.enable();
      map.touchZoomRotate.enable();
      map.doubleClickZoom.enable();
    } else {
      map.dragPan.disable();
      map.scrollZoom.disable();
      map.touchZoomRotate.disable();
      map.doubleClickZoom.disable();
    }
  }, [interactive]);

  // Switch between Satellite Hybrid, Strava Liberty Streets, and Dark Vector styles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadedStyleModeRef.current === styleMode) return;
    let cancelled = false;
    styleReadyRef.current = false;
    const cleanupStyleTimers: (() => void)[] = [];
    void resolveStyleSpec(styleMode).then((styleSpec) => {
      if (cancelled || !mapRef.current) return;
      loadedStyleModeRef.current = styleMode;
      const reattachOverlays = () => {
        if (cancelled) return;
        styleReadyRef.current = true;
        syncAllOverlaySources(latestDataRef.current);
      };
      map.once('style.load', reattachOverlays);
      map.setStyle(styleSpec as any, { diff: false });
      // Fallback check in case cached JSON style finishes parsing cleanly before listener tick
      const timerId = setTimeout(() => {
        if (!cancelled && !styleReadyRef.current && map.isStyleLoaded()) {
          reattachOverlays();
        }
      }, 250);
      cleanupStyleTimers.push(() => {
        clearTimeout(timerId);
        map.off('style.load', reattachOverlays);
      });
    });
    return () => {
      cancelled = true;
      for (const fn of cleanupStyleTimers) fn();
    };
  }, [styleMode]);

  // Keep latest props ref + GeoJSON layers synchronized after every render
  useEffect(() => {
    latestDataRef.current = props;
    syncAllOverlaySources(props);
  });

  // Camera tracking on GPS acquire, course pick, Search jump, or Recenter button
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const revChanged = lastFocusRevRef.current !== focusRevision;
    const recenterTriggered = lastRecenterSeqRef.current !== recenterSeq;
    lastFocusRevRef.current = focusRevision;
    lastRecenterSeqRef.current = recenterSeq;

    if (courseCoords.length >= 2 && !pinAdjustMode) {
      const bounds = new LngLatBounds();
      for (const c of courseCoords) bounds.extend([c.lng, c.lat]);
      map.fitBounds(bounds, {
        padding: { top: 82, bottom: 135, left: 42, right: 42 },
        duration: 420,
        maxZoom: 16.5,
      });
      return;
    }

    const focusPt =
      currentPosition || liveTrace[liveTrace.length - 1] || courseCoords[0] || null;
    if (!focusPt) return;

    if (!hadInitialSeedRef.current || revChanged || recenterTriggered || !interactive) {
      hadInitialSeedRef.current = true;
      map.easeTo({
        center: [focusPt.lng, focusPt.lat],
        zoom: 16,
        duration: recenterTriggered ? 320 : 250,
      });
      return;
    }

    if (isTracking && !map.isMoving()) {
      map.easeTo({
        center: [focusPt.lng, focusPt.lat],
        duration: 300,
      });
    }
  }, [
    courseCoords,
    currentPosition,
    focusRevision,
    interactive,
    isTracking,
    liveTrace,
    pinAdjustMode,
    recenterSeq,
  ]);

  // Smooth zoom button step
  useEffect(() => {
    const map = mapRef.current;
    if (!map || zoomSeq === lastZoomSeqRef.current) return;
    lastZoomSeqRef.current = zoomSeq;
    const cur = map.getZoom();
    const next = Math.max(4, Math.min(20, cur + zoomDelta));
    map.easeTo({ zoom: next, duration: 220 });
  }, [zoomDelta, zoomSeq]);

  return (
    <div
      style={{
        position: 'relative',
        width: `${width}px`,
        height: `${height}px`,
        borderRadius: `${borderRadius}px`,
        overflow: 'hidden',
        backgroundColor: styleMode === 'streets' ? '#EFECE6' : '#111815',
      }}
      onClick={() => {
        if (!interactive && onPressMap) {
          void onPressMap();
        }
      }}
    >
      <style>{`
        .maplibregl-map { font: 12px/1.3 -apple-system, BlinkMacSystemFont, sans-serif; overflow: hidden; position: relative; width: 100%; height: 100%; }
        .maplibregl-canvas-container, .maplibregl-canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; outline: none; }
        .maplibregl-ctrl-attrib, .maplibregl-ctrl-logo { display: none !important; }
      `}</style>
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: '100%',
        }}
      />
    </div>
  );
}
