import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line } from 'react-native-svg';
import { Layers, LocateFixed, Minus, Plus } from 'lucide-react-native';
import {
  LatLngPoint,
  MapPlaceLabel,
  MapProviderId,
  RunningCourse,
  buildZoneContourAndBeacons,
} from '../runCourses';
import { Typography } from '../../../theme/typography';
import StravaVectorMap from './StravaVectorMap.dom';

export type MapVisualStyle = 'dark' | 'streets' | 'satellite';

interface RunCourseMapCanvasProps {
  width: number;
  height: number;
  course?: RunningCourse | null;
  liveTrace?: LatLngPoint[];
  currentPosition?: LatLngPoint | null;
  gpsModeLabel?: string;
  isTracking?: boolean;
  interactiveControls?: boolean;
  showKmMarkers?: boolean;
  showZoneHighlight?: boolean;
  cleanSatellite?: boolean;
  pinAdjustMode?: boolean;
  nearbyTracks?: RunningCourse[];
  placeLabels?: MapPlaceLabel[];
  maxLabels?: number;
  avoidCenterKeepout?: boolean;
  focusRevision?: number;
  controlsTopInset?: number;
  mapProvider?: MapProviderId;
  initialStyle?: MapVisualStyle;
  borderRadius?: number;
  onPressMap?: () => void;
  onPressRecenter?: () => void;
  onPinCenterMove?: (pt: LatLngPoint) => void;
  onTapCoordinate?: (pt: LatLngPoint) => void;
}

const STYLE_CYCLE: MapVisualStyle[] = ['satellite', 'streets', 'dark'];

