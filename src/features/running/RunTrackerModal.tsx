import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';
import {
  Award,
  Check,
  CheckCircle2,
  Compass,
  Crosshair,
  Flag,
  History,
  LocateFixed,
  Pause,
  Play,
  RotateCcw,
  Route,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import { useApp } from '../../state/AppContext';
import { RunCourseMapCanvas } from './components/RunCourseMapCanvas';
import {
  CompletedRunRecord,
  LatLngPoint,
  MapPlaceLabel,
  MapProviderId,
  RealPlaceInfo,
  RunKmSplit,
  RunningCourse,
  computeElevationGainM,
  deleteCompletedRun,
  formatPacePerKm,
  formatRunDuration,
  haversineDistanceKm,
  reverseGeocodePosition,
  saveCompletedRun,
} from './runCourses';
import {
  KalmanLocationFilter,
  PlaceSearchSuggestion,
  TrackRecognitionStatus,
  analyzeTrackRecognition,
  discoverNearbyPlaceLabels,
  searchPlacesByQuery,
  snapTraceToMatchedTrack,
} from './trackRecognition';

interface RunTrackerModalProps {
  visible: boolean;
  courses: RunningCourse[];
  initialCourseId: string | null;
  initialPinAdjust?: boolean;
  anchorCenter: LatLngPoint | null;
  hasLiveGps: boolean;
  isManualPin?: boolean;
  mapProvider?: MapProviderId;
  placeInfo?: RealPlaceInfo | null;
  initialPlaceLabels?: MapPlaceLabel[];
  completedRuns: CompletedRunRecord[];
  onRunsUpdated: (runs: CompletedRunRecord[]) => void;
  onRequestLocation: () => Promise<LatLngPoint | null>;
  onConfirmManualPin?: (pt: LatLngPoint) => Promise<void> | void;
  onClose: () => void;
}

type ModalMode = 'explore' | 'adjust_pin' | 'running' | 'paused' | 'summary' | 'history';

export const RunTrackerModal: React.FC<RunTrackerModalProps> = ({
  visible,
  courses,
  initialCourseId,
  initialPinAdjust = false,
  anchorCenter,
  hasLiveGps,
  isManualPin = false,
  mapProvider = 'fallback',
  placeInfo,
  initialPlaceLabels = [],
  completedRuns,
  onRunsUpdated,
  onRequestLocation,
  onConfirmManualPin,
  onClose,
}) => {
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { userProfile, applyExternallyLoggedWorkout, addSimulatedSteps, triggerHaptic } = useApp();

  const [mode, setMode] = useState<ModalMode>(initialPinAdjust ? 'adjust_pin' : 'explore');
  const [pickedCourseId, setPickedCourseId] = useState<string | null>(initialCourseId);
  const [showRoutesDrawer, setShowRoutesDrawer] = useState<boolean>(false);
  const selectedCourseId = pickedCourseId || 'free_run';
  const [voiceCueEnabled, setVoiceCueEnabled] = useState<boolean>(true);
  const [liveTrace, setLiveTrace] = useState<LatLngPoint[]>([]);
  const [livePosition, setLivePosition] = useState<LatLngPoint | null>(null);
  const [draftPin, setDraftPin] = useState<LatLngPoint | null>(null);
  const [draftPlace, setDraftPlace] = useState<RealPlaceInfo | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<PlaceSearchSuggestion[]>([]);
  const [isSearchingPlace, setIsSearchingPlace] = useState<boolean>(false);
  const [focusRevision, setFocusRevision] = useState<number>(0);
  const [panExploreCenter, setPanExploreCenter] = useState<LatLngPoint | null>(null);
  const [extraPlaceLabels, setExtraPlaceLabels] = useState<MapPlaceLabel[]>([]);

  const currentPosition =
    mode === 'adjust_pin' && draftPin ? draftPin : livePosition || anchorCenter;

  // Dynamically load place labels for wherever the user pans in the full-screen map
  useEffect(() => {
    const target = panExploreCenter || currentPosition;
    if (!visible || !target) return;
    let cancelled = false;
    const tid = setTimeout(() => {
      discoverNearbyPlaceLabels(target)
        .then((labels) => {
          if (!cancelled && labels.length > 0) {
            setExtraPlaceLabels(labels);
          }
        })
        .catch(() => {});
    }, 380);
    return () => {
      cancelled = true;
      clearTimeout(tid);
    };
  }, [currentPosition, panExploreCenter, visible]);

  const activePlaceLabels = useMemo(() => {
    if (extraPlaceLabels.length === 0) return initialPlaceLabels;
    const map = new Map<string, MapPlaceLabel>();
    for (const lbl of initialPlaceLabels) map.set(lbl.id, lbl);
    for (const lbl of extraPlaceLabels) map.set(lbl.id, lbl);
    return Array.from(map.values());
  }, [extraPlaceLabels, initialPlaceLabels]);

  const [mountNowMs] = useState<number>(() => Date.now());
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [distanceKm, setDistanceKm] = useState<number>(0);
  const [elevationGainM, setElevationGainM] = useState<number>(0);
  const [maxSpeedKmh, setMaxSpeedKmh] = useState<number>(0);
  const [latestSpeedKmh, setLatestSpeedKmh] = useState<number>(0);
  const [splits, setSplits] = useState<RunKmSplit[]>([]);
  const [finishedRun, setFinishedRun] = useState<CompletedRunRecord | null>(null);
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string>('Ready');

  const timerRef = useRef<any>(null);
  const lastSplitKmRef = useRef<number>(0);
  const lastSplitSecRef = useRef<number>(0);
  const watchCleanupRef = useRef<(() => void) | null>(null);
  const elapsedSecRef = useRef<number>(0);
  const distanceKmRef = useRef<number>(0);
  const kalmanRef = useRef<KalmanLocationFilter | null>(null);
  const prevOpenRef = useRef<boolean>(false);

  useEffect(() => {
    elapsedSecRef.current = elapsedSec;
  }, [elapsedSec]);

  useEffect(() => {
    distanceKmRef.current = distanceKm;
  }, [distanceKm]);

  // Reset modal entry mode cleanly whenever opened
  useEffect(() => {
    const justOpened = visible && !prevOpenRef.current;
    prevOpenRef.current = visible;
    if (!justOpened) return;
    setTimeout(() => {
      if (initialPinAdjust) {
        setDraftPin(anchorCenter);
        setDraftPlace(placeInfo || null);
        setMode('adjust_pin');
      } else {
        setMode('explore');
      }
    }, 0);
  }, [anchorCenter, initialPinAdjust, placeInfo, visible]);

  // Debounced live address preview for draftPin during pin-adjustment
  useEffect(() => {
    if (mode !== 'adjust_pin' || !draftPin) return;
    let cancelled = false;
    const tid = setTimeout(() => {
      reverseGeocodePosition(draftPin)
        .then((info) => {
          if (!cancelled) setDraftPlace(info);
        })
        .catch(() => {});
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(tid);
    };
  }, [draftPin, mode]);

  // Debounced place search for manual Location Correction
  useEffect(() => {
    if (mode !== 'adjust_pin') return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setTimeout(() => {
        setSearchResults([]);
        setIsSearchingPlace(false);
      }, 0);
      return;
    }
    let cancelled = false;
    const tid = setTimeout(() => {
      setIsSearchingPlace(true);
      searchPlacesByQuery(q, draftPin || anchorCenter)
        .then((items) => {
          if (!cancelled) {
            setSearchResults(items);
            setIsSearchingPlace(false);
          }
        })
        .catch(() => {
          if (!cancelled) setIsSearchingPlace(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(tid);
    };
  }, [anchorCenter, draftPin, mode, searchQuery]);

  const activeCourse = useMemo(
    () =>
      selectedCourseId === 'free_run'
        ? null
        : courses.find((c) => c.id === selectedCourseId) || null,
    [courses, selectedCourseId]
  );

  const recognizedLocalTracks = useMemo(
    () =>
      courses.filter(
        (c) => c.recognizedKind === 'track' || c.recognizedKind === 'park_loop'
      ),
    [courses]
  );

  const recognitionStatus: TrackRecognitionStatus = useMemo(
    () => analyzeTrackRecognition(liveTrace, activeCourse, latestSpeedKmh),
    [activeCourse, latestSpeedKmh, liveTrace]
  );

  const userWeightKg = Number(userProfile.surveyAssessment?.currentWeightKg || 68);
  const liveCalories = Math.max(0, Math.round(distanceKm * userWeightKg * 1.036));
  const avgPaceSec = distanceKm >= 0.03 ? elapsedSec / distanceKm : 0;

  const stopAllWatchers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (watchCleanupRef.current) {
      try {
        watchCleanupRef.current();
      } catch {}
      watchCleanupRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAllWatchers();
    };
  }, [stopAllWatchers]);

  const pushPointToTrace = useCallback(
    (rawPt: LatLngPoint) => {
      if (!kalmanRef.current) {
        kalmanRef.current = new KalmanLocationFilter();
      }
      const filtered = kalmanRef.current.process(rawPt);
      if (!filtered.accepted) {
        // Update live indicator accuracy/position subtly only on very first point
        if (filtered.point.accuracyM && filtered.point.accuracyM < 60) {
          setLivePosition((prev) => prev || filtered.point);
        }
        return;
      }

      const pt = filtered.point;
      setLivePosition(pt);
      setLatestSpeedKmh(filtered.speedKmh);

      setLiveTrace((prev) => {
        if (prev.length === 0) {
          return [pt];
        }
        const prevPt = prev[prev.length - 1];
        const segKm = haversineDistanceKm(prevPt, pt);
        if (segKm < 0.002 || segKm > 0.35) {
          return prev;
        }
        if (filtered.speedKmh > 0.8 && filtered.speedKmh < 34) {
          setMaxSpeedKmh((m) =>
            Math.max(m, Math.round(filtered.speedKmh * 10) / 10)
          );
        }

        const nextDist = Math.round((distanceKmRef.current + segKm) * 1000) / 1000;
        distanceKmRef.current = nextDist;
        setDistanceKm(nextDist);

        if (
          pt.elevationM !== undefined &&
          prevPt.elevationM !== undefined &&
          pt.elevationM > prevPt.elevationM
        ) {
          setElevationGainM((g) => g + Math.round(pt.elevationM! - prevPt.elevationM!));
        }

        const fullKm = Math.floor(nextDist);
        if (fullKm > lastSplitKmRef.current && fullKm >= 1) {
          const splitSec = Math.max(60, elapsedSecRef.current - lastSplitSecRef.current);
          lastSplitKmRef.current = fullKm;
          lastSplitSecRef.current = elapsedSecRef.current;
          setSplits((sp) => [...sp, { km: fullKm, paceSec: splitSec }]);
          if (voiceCueEnabled) {
            try {
              const pMin = Math.floor(splitSec / 60);
              const pSec = Math.round(splitSec % 60);
              Speech.speak(
                `Kilometer ${fullKm} complete. Split pace ${pMin} minutes ${pSec} seconds.`,
                { rate: 1.0 }
              );
            } catch {}
          }
        }

        return [...prev, pt];
      });
    },
    [voiceCueEnabled]
  );

  const startWatchers = useCallback(async () => {
    stopAllWatchers();

    timerRef.current = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);

    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
      setGpsStatusMsg('GPS Kalman Lock');
      const wid = navigator.geolocation.watchPosition(
        (pos) => {
          const acc = Math.round(pos.coords.accuracy ?? 45);
          setGpsStatusMsg(acc <= 25 ? `GPS ±${acc}m` : `Tracking ±${acc}m`);
          pushPointToTrace({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            elevationM: pos.coords.altitude ?? anchorCenter?.elevationM ?? 200,
            accuracyM: pos.coords.accuracy ?? 45,
            timestampMs: pos.timestamp || Date.now(),
          });
        },
        () => {
          // Graceful coarse fallback only if high-accuracy stream temporarily drops
          setGpsStatusMsg('GPS weak · smoothing');
        },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
      );
      watchCleanupRef.current = () => navigator.geolocation.clearWatch(wid);
      return;
    }

    try {
      const Location = await import('expo-location');
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setGpsStatusMsg('Enable location permission');
        return;
      }
      setGpsStatusMsg('High-Accuracy GPS');
      const sub = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 1500,
          distanceInterval: 2,
        },
        (loc) => {
          const acc = Math.round(loc.coords.accuracy ?? 15);
          setGpsStatusMsg(`GPS ±${acc}m`);
          pushPointToTrace({
            lat: loc.coords.latitude,
            lng: loc.coords.longitude,
            elevationM: loc.coords.altitude ?? anchorCenter?.elevationM ?? 200,
            accuracyM: loc.coords.accuracy ?? 15,
            timestampMs: loc.timestamp || Date.now(),
          });
        }
      );
      watchCleanupRef.current = () => {
        try {
          sub.remove();
        } catch {}
      };
    } catch {
      setGpsStatusMsg('Location unavailable');
    }
  }, [anchorCenter, pushPointToTrace, stopAllWatchers]);

  const handleStartRun = async () => {
    triggerHaptic('impact');
    const seedPos = anchorCenter || (await onRequestLocation());
    if (!seedPos) {
      setGpsStatusMsg('Turn on location first');
      return;
    }
    kalmanRef.current = new KalmanLocationFilter();
    setElapsedSec(0);
    elapsedSecRef.current = 0;
    setDistanceKm(0);
    distanceKmRef.current = 0;
    setElevationGainM(0);
    setMaxSpeedKmh(0);
    setLatestSpeedKmh(0);
    setSplits([]);
    lastSplitKmRef.current = 0;
    lastSplitSecRef.current = 0;

    const firstPt: LatLngPoint = { ...seedPos, timestampMs: Date.now() };
    kalmanRef.current.process(firstPt);
    setLivePosition(firstPt);
    setLiveTrace([firstPt]);
    setFocusRevision((r) => r + 1);
    setShowRoutesDrawer(false);
    setMode('running');
    void startWatchers();
  };

  const handlePauseResume = () => {
    triggerHaptic('selection');
    if (mode === 'running') {
      stopAllWatchers();
      setMode('paused');
      setGpsStatusMsg('Paused');
    } else if (mode === 'paused') {
      setMode('running');
      void startWatchers();
    }
  };

  const handleFinishRun = async () => {
    stopAllWatchers();
    triggerHaptic('success');

    const snapshotTrace =
      liveTrace.length >= 2
        ? liveTrace
        : anchorCenter
        ? [anchorCenter]
        : [];
    const recognition = analyzeTrackRecognition(
      snapshotTrace,
      activeCourse,
      latestSpeedKmh
    );

    // Map-match noisy GPS polyline to real streets/footpaths when helpful
    const matched = await snapTraceToMatchedTrack(snapshotTrace);
    const finalCoords = matched.coordinates;

    const finalDist = Math.max(0.01, Math.round(distanceKm * 100) / 100);
    const finalDur = Math.max(5, elapsedSec);
    const finalCalories = Math.max(5, Math.round(finalDist * userWeightKg * 1.036));
    const estSteps = Math.round(finalDist * 1310);

    const record: CompletedRunRecord = {
      id: `run_${Date.now()}`,
      courseId: activeCourse?.id,
      courseName: activeCourse
        ? activeCourse.name
        : recognition.lapCount >= 2
        ? `Track · ${recognition.lapCount} Laps`
        : placeInfo?.pillLabel
        ? `${placeInfo.pillLabel} ${recognition.patternLabel}`
        : 'Outdoor Run',
      startedAtIso: new Date(mountNowMs - finalDur * 1000).toISOString(),
      durationSec: finalDur,
      distanceKm: finalDist,
      avgPaceSecPerKm: finalDist > 0 ? finalDur / finalDist : 0,
      caloriesBurned: finalCalories,
      elevationGainM: elevationGainM || computeElevationGainM(finalCoords),
      maxSpeedKmh:
        maxSpeedKmh || Math.round(((finalDist / (finalDur / 3600)) || 6) * 10) / 10,
      estimatedSteps: estSteps,
      recognizedTrackType: matched.matchedToRoad
        ? `${recognition.patternLabel} · Road Matched`
        : recognition.patternLabel,
      lapCount: recognition.lapCount,
      routeMatchPct: recognition.routeMatchPct ?? undefined,
      splits,
      coordinates: finalCoords,
    };

    setFinishedRun(record);
    const nextList = await saveCompletedRun(userProfile.id, record);
    onRunsUpdated(nextList);

    applyExternallyLoggedWorkout({
      exerciseName: record.courseName,
      durationMinutes: Math.max(1, Math.round(finalDur / 60)),
      caloriesBurned: finalCalories,
    });
    if (Platform.OS === 'web') {
      void addSimulatedSteps(estSteps);
    }

    setMode('summary');
  };

  const handleDiscardAndExplore = () => {
    stopAllWatchers();
    setLiveTrace([]);
    setLivePosition(null);
    setFinishedRun(null);
    setMode('explore');
  };

  const handleDeleteHistoryItem = async (runId: string) => {
    const next = await deleteCompletedRun(userProfile.id, runId);
    onRunsUpdated(next);
  };

  const enterPinAdjustMode = () => {
    setDraftPin(currentPosition || anchorCenter);
    setDraftPlace(placeInfo || null);
    setSearchQuery('');
    setSearchResults([]);
    setFocusRevision((r) => r + 1);
    setMode('adjust_pin');
  };

  const handleSavePinAdjustment = async () => {
    if (draftPin && onConfirmManualPin) {
      await onConfirmManualPin(draftPin);
    }
    setSearchQuery('');
    setSearchResults([]);
    setFocusRevision((r) => r + 1);
    setMode('explore');
  };

  const handleResetPinToGps = async () => {
    const fresh = await onRequestLocation();
    if (fresh) {
      setDraftPin(fresh);
    }
    setSearchQuery('');
    setSearchResults([]);
    setFocusRevision((r) => r + 1);
    setMode('explore');
  };

  const weeklyRunSummary = useMemo(() => {
    const weekAgoMs = mountNowMs - 7 * 86400000;
    const recent = completedRuns.filter(
      (r) => new Date(r.startedAtIso).getTime() >= weekAgoMs
    );
    const km = recent.reduce((sum, r) => sum + (r.distanceKm || 0), 0);
    return { count: recent.length, km: Math.round(km * 10) / 10 };
  }, [completedRuns, mountNowMs]);

  const liveBadgeText = useMemo(() => {
    if (mode === 'adjust_pin') return undefined;
    if (mode === 'running' || mode === 'paused') {
      const base = `${recognitionStatus.activityLabel} · ${gpsStatusMsg}`;
      const lapSuffix =
        recognitionStatus.lapCount > 0 ? ` · Lap ${recognitionStatus.lapCount}` : '';
      const routeSuffix =
        recognitionStatus.offRouteMeters !== null
          ? recognitionStatus.offRouteMeters <= 45
            ? ' · On Track'
            : ` · ${recognitionStatus.offRouteMeters}m off`
          : '';
      return `${base}${lapSuffix}${routeSuffix}`;
    }
    if (isManualPin) return 'Corrected Pin Active';
    if (hasLiveGps && anchorCenter?.accuracyM) {
      return `GPS ±${anchorCenter.accuracyM}m`;
    }
    return hasLiveGps ? 'Your Location' : undefined;
  }, [anchorCenter, gpsStatusMsg, hasLiveGps, isManualPin, mode, recognitionStatus]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.fullScreenRoot}>
        {/* Edge-to-Edge Full-Screen Map Canvas */}
        <RunCourseMapCanvas
          width={winWidth}
          height={winHeight}
          course={
            mode === 'summary' && finishedRun
              ? null
              : mode === 'adjust_pin'
              ? null
              : activeCourse
          }
          liveTrace={mode === 'summary' && finishedRun ? finishedRun.coordinates : liveTrace}
          currentPosition={currentPosition}
          nearbyTracks={mode === 'explore' ? recognizedLocalTracks : []}
          placeLabels={mode === 'history' ? [] : activePlaceLabels}
          maxLabels={16}
          gpsModeLabel={liveBadgeText}
          isTracking={mode === 'running'}
          interactiveControls={mode !== 'history'}
          showKmMarkers={Boolean(activeCourse)}
          showZoneHighlight={!activeCourse && mode !== 'adjust_pin'}
          pinAdjustMode={mode === 'adjust_pin'}
          focusRevision={focusRevision}
          controlsTopInset={Math.max(insets.top + 60, 68)}
          mapProvider={mapProvider}
          initialStyle="satellite"
          borderRadius={0}
          onPinCenterMove={(pt) => {
            setPanExploreCenter(pt);
            if (mode === 'adjust_pin') {
              setDraftPin(pt);
            }
          }}
          onTapCoordinate={
            mode === 'adjust_pin'
              ? (pt) => {
                  setPanExploreCenter(pt);
                  setDraftPin(pt);
                }
              : undefined
          }
          onPressRecenter={() => {
            setPanExploreCenter(null);
            void onRequestLocation().then((pt) => {
              if (pt && mode === 'adjust_pin') setDraftPin(pt);
            });
          }}
        />

        {/* Floating Top Translucent Header Bar */}
        <View style={[styles.topOverlayBar, { top: Math.max(insets.top + 8, 14) }]} pointerEvents="box-none">
          <View style={styles.topLeftPill}>
            <Pressable
              onPress={() => {
                if (mode === 'running' || mode === 'paused') {
                  handlePauseResume();
                } else if (mode === 'adjust_pin') {
                  setMode('explore');
                } else {
                  onClose();
                }
              }}
              hitSlop={8}
              style={styles.circleBtnDark}
            >
              <X size={17} color="#FFFFFF" />
            </Pressable>
            <Text style={styles.topBarTitle} numberOfLines={1}>
              {mode === 'adjust_pin'
                ? 'Correct Location'
                : mode === 'running'
                ? 'Live Run'
                : mode === 'paused'
                ? 'Paused'
                : mode === 'summary'
                ? 'Summary'
                : mode === 'history'
                ? 'Past Runs'
                : placeInfo?.pillLabel || 'Map'}
            </Text>
          </View>

          <View style={styles.topRightActions}>
            {mode === 'explore' ? (
              <>
                <Pressable
                  onPress={enterPinAdjustMode}
                  style={styles.circleBtnDark}
                  hitSlop={8}
                  accessibilityLabel="Adjust pin location"
                >
                  <Crosshair size={16} color="#A7F3D0" />
                </Pressable>
                <Pressable
                  onPress={() => setMode('history')}
                  style={styles.circleBtnDark}
                  hitSlop={8}
                >
                  <History size={16} color="#FFFFFF" />
                </Pressable>
              </>
            ) : mode === 'history' || mode === 'summary' ? (
              <Pressable
                onPress={handleDiscardAndExplore}
                style={styles.circleBtnDark}
                hitSlop={8}
              >
                <Compass size={16} color="#FFFFFF" />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Location Correction Search Box */}
        {mode === 'adjust_pin' ? (
          <View
            style={[
              styles.searchFloatingWrap,
              { top: Math.max(insets.top + 56, 62) },
            ]}
            pointerEvents="box-none"
          >
            <View style={styles.searchBarBox}>
              <Search size={15} color="#8FA096" />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search street, park, landmark..."
                placeholderTextColor="#7C8D84"
                style={styles.searchInput}
                autoCorrect={false}
              />
              {searchQuery.length > 0 ? (
                <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                  <X size={14} color="#8FA096" />
                </Pressable>
              ) : null}
            </View>

            {searchResults.length > 0 ? (
              <View style={styles.searchResultsCard}>
                {searchResults.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      setDraftPin(item.point);
                      setFocusRevision((r) => r + 1);
                      setSearchQuery(item.title);
                      setSearchResults([]);
                    }}
                    style={styles.searchResultRow}
                  >
                    <Text style={styles.searchResultTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.searchResultSub} numberOfLines={1}>
                      {item.subtitle}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : isSearchingPlace ? (
              <View style={styles.searchResultsCard}>
                <Text style={styles.searchLoadingText}>Searching places…</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Bottom Floating Dock (keeps full map visible behind) */}
        {mode === 'history' ? (
          <View style={[styles.historySheet, { paddingBottom: Math.max(insets.bottom + 12, 22) }]}>
            <View style={styles.weeklyStatCard}>
              <View>
                <Text style={styles.weeklyStatLabel}>7-Day Volume</Text>
                <Text style={styles.weeklyStatHero}>{weeklyRunSummary.km} km</Text>
              </View>
              <View>
                <Text style={styles.weeklyStatLabel}>Runs</Text>
                <Text style={styles.weeklyStatHero}>{weeklyRunSummary.count}</Text>
              </View>
            </View>

            <ScrollView style={{ maxHeight: Math.round(winHeight * 0.45) }} contentContainerStyle={{ gap: 8 }}>
              {completedRuns.map((r) => (
                <Pressable
                  key={r.id}
                  onPress={() => {
                    setFinishedRun(r);
                    if (r.coordinates[0]) setLivePosition(r.coordinates[0]);
                    setMode('summary');
                  }}
                  style={styles.historyCard}
                >
                  <View style={styles.historyTopRow}>
                    <Text style={styles.historyName} numberOfLines={1}>
                      {r.courseName}
                    </Text>
                    <Pressable onPress={() => void handleDeleteHistoryItem(r.id)} hitSlop={8}>
                      <Trash2 size={14} color="#71717A" />
                    </Pressable>
                  </View>
                  <Text style={styles.historyMeta}>
                    {r.distanceKm.toFixed(2)} km · {formatRunDuration(r.durationSec)} ·{' '}
                    {formatPacePerKm(r.avgPaceSecPerKm)} /km
                    {r.recognizedTrackType ? ` · ${r.recognizedTrackType}` : ''}
                  </Text>
                </Pressable>
              ))}

              {completedRuns.length === 0 ? (
                <View style={styles.emptyHistoryBox}>
                  <Square size={24} color="#71717A" />
                  <Text style={styles.emptyHistoryTitle}>No recorded runs yet</Text>
                </View>
              ) : null}
            </ScrollView>
          </View>
        ) : (
          <View
            style={[styles.floatingBottomDock, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}
            pointerEvents="box-none"
          >
            {mode === 'adjust_pin' ? (
              <View style={styles.exploreCard}>
                <View style={{ gap: 3 }}>
                  <Text style={styles.pinPreviewLabel}>CORRECTED PIN LOCATION</Text>
                  <Text style={styles.pinPreviewTitle} numberOfLines={1}>
                    {draftPlace?.street ||
                      (draftPin
                        ? `${draftPin.lat.toFixed(5)}, ${draftPin.lng.toFixed(5)}`
                        : 'Tap or drag map')}
                  </Text>
                  {draftPlace?.address ? (
                    <Text style={styles.pinPreviewSub} numberOfLines={1}>
                      {draftPlace.address}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.exploreActionsRow}>
                  <Pressable
                    onPress={() => void handleResetPinToGps()}
                    style={[styles.routeToggleBtn, { flex: 1, justifyContent: 'center' }]}
                  >
                    <LocateFixed size={15} color="#A7F3D0" />
                    <Text style={styles.routeToggleText}>Use Live GPS</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleSavePinAdjustment()}
                    style={[styles.primaryStartBtn, { flex: 1 }]}
                  >
                    <Check size={15} color="#111311" strokeWidth={2.5} />
                    <Text style={styles.primaryStartText}>Confirm Spot</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {mode === 'explore' ? (
              <View style={styles.exploreCard}>
                {showRoutesDrawer && courses.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.routesDrawerRow}
                  >
                    <Pressable
                      onPress={() => setPickedCourseId('free_run')}
                      style={[
                        styles.routeChip,
                        selectedCourseId === 'free_run' && styles.routeChipActive,
                      ]}
                    >
                      <Text style={styles.routeChipTitle}>Free Run</Text>
                    </Pressable>
                    {courses.map((c) => {
                      const active = selectedCourseId === c.id;
                      const isOsmTrack =
                        c.recognizedKind === 'track' || c.recognizedKind === 'park_loop';
                      return (
                        <Pressable
                          key={c.id}
                          onPress={() => setPickedCourseId(c.id)}
                          style={[
                            styles.routeChip,
                            isOsmTrack && styles.routeChipRecognized,
                            active && styles.routeChipActive,
                          ]}
                        >
                          <Text style={styles.routeChipTitle}>
                            {isOsmTrack ? '● ' : ''}
                            {c.shortLabel} · {c.distanceKm.toFixed(1)}k
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}

                {!currentPosition ? (
                  <Pressable
                    onPress={() => void onRequestLocation()}
                    style={styles.primaryStartBtn}
                  >
                    <LocateFixed size={16} color="#111311" />
                    <Text style={styles.primaryStartText}>Allow Location</Text>
                  </Pressable>
                ) : (
                  <View style={styles.exploreActionsRow}>
                    {courses.length > 0 ? (
                      <Pressable
                        onPress={() => setShowRoutesDrawer((v) => !v)}
                        style={styles.routeToggleBtn}
                      >
                        <Route size={15} color="#FFFFFF" />
                        <Text style={styles.routeToggleText}>
                          {activeCourse
                            ? activeCourse.shortLabel
                            : recognizedLocalTracks.length > 0
                            ? `${recognizedLocalTracks.length} Track${recognizedLocalTracks.length > 1 ? 's' : ''}`
                            : 'Routes'}
                        </Text>
                      </Pressable>
                    ) : null}

                    <Pressable
                      onPress={() => void handleStartRun()}
                      style={[styles.primaryStartBtn, { flex: 1 }]}
                    >
                      <Play size={15} color="#111311" fill="#111311" />
                      <Text style={styles.primaryStartText}>
                        Start {activeCourse ? activeCourse.shortLabel : 'Run'}
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ) : null}

            {mode === 'running' || mode === 'paused' ? (
              <View style={styles.exploreCard}>
                <View style={styles.liveHudRow}>
                  <View style={styles.liveHudItem}>
                    <Text style={styles.liveHudVal}>{formatRunDuration(elapsedSec)}</Text>
                    <Text style={styles.liveHudLbl}>Time</Text>
                  </View>
                  <View style={styles.liveHudItem}>
                    <Text style={styles.liveHudVal}>{distanceKm.toFixed(2)}</Text>
                    <Text style={styles.liveHudLbl}>km</Text>
                  </View>
                  <View style={styles.liveHudItem}>
                    <Text style={styles.liveHudVal}>{formatPacePerKm(avgPaceSec)}</Text>
                    <Text style={styles.liveHudLbl}>/km</Text>
                  </View>
                  <View style={styles.liveHudItem}>
                    <Text style={styles.liveHudVal}>{liveCalories}</Text>
                    <Text style={styles.liveHudLbl}>kcal</Text>
                  </View>
                </View>

                <View style={styles.liveMetaBar}>
                  <Text style={styles.liveMetaText}>
                    {recognitionStatus.patternLabel}
                    {recognitionStatus.lapCount > 0 ? ` · ${recognitionStatus.lapCount} lap` : ''}
                    {` · +${elevationGainM}m`}
                  </Text>
                  <Pressable onPress={() => setVoiceCueEnabled((v) => !v)}>
                    <Text style={styles.voiceToggleText}>
                      Audio: {voiceCueEnabled ? 'ON' : 'OFF'}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.exploreActionsRow}>
                  <Pressable
                    onPress={handlePauseResume}
                    style={[styles.routeToggleBtn, { flex: 1, justifyContent: 'center' }]}
                  >
                    {mode === 'running' ? (
                      <>
                        <Pause size={15} color="#FFFFFF" />
                        <Text style={styles.routeToggleText}>Pause</Text>
                      </>
                    ) : (
                      <>
                        <Play size={15} color="#7AE69E" fill="#7AE69E" />
                        <Text style={[styles.routeToggleText, { color: '#7AE69E' }]}>Resume</Text>
                      </>
                    )}
                  </Pressable>
                  <Pressable
                    onPress={() => void handleFinishRun()}
                    style={[styles.finishBtn, { flex: 1 }]}
                  >
                    <Flag size={15} color="#FFFFFF" />
                    <Text style={styles.finishBtnText}>Finish</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {mode === 'summary' && finishedRun ? (
              <View style={styles.exploreCard}>
                <View style={styles.summarySavedPill}>
                  <CheckCircle2 size={14} color="#7AE69E" />
                  <Text style={styles.summarySavedText} numberOfLines={1}>
                    {finishedRun.recognizedTrackType
                      ? `${finishedRun.recognizedTrackType} · `
                      : ''}
                    +{finishedRun.caloriesBurned} kcal · ~{finishedRun.estimatedSteps.toLocaleString()} steps
                  </Text>
                </View>

                <View style={styles.liveHudRow}>
                  <View style={styles.liveHudItem}>
                    <Text style={styles.liveHudVal}>{finishedRun.distanceKm.toFixed(2)}k</Text>
                    <Text style={styles.liveHudLbl}>Distance</Text>
                  </View>
                  <View style={styles.liveHudItem}>
                    <Text style={styles.liveHudVal}>
                      {formatRunDuration(finishedRun.durationSec)}
                    </Text>
                    <Text style={styles.liveHudLbl}>Time</Text>
                  </View>
                  <View style={styles.liveHudItem}>
                    <Text style={styles.liveHudVal}>
                      {formatPacePerKm(finishedRun.avgPaceSecPerKm)}
                    </Text>
                    <Text style={styles.liveHudLbl}>Pace</Text>
                  </View>
                </View>

                <View style={styles.exploreActionsRow}>
                  <Pressable
                    onPress={handleDiscardAndExplore}
                    style={[styles.routeToggleBtn, { flex: 1, justifyContent: 'center' }]}
                  >
                    <RotateCcw size={14} color="#FFFFFF" />
                    <Text style={styles.routeToggleText}>New Run</Text>
                  </Pressable>
                  <Pressable onPress={onClose} style={[styles.primaryStartBtn, { flex: 1 }]}>
                    <Award size={15} color="#111311" />
                    <Text style={styles.primaryStartText}>Done</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  fullScreenRoot: {
    flex: 1,
    backgroundColor: '#111311',
    position: 'relative',
  },
  topOverlayBar: {
    position: 'absolute',
    left: 14,
    right: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topLeftPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '68%',
    backgroundColor: 'rgba(13, 22, 17, 0.80)',
    borderRadius: 999,
    padding: 4,
    paddingRight: 14,
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.24)',
  },
  topBarTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  topRightActions: {
    flexDirection: 'row',
    gap: 8,
  },
  circleBtnDark: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(13, 22, 17, 0.80)',
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchFloatingWrap: {
    position: 'absolute',
    left: 14,
    right: 60,
    gap: 6,
  },
  searchBarBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(13, 22, 17, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.28)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13.5,
    color: '#FFFFFF',
    paddingVertical: 2,
  },
  searchResultsCard: {
    backgroundColor: 'rgba(13, 22, 17, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.22)',
    borderRadius: 14,
    overflow: 'hidden',
  },
  searchResultRow: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  searchResultTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  searchResultSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: '#8FA096',
    marginTop: 1,
  },
  searchLoadingText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12.5,
    color: '#8FA096',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  floatingBottomDock: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 0,
  },
  exploreCard: {
    backgroundColor: 'rgba(13, 22, 17, 0.92)',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(138, 178, 152, 0.22)',
    padding: 14,
    gap: 12,
  },
  pinPreviewLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10.5,
    letterSpacing: 0.9,
    color: '#7AE69E',
  },
  pinPreviewTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  pinPreviewSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    color: '#9CB0A4',
  },
  routesDrawerRow: {
    gap: 8,
  },
  routeChip: {
    backgroundColor: '#242925',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  routeChipRecognized: {
    borderColor: 'rgba(122, 230, 158, 0.42)',
  },
  routeChipActive: {
    backgroundColor: '#FF5E1A',
    borderColor: '#FF5E1A',
  },
  routeChipTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  exploreActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  routeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#242925',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  routeToggleText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  primaryStartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 18,
  },
  primaryStartText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 14,
    color: '#111311',
  },
  liveHudRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  liveHudItem: {
    flex: 1,
    alignItems: 'center',
  },
  liveHudVal: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 28,
    lineHeight: 30,
    color: '#FFFFFF',
  },
  liveHudLbl: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 2,
  },
  liveMetaBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    paddingTop: 8,
  },
  liveMetaText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11.5,
    color: '#D4D4D8',
  },
  voiceToggleText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#7AE69E',
  },
  finishBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#E11D48',
    borderRadius: 999,
    paddingVertical: 12,
  },
  finishBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  summarySavedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(122,230,158,0.12)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  summarySavedText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#A7F3D0',
    flex: 1,
  },
  historySheet: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 0,
    backgroundColor: 'rgba(19, 23, 20, 0.95)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  weeklyStatCard: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#242925',
    borderRadius: 14,
    paddingVertical: 10,
  },
  weeklyStatLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#9CA3AF',
    textAlign: 'center',
  },
  weeklyStatHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 26,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  historyCard: {
    backgroundColor: '#242925',
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  historyTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyName: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 19,
    color: '#FFFFFF',
    flex: 1,
  },
  historyMeta: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#A1A1AA',
  },
  emptyHistoryBox: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  emptyHistoryTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 20,
    color: '#A1A1AA',
  },
});
