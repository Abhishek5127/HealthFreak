import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowUpRight, Crosshair, Maximize2 } from 'lucide-react-native';
import { useApp } from '../../../state/AppContext';
import { isRunningCoursesEnabled } from '../../../config/featureFlags';
import { Colors } from '../../../theme/colors';
import {
  fetchNearbyRunningCourses,
  fetchRunningCoursesViewport,
  nearbyCourseToRunningCourse,
  type RunningCourseFeatureCollection,
} from '../runningCoursesApi';
import { Typography } from '../../../theme/typography';
import { Spacing } from '../../../theme/spacing';
import { SectionHeader } from '../../../components/common/SectionHeader';
import {
  CompletedRunRecord,
  LatLngPoint,
  MapPlaceLabel,
  MapProviderId,
  RealPlaceInfo,
  RunningCourse,
  buildAnchoredCourses,
  fetchMapProviderStatus,
  loadCompletedRuns,
  reverseGeocodePosition,
  snapCourseToRealRoads,
} from '../runCourses';
import {
  clearManualPin,
  discoverNearbyPlaceLabels,
  discoverNearbyTracks,
  fetchHighAccuracyPosition,
  loadManualPin,
  saveManualPin,
} from '../trackRecognition';
import { RunCourseMapCanvas } from './RunCourseMapCanvas';
import { RunTrackerModal } from '../RunTrackerModal';

const LAST_REAL_GPS_KEY = '@healthfreak_last_real_gps_v1';