export const RunCourseMapCanvas: React.FC<RunCourseMapCanvasProps> = ({
  width,
  height,
  course,
  liveTrace = [],
  currentPosition,
  gpsModeLabel,
  isTracking = false,
  interactiveControls = true,
  showKmMarkers = true,
  showZoneHighlight = false,
  pinAdjustMode = false,
  nearbyTracks = [],
  focusRevision = 0,
  controlsTopInset = 10,
  initialStyle = 'satellite',
  borderRadius = 18,
  onPressMap,
  onPressRecenter,
  onPinCenterMove,
  onTapCoordinate,
}) => {
  const [mapStyle, setMapStyle] = useState<MapVisualStyle>(initialStyle);
  const [zoomCmd, setZoomCmd] = useState<{ seq: number; delta: number }>({
    seq: 0,
    delta: 0,
  });
  const [recenterSeq, setRecenterSeq] = useState<number>(0);

  const hasRenderableCoords = Boolean(
    currentPosition || liveTrace.length > 0 || (course?.coordinates?.length || 0) > 0
  );

  const zoneData = useMemo(() => {
    if (!showZoneHighlight || !currentPosition || (course?.coordinates?.length || 0) > 0 || pinAdjustMode) {
      return { polygon: [] as LatLngPoint[], beacons: [] as LatLngPoint[] };
    }
    return buildZoneContourAndBeacons(currentPosition);
  }, [course?.coordinates?.length, currentPosition, pinAdjustMode, showZoneHighlight]);

  const serializedCourseCoords = useMemo(
    () => (course?.coordinates || []).map((p) => ({ lat: p.lat, lng: p.lng })),
    [course?.coordinates]
  );

  const serializedLiveTrace = useMemo(
    () => liveTrace.map((p) => ({ lat: p.lat, lng: p.lng, accuracyM: p.accuracyM })),
    [liveTrace]
  );

  const serializedNearby = useMemo(
    () =>
      nearbyTracks.slice(0, 4).map((t) => ({
        id: t.id,
        coordinates: t.coordinates.map((p) => ({ lat: p.lat, lng: p.lng })),
      })),
    [nearbyTracks]
  );

  const serializedPos = useMemo(
    () =>
      currentPosition
        ? {
            lat: currentPosition.lat,
            lng: currentPosition.lng,
            elevationM: currentPosition.elevationM,
            accuracyM: currentPosition.accuracyM,
          }
        : null,
    [currentPosition]
  );

  const handleCycleStyle = () => {
    const idx = STYLE_CYCLE.indexOf(mapStyle);
    const next = STYLE_CYCLE[(idx + 1) % STYLE_CYCLE.length];
    setMapStyle(next);
  };

  const Container: any = onPressMap ? Pressable : View;

  return (
    <Container
      {...(onPressMap ? { onPress: onPressMap } : {})}
      style={[styles.container, { width, height, borderRadius }]}
    >
      {/* Interactive 60fps Strava-Grade MapLibre + OpenFreeMap Vector Layer */}
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents={interactiveControls ? 'auto' : 'none'}
      >
        {hasRenderableCoords ? (
          <StravaVectorMap
            dom={{
              scrollEnabled: false,
              style: { width, height, backgroundColor: '#111815' },
            }}
            width={width}
            height={height}
            borderRadius={borderRadius}
            styleMode={mapStyle}
            interactive={interactiveControls}
            isTracking={isTracking}
            showKmMarkers={showKmMarkers}
            showZoneHighlight={showZoneHighlight}
            pinAdjustMode={pinAdjustMode}
            focusRevision={focusRevision}
            zoomSeq={zoomCmd.seq}
            zoomDelta={zoomCmd.delta}
            recenterSeq={recenterSeq}
            currentPosition={serializedPos}
            courseCoords={serializedCourseCoords}
            courseDistanceKm={course?.distanceKm || 0}
            liveTrace={serializedLiveTrace}
            nearbyTracks={serializedNearby}
            zonePolygon={zoneData.polygon}
            zoneBeacons={zoneData.beacons}
            onPressMap={onPressMap}
            onPinCenterMove={onPinCenterMove}
            onTapCoordinate={onTapCoordinate}
          />
        ) : null}
      </View>

      {/* Center Target Crosshair Overlay in Pin Adjust Mode */}
      {pinAdjustMode ? (
        <Svg
          width={width}
          height={height}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <G>
            <Circle
              cx={width / 2}
              cy={height / 2}
              r={22}
              fill="rgba(122, 230, 158, 0.14)"
              stroke="#7AE69E"
              strokeWidth={1.6}
              strokeDasharray="4,3"
            />
            <Line
              x1={width / 2 - 28}
              y1={height / 2}
              x2={width / 2 - 9}
              y2={height / 2}
              stroke="#FFFFFF"
              strokeWidth={1.6}
            />
            <Line
              x1={width / 2 + 9}
              y1={height / 2}
              x2={width / 2 + 28}
              y2={height / 2}
              stroke="#FFFFFF"
              strokeWidth={1.6}
            />
            <Line
              x1={width / 2}
              y1={height / 2 - 28}
              x2={width / 2}
              y2={height / 2 - 9}
              stroke="#FFFFFF"
              strokeWidth={1.6}
            />
            <Line
              x1={width / 2}
              y1={height / 2 + 9}
              x2={width / 2}
              y2={height / 2 + 28}
              stroke="#FFFFFF"
              strokeWidth={1.6}
            />
            <Circle
              cx={width / 2}
              cy={height / 2}
              r={4.5}
              fill="#7AE69E"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          </G>
        </Svg>
      ) : null}

      {/* Top HUD Overlay */}
      <View
        style={[styles.hudTopRow, { top: controlsTopInset }]}
        pointerEvents="box-none"
      >
        <View style={styles.hudLeftCol} pointerEvents="box-none">
          {gpsModeLabel ? (
            <View style={styles.gpsBadge}>
              <View
                style={[
                  styles.gpsDot,
                  isTracking ? styles.gpsDotLive : styles.gpsDotReady,
                ]}
              />
              <Text style={styles.gpsBadgeText}>{gpsModeLabel}</Text>
            </View>
          ) : null}

          {interactiveControls && !pinAdjustMode ? (
            <View style={styles.themePillBar}>
              {(
                [
                  { id: 'satellite', label: 'Satellite' },
                  { id: 'streets', label: 'Streets' },
                  { id: 'dark', label: 'Dark' },
                ] as const
              ).map((t) => {
                const active = mapStyle === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      setMapStyle(t.id);
                    }}
                    style={[
                      styles.themeChip,
                      active && styles.themeChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.themeChipText,
                        active && styles.themeChipTextActive,
                      ]}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        {interactiveControls ? (
          <View style={styles.controlsCol}>
            {onPressRecenter ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  setRecenterSeq((s) => s + 1);
                  onPressRecenter();
                }}
                accessibilityLabel="Recenter map"
                style={({ pressed }) => [styles.mapCtrlBtn, pressed && { opacity: 0.78 }]}
                hitSlop={8}
              >
                <LocateFixed size={15} color="#E4E4E7" />
              </Pressable>
            ) : null}
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                setZoomCmd((c) => ({ seq: c.seq + 1, delta: 0.9 }));
              }}
              accessibilityLabel="Zoom in"
              style={({ pressed }) => [styles.mapCtrlBtn, pressed && { opacity: 0.78 }]}
              hitSlop={8}
            >
              <Plus size={16} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                setZoomCmd((c) => ({ seq: c.seq + 1, delta: -0.9 }));
              }}
              accessibilityLabel="Zoom out"
              style={({ pressed }) => [styles.mapCtrlBtn, pressed && { opacity: 0.78 }]}
              hitSlop={8}
            >
              <Minus size={16} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                handleCycleStyle();
              }}
              accessibilityLabel="Switch map style"
              style={({ pressed }) => [styles.mapStyleBtn, pressed && { opacity: 0.78 }]}
              hitSlop={8}
            >
              <Layers size={14} color={mapStyle === 'dark' ? '#E4E4E7' : '#FF7A38'} />
              <Text style={styles.mapStyleBtnLabel}>
                {mapStyle === 'satellite'
                  ? 'Sat'
                  : mapStyle === 'streets'
                  ? 'Map'
                  : 'Dark'}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Container>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#111815',
    position: 'relative',
  },
  hudTopRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  gpsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(11,17,14,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  gpsDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  gpsDotLive: {
    backgroundColor: '#34D399',
  },
  gpsDotReady: {
    backgroundColor: '#FF5E1A',
  },
  gpsBadgeText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#F4F4F5',
  },
  hudLeftCol: {
    alignItems: 'flex-start',
    gap: 7,
  },
  themePillBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(13,22,17,0.88)',
    borderRadius: 999,
    padding: 3,
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.28)',
    gap: 2,
  },
  themeChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  themeChipActive: {
    backgroundColor: '#FFFFFF',
  },
  themeChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#D4D4D8',
  },
  themeChipTextActive: {
    color: '#0D1611',
  },
  controlsCol: {
    gap: 7,
    alignItems: 'flex-end',
  },
  mapCtrlBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(13,22,17,0.88)',
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapStyleBtn: {
    minWidth: 36,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: 'rgba(13,22,17,0.88)',
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  mapStyleBtnLabel: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 9.5,
    color: '#E4E4E7',
  },
});