export const HomeRunMapSection: React.FC = () => {
  const { width: winWidth } = useWindowDimensions();
  const { userProfile } = useApp();

  const [realPosition, setRealPosition] = useState<LatLngPoint | null>(null);
  const [hasLiveGps, setHasLiveGps] = useState<boolean>(false);
  const [isManualPin, setIsManualPin] = useState<boolean>(false);
  const [locationDenied, setLocationDenied] = useState<boolean>(false);
  const [placeInfo, setPlaceInfo] = useState<RealPlaceInfo | null>(null);
  const [mapProvider, setMapProvider] = useState<MapProviderId>('fallback');
  const [completedRuns, setCompletedRuns] = useState<CompletedRunRecord[]>([]);
  const [mountNowMs] = useState<number>(() => Date.now());
  const [trackerOpen, setTrackerOpen] = useState<boolean>(false);
  const [openInPinAdjust, setOpenInPinAdjust] = useState<boolean>(false);

  const cardWidth = Math.max(280, winWidth - Spacing.layout.screenPadding * 2);

  const persistRealLocation = useCallback((pt: LatLngPoint, manual: boolean = false) => {
    setRealPosition((prev) => {
      if (!manual && prev?.accuracyM && pt.accuracyM && pt.accuracyM > 140 && prev.accuracyM <= 45) {
        return prev;
      }
      return pt;
    });
    setHasLiveGps(!manual);
    setIsManualPin(manual);
    setLocationDenied(false);
    AsyncStorage.setItem(LAST_REAL_GPS_KEY, JSON.stringify(pt)).catch(() => {});
  }, []);

  const resolveCurrentLocation = useCallback(
    async (promptIfNeeded: boolean = true): Promise<LatLngPoint | null> => {
      const { point, denied } = await fetchHighAccuracyPosition(promptIfNeeded);
      if (point) {
        const manual = await loadManualPin();
        // Keep manual pin unless user cleared it or live GPS is precise (< 45m) and manual is empty
        if (!manual) {
          persistRealLocation(point, false);
          return point;
        }
        return { lat: manual.lat, lng: manual.lng, elevationM: manual.elevationM, accuracyM: 10 };
      }
      if (denied) {
        setLocationDenied(true);
      }
      return null;
    },
    [persistRealLocation]
  );

  const handleConfirmManualPin = useCallback(
    async (pt: LatLngPoint) => {
      const cleanPt: LatLngPoint = {
        lat: pt.lat,
        lng: pt.lng,
        elevationM: pt.elevationM ?? 200,
        accuracyM: 8,
      };
      await saveManualPin(cleanPt);
      setRealPosition(cleanPt);
      setIsManualPin(true);
      setHasLiveGps(false);
      setLocationDenied(false);
      AsyncStorage.setItem(LAST_REAL_GPS_KEY, JSON.stringify(cleanPt)).catch(() => {});
    },
    []
  );

  const handleResetToLiveGps = useCallback(async (): Promise<LatLngPoint | null> => {
    await clearManualPin();
    setIsManualPin(false);
    const { point, denied } = await fetchHighAccuracyPosition(true);
    if (point) {
      persistRealLocation(point, false);
      return point;
    }
    if (denied) {
      setLocationDenied(true);
    }
    return null;
  }, [persistRealLocation]);

  useEffect(() => {
    let cancelled = false;
    loadCompletedRuns(userProfile.id).then((runs) => {
      if (!cancelled) setCompletedRuns(runs);
    });

    loadManualPin()
      .then((manual) => {
        if (cancelled) return;
        if (manual) {
          setRealPosition({
            lat: manual.lat,
            lng: manual.lng,
            elevationM: manual.elevationM ?? 200,
            accuracyM: 8,
          });
          setIsManualPin(true);
          setHasLiveGps(false);
          setLocationDenied(false);
          return;
        }

        AsyncStorage.getItem(LAST_REAL_GPS_KEY)
          .then((raw) => {
            if (!raw || cancelled) return;
            const parsed = JSON.parse(raw);
            if (
              typeof parsed?.lat === 'number' &&
              typeof parsed?.lng === 'number' &&
              Number.isFinite(parsed.lat) &&
              Number.isFinite(parsed.lng)
            ) {
              setRealPosition((prev) => prev ?? parsed);
            }
          })
          .catch(() => {});

        fetchHighAccuracyPosition(true)
          .then(({ point, denied }) => {
            if (cancelled) return;
            if (point) {
              setRealPosition((prev) => {
                if (prev?.accuracyM && point.accuracyM && point.accuracyM > 140 && prev.accuracyM <= 45) {
                  return prev;
                }
                return point;
              });
              setHasLiveGps(true);
              setLocationDenied(false);
              AsyncStorage.setItem(LAST_REAL_GPS_KEY, JSON.stringify(point)).catch(() => {});
            } else if (denied) {
              setLocationDenied(true);
            }
          })
          .catch(() => {});
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [userProfile.id]);

  useEffect(() => {
    let cancelled = false;
    fetchMapProviderStatus()
      .then((status) => {
        if (!cancelled) {
          setMapProvider(status.provider);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Reverse-geocode real/corrected coordinates for pill, street, address
  useEffect(() => {
    if (!realPosition) return;
    let cancelled = false;
    reverseGeocodePosition(realPosition)
      .then((info) => {
        if (!cancelled && info) {
          setPlaceInfo(info);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mapProvider, realPosition]);

  // Track Recognition: discover real Overpass running tracks/parks + OSRM street routes around realPosition
  const runningCoursesEnabled = isRunningCoursesEnabled();
  const baseCourses = useMemo(
    () => (realPosition && !runningCoursesEnabled ? buildAnchoredCourses(realPosition) : []),
    [realPosition, runningCoursesEnabled]
  );
  const [discoveredTracks, setDiscoveredTracks] = useState<RunningCourse[]>([]);
  const [finderGeoJson, setFinderGeoJson] = useState<RunningCourseFeatureCollection | null>(null);
  const [finderNearbyCourses, setFinderNearbyCourses] = useState<RunningCourse[]>([]);
  const [placeLabels, setPlaceLabels] = useState<MapPlaceLabel[]>([]);
  const [snappedCoursesMap, setSnappedCoursesMap] = useState<Record<string, RunningCourse>>({});

  useEffect(() => {
    if (!realPosition) return;
    let cancelled = false;
    if (runningCoursesEnabled) {
      const dLat = 0.014;
      const dLng = 0.014 / Math.max(0.25, Math.cos((realPosition.lat * Math.PI) / 180));
      fetchRunningCoursesViewport({
        minLng: realPosition.lng - dLng,
        minLat: realPosition.lat - dLat,
        maxLng: realPosition.lng + dLng,
        maxLat: realPosition.lat + dLat,
        zoom: 14,
      })
        .then((fc) => {
          if (!cancelled) setFinderGeoJson(fc);
        })
        .catch(() => {});
      fetchNearbyRunningCourses({
        lat: realPosition.lat,
        lng: realPosition.lng,
        radiusM: 10000,
      })
        .then((rows) => {
          if (!cancelled) {
            setFinderNearbyCourses(rows.map(nearbyCourseToRunningCourse));
          }
        })
        .catch(() => {});
    } else {
      discoverNearbyTracks(realPosition)
        .then((tracks) => {
          if (!cancelled) setDiscoveredTracks(tracks);
        })
        .catch(() => {});
      discoverNearbyPlaceLabels(realPosition)
        .then((labels) => {
          if (!cancelled) setPlaceLabels(labels);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [mapProvider, realPosition, runningCoursesEnabled]);

  useEffect(() => {
    if (baseCourses.length === 0) return;
    let cancelled = false;
    Promise.all(baseCourses.map((c) => snapCourseToRealRoads(c))).then((resolved) => {
      if (cancelled) return;
      const next: Record<string, RunningCourse> = {};
      for (const rc of resolved) {
        next[rc.id] = rc;
      }
      setSnappedCoursesMap(next);
    });
    return () => {
      cancelled = true;
    };
  }, [baseCourses]);

  const courses = useMemo(() => {
    if (runningCoursesEnabled) {
      return finderNearbyCourses;
    }
    const roadCourses = baseCourses.map((c) => snappedCoursesMap[c.id] || c);
    return [...discoveredTracks, ...roadCourses];
  }, [baseCourses, discoveredTracks, finderNearbyCourses, runningCoursesEnabled, snappedCoursesMap]);

  const weeklyKm = useMemo(() => {
    const cutoff = mountNowMs - 7 * 86400 * 1000;
    const total = completedRuns
      .filter((r) => new Date(r.startedAtIso).getTime() >= cutoff)
      .reduce((acc, r) => acc + r.distanceKm, 0);
    return Math.round(total * 10) / 10;
  }, [completedRuns, mountNowMs]);

  const isCoarseAccuracy = Boolean(
    realPosition && !isManualPin && (realPosition.accuracyM ?? 999) > 120
  );

  const glassPillLabel = !realPosition
    ? locationDenied
      ? 'Allow Location'
      : 'Locating…'
    : placeInfo?.pillLabel || 'Your Spot';

  const heroTitle = !realPosition
    ? locationDenied
      ? 'Location Off · Enable GPS'
      : 'Locating · Real GPS'
    : placeInfo
    ? `${placeInfo.postalOrCode} · ${placeInfo.placeTitle}`
    : `${Math.abs(realPosition.lat).toFixed(2)}°${realPosition.lat >= 0 ? 'N' : 'S'} · Live Area`;

  const streetValue = placeInfo?.street
    ? placeInfo.street
    : realPosition
    ? `${realPosition.lat.toFixed(4)}, ${realPosition.lng.toFixed(4)}`
    : 'Location permission needed';

  const addressValue = placeInfo?.address
    ? isManualPin
      ? `${placeInfo.address} (Pinned)`
      : isCoarseAccuracy && realPosition?.accuracyM
      ? `${placeInfo.address} · ±${realPosition.accuracyM}m`
      : placeInfo.address
    : completedRuns.length > 0
    ? `${weeklyKm} km · ${completedRuns.length} run${completedRuns.length > 1 ? 's' : ''}`
    : hasLiveGps
    ? 'Live GPS ready'
    : 'Tap button below to explore';

  const openModal = (adjustMode: boolean) => {
    setOpenInPinAdjust(adjustMode);
    setTrackerOpen(true);
  };

  const handlePrimaryPress = () => {
    if (!realPosition) {
      void resolveCurrentLocation(true);
      return;
    }
    openModal(false);
  };

  return (
    <View style={styles.sectionWrap}>
      <SectionHeader
        title="Your Location"
        actionText="Full Screen"
        onActionPress={() => openModal(false)}
      />

      <View style={styles.cardOuterWrap}>
        <View style={styles.cardShell}>
          {/* Aerial Colorful Satellite Map */}
          <View style={styles.mapStage}>
            <RunCourseMapCanvas
              width={Math.max(240, cardWidth - 2)}
              height={244}
              course={null}
              currentPosition={realPosition}
              placeLabels={placeLabels}
              maxLabels={5}
              avoidCenterKeepout
              mapProvider={mapProvider}
              interactiveControls={false}
              showKmMarkers={false}
              showZoneHighlight={!runningCoursesEnabled}
              cleanSatellite
              runningCoursesEnabled={runningCoursesEnabled}
              runningCoursesGeoJson={finderGeoJson}
              initialStyle="satellite"
              borderRadius={0}
              onPressMap={handlePrimaryPress}
            />

            {/* Soft top vignette & deep forest bottom melt */}
            <LinearGradient
              pointerEvents="none"
              colors={[
                'rgba(13, 22, 17, 0.34)',
                'rgba(13, 22, 17, 0.0)',
                'rgba(13, 22, 17, 0.68)',
                '#0D1611',
              ]}
              locations={[0, 0.28, 0.72, 1]}
              style={styles.mapGradientOverlay}
            />

            {/* Subtle Top-Right Adjust Pin & Expand Circles */}
            <View style={styles.topRightRow} pointerEvents="box-none">
              {realPosition ? (
                <Pressable
                  onPress={() => openModal(true)}
                  hitSlop={8}
                  accessibilityLabel="Adjust pin location"
                  style={({ pressed }) => [styles.topCircleBtn, pressed && { opacity: 0.78 }]}
                >
                  <Crosshair
                    size={13}
                    color={isCoarseAccuracy ? '#FBBF24' : '#A7F3D0'}
                  />
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => openModal(false)}
                hitSlop={8}
                accessibilityLabel="Open full screen map"
                style={({ pressed }) => [styles.topCircleBtn, pressed && { opacity: 0.78 }]}
              >
                <Maximize2 size={13} color="#E2ECE6" />
              </Pressable>
            </View>

            {/* Centered Frosted Liquid-Glass Pill */}
            <View style={styles.glassCenterWrap} pointerEvents="box-none">
              <Pressable
                onPress={handlePrimaryPress}
                style={({ pressed }) => [styles.glassPillPress, pressed && { opacity: 0.88 }]}
              >
                <BlurView
                  intensity={28}
                  tint="dark"
                  blurMethod={Platform.OS === 'android' ? 'dimezisBlurViewSdk31Plus' : 'none'}
                  style={styles.glassPillBlur}
                >
                  <LinearGradient
                    pointerEvents="none"
                    colors={[
                      'rgba(255, 255, 255, 0.22)',
                      'rgba(255, 255, 255, 0.04)',
                      'rgba(11, 20, 15, 0.28)',
                    ]}
                    locations={[0, 0.45, 1]}
                    style={styles.glassSheen}
                  />
                  <Text style={styles.glassPillText} numberOfLines={1}>
                    {glassPillLabel}
                  </Text>
                </BlurView>
              </Pressable>
            </View>
          </View>

          {/* Bold Crisp Hero Line */}
          <Pressable onPress={handlePrimaryPress} style={styles.heroBand}>
            <Text style={styles.heroTitle} numberOfLines={1}>
              {heroTitle}
            </Text>
          </Pressable>

          {/* Minimal Dark-Moss Street & Address Footer */}
          <Pressable onPress={() => openModal(isCoarseAccuracy)} style={styles.footerBand}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>STREET</Text>
              <Text style={styles.infoValue} numberOfLines={1}>
                {streetValue}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>ADDRESS</Text>
              <Text style={styles.infoValue} numberOfLines={1}>
                {addressValue}
              </Text>
            </View>
          </Pressable>
        </View>

        {/* Bottom-Center Floating White Action Circle */}
        <Pressable
          onPress={handlePrimaryPress}
          hitSlop={10}
          accessibilityLabel="Open full screen map"
          style={({ pressed }) => [styles.bottomWhiteCircle, pressed && { transform: [{ scale: 0.94 }] }]}
        >
          <ArrowUpRight size={19} color="#0D1611" strokeWidth={2.4} />
        </Pressable>
      </View>

      <RunTrackerModal
        visible={trackerOpen}
        courses={courses}
        initialCourseId={null}
        initialPinAdjust={openInPinAdjust}
        anchorCenter={realPosition}
        hasLiveGps={hasLiveGps}
        isManualPin={isManualPin}
        mapProvider={mapProvider}
        placeInfo={placeInfo}
        initialPlaceLabels={placeLabels}
        completedRuns={completedRuns}
        onRunsUpdated={setCompletedRuns}
        onRequestLocation={handleResetToLiveGps}
        onConfirmManualPin={handleConfirmManualPin}
        onClose={() => {
          setOpenInPinAdjust(false);
          setTrackerOpen(false);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  sectionWrap: {
    marginBottom: 32,
  },
  cardOuterWrap: {
    position: 'relative',
  },
  cardShell: {
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#0D1611',
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.16)',
  },
  mapStage: {
    height: 244,
    position: 'relative',
    backgroundColor: '#0D1611',
  },
  mapGradientOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  topRightRow: {
    position: 'absolute',
    top: 14,
    right: 14,
    flexDirection: 'row',
    gap: 8,
  },
  topCircleBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(13, 22, 17, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassCenterWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 18,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassPillPress: {
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.36)',
    maxWidth: '72%',
  },
  glassPillBlur: {
    paddingHorizontal: 22,
    paddingVertical: 10,
    backgroundColor: 'rgba(16, 26, 20, 0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  glassSheen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  glassPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 15,
    color: '#FFFFFF',
    letterSpacing: -0.1,
  },
  heroBand: {
    backgroundColor: '#0D1611',
    paddingHorizontal: 22,
    paddingTop: 2,
    paddingBottom: 16,
  },
  heroTitle: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 22,
    lineHeight: 28,
    color: '#FFFFFF',
    letterSpacing: -0.45,
  },
  footerBand: {
    backgroundColor: '#1B2821',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
    paddingHorizontal: 22,
    paddingTop: 15,
    paddingBottom: 34,
    gap: 11,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  infoLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    letterSpacing: 0.9,
    color: '#8FA096',
  },
  infoValue: {
    flex: 1,
    textAlign: 'right',
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 13.5,
    color: '#E7EFEA',
  },
  bottomWhiteCircle: {
    position: 'absolute',
    bottom: -22,
    alignSelf: 'center',
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFFFFF',
    borderWidth: 3.5,
    borderColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
