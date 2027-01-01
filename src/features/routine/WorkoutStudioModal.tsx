import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import {
  Bookmark,
  Check,
  Dumbbell,
  Flame,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import {
  ExerciseListMediaItem,
  SavedWorkoutBookmark,
  SavedWorkoutExercisePayload,
  addExerciseToRoutineWorkoutApi,
  applySavedWorkoutApi,
  deleteSavedWorkoutApi,
  getCachedExerciseImageSource,
  getSavedWorkoutsApi,
  removeExerciseFromRoutineWorkoutApi,
  saveWorkoutBookmarkApi,
  searchExercises,
} from '../../services/exerciseMediaService';
import { RoutineTodayWorkout } from './routineWorkoutData';
import { routineSyncClient } from '../../services/routineSyncClient';
import { WorkoutActivityData } from '../../types';

type ExerciseCatalogItem = ExerciseListMediaItem & {
  body_part?: string;
  default_sets?: number | null;
  default_reps?: number | null;
  default_duration_sec?: number | null;
  rest_sec?: number;
  instructions_en?: string;
};

export type WorkoutStudioInitialTab = 'find' | 'current' | 'saved';

interface Props {
  visible: boolean;
  initialTab?: WorkoutStudioInitialTab;
  targetDateIso: string;
  targetDateLabel: string;
  isPastDate: boolean;
  currentWorkout: RoutineTodayWorkout;
  onWorkoutMutated?: (payload: {
    dailyPlanRow?: any;
    workoutActivity?: WorkoutActivityData;
  }) => void;
  onClose: () => void;
}

const MUSCLE_FILTERS: { key: string; label: string; apiValue?: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'chest', label: 'Chest', apiValue: 'chest' },
  { key: 'back', label: 'Back', apiValue: 'back' },
  { key: 'arms', label: 'Arms', apiValue: 'biceps' },
  { key: 'shoulders', label: 'Shoulders', apiValue: 'shoulders' },
  { key: 'legs', label: 'Legs', apiValue: 'quadriceps' },
  { key: 'core', label: 'Core', apiValue: 'abs' },
  { key: 'cardio', label: 'Cardio', apiValue: 'cardiovascular' },
];

function buildOverrideFromRoutineWorkout(w: RoutineTodayWorkout): any {
  const estCalories = Math.max(90, Math.round((w.durationMin || 25) * 6.5));
  return {
    id: w.workoutActivityId || w.workoutSignature || `wko_${Date.now()}`,
    planName: w.planName || 'Custom Routine',
    primaryFocus: w.primaryFocus || 'Targeted Session',
    location: w.locationLabel || 'home',
    durationMin: w.durationMin || 25,
    estimatedCalories: estCalories,
    exercises: (w.exercises || []).map((ex) => ({
      exerciseId: ex.id,
      sourceId: ex.sourceId || ex.exerciseKey,
      name: ex.name,
      targetMuscle: ex.targetMuscle,
      muscle_group: ex.targetMuscle,
      sets: ex.sets,
      reps: ex.reps,
      durationSeconds: ex.durationSeconds ?? null,
      restSeconds: ex.restSeconds,
      instructions: ex.instructions,
      thumbPath: '',
    })),
    updatedAt: new Date().toISOString(),
  };
}

export const WorkoutStudioModal: React.FC<Props> = (props) => {
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      {props.visible ? <WorkoutStudioSheet {...props} /> : null}
    </Modal>
  );
};

const WorkoutStudioSheet: React.FC<Props> = ({
  initialTab = 'find',
  targetDateIso,
  targetDateLabel,
  isPastDate,
  currentWorkout,
  onWorkoutMutated,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<WorkoutStudioInitialTab>(initialTab);
  const [query, setQuery] = useState<string>('');
  const [muscleFilter, setMuscleFilter] = useState<string>('all');
  const [catalogResults, setCatalogResults] = useState<ExerciseCatalogItem[]>([]);
  const [searching, setSearching] = useState<boolean>(false);
  const [savedWorkouts, setSavedWorkouts] = useState<SavedWorkoutBookmark[]>([]);
  const [loadingSaved, setLoadingSaved] = useState<boolean>(initialTab === 'saved');
  const [saveTitle, setSaveTitle] = useState<string>(
    currentWorkout?.planName || 'My Custom Workout'
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{ text: string; tone: 'ok' | 'err' } | null>(
    null
  );

  const runSearch = useCallback(
    async (qText: string, filterKey: string) => {
      setSearching(true);
      try {
        const filterMeta = MUSCLE_FILTERS.find((m) => m.key === filterKey);
        const res = await searchExercises({
          query: qText.trim() || undefined,
          filters: filterMeta?.apiValue ? { target: filterMeta.apiValue } : undefined,
          limit: 28,
        });
        const items = Array.isArray(res?.items)
          ? res.items
          : Array.isArray(res?.exercises)
          ? res.exercises
          : [];
        setCatalogResults(items);
      } catch {
        setCatalogResults([]);
      } finally {
        setSearching(false);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    if (activeTab === 'find') {
      const timer = setTimeout(() => {
        if (!cancelled) {
          void runSearch(query, muscleFilter);
        }
      }, 180);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
    if (activeTab === 'saved') {
      getSavedWorkoutsApi()
        .then((items) => {
          if (!cancelled) {
            setSavedWorkouts(items);
            setLoadingSaved(false);
          }
        })
        .catch(() => {
          if (!cancelled) setLoadingSaved(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [activeTab, query, muscleFilter, runSearch]);

  const existingNamesSet = useMemo(() => {
    const s = new Set<string>();
    for (const ex of currentWorkout?.exercises || []) {
      s.add(ex.name.toLowerCase().trim());
      if (ex.sourceId) s.add(String(ex.sourceId).toLowerCase().trim());
    }
    return s;
  }, [currentWorkout?.exercises]);

  const handleAddExercise = async (item: ExerciseCatalogItem) => {
    if (isPastDate) {
      setStatusBanner({ text: 'Past workout plans cannot be altered.', tone: 'err' });
      return;
    }
    const opKey = `add_${item.id || item.source_id}`;
    setBusyKey(opKey);
    setStatusBanner(null);
    const existingOverride = buildOverrideFromRoutineWorkout(currentWorkout);
    try {
      const result = await addExerciseToRoutineWorkoutApi({
        localDate: targetDateIso,
        exerciseId: item.id,
        sourceId: item.source_id,
        existingOverride,
      });
      if (result.routinePatch) {
        routineSyncClient.applyOptimisticRoutinePatch(result.routinePatch);
      }
      onWorkoutMutated?.({
        dailyPlanRow: result.dailyPlanRow,
        workoutActivity: result.workoutActivity,
      });
      setStatusBanner({ text: `Added ${item.name} to ${targetDateLabel}`, tone: 'ok' });
    } catch {
      // Guest / offline optimistic fallback so non-signed-in users can also add moves immediately
      const fallbackExercises = [
        ...(existingOverride.exercises || []),
        {
          exerciseId: item.id,
          sourceId: item.source_id,
          name: item.name,
          targetMuscle: item.target_muscle || item.body_part,
          muscle_group: item.target_muscle || item.body_part,
          sets: Number(item.default_sets || 3),
          reps: item.default_reps ?? 10,
          durationSeconds: item.default_duration_sec ?? null,
          restSeconds: Number(item.rest_sec || 60),
          instructions: item.instructions_en || '',
          thumbPath: item.thumb_path || '',
        },
      ];
      const nextOverride = {
        ...existingOverride,
        exercises: fallbackExercises,
        durationMin: Math.max(15, fallbackExercises.length * 6),
        estimatedCalories: Math.max(110, fallbackExercises.length * 38),
        updatedAt: new Date().toISOString(),
      };
      const localRow = {
        local_date: targetDateIso,
        meal_slots: {},
        recommended_meals: [],
        workout_override: nextOverride,
        source: 'manual',
        updated_at: new Date().toISOString(),
      };
      routineSyncClient.applyOptimisticRoutinePatch({
        dailyPlans: { [targetDateIso]: localRow },
      });
      onWorkoutMutated?.({ dailyPlanRow: localRow });
      setStatusBanner({ text: `Added ${item.name} to ${targetDateLabel}`, tone: 'ok' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveCurrentExercise = async (exIdOrSource: string, exName: string) => {
    if (isPastDate) return;
    if ((currentWorkout?.exercises || []).length <= 1) {
      setStatusBanner({ text: 'Keep at least 1 exercise or replace from Saved.', tone: 'err' });
      return;
    }
    const opKey = `rm_${exIdOrSource}`;
    setBusyKey(opKey);
    setStatusBanner(null);
    try {
      const res = await removeExerciseFromRoutineWorkoutApi({
        localDate: targetDateIso,
        exerciseId: exIdOrSource,
        sourceId: exIdOrSource,
      });
      if (res.routinePatch) {
        routineSyncClient.applyOptimisticRoutinePatch(res.routinePatch);
      }
      onWorkoutMutated?.({ dailyPlanRow: res.dailyPlanRow });
      setStatusBanner({ text: `Removed ${exName}`, tone: 'ok' });
    } catch {
      const existingOverride = buildOverrideFromRoutineWorkout(currentWorkout);
      const filtered = (existingOverride.exercises || []).filter(
        (it: any) =>
          it.exerciseId !== exIdOrSource &&
          it.sourceId !== exIdOrSource &&
          String(it.name || '').toLowerCase() !== exName.toLowerCase()
      );
      const nextOverride = {
        ...existingOverride,
        exercises: filtered,
        durationMin: Math.max(15, filtered.length * 6),
        estimatedCalories: Math.max(110, filtered.length * 38),
        updatedAt: new Date().toISOString(),
      };
      const localRow = {
        local_date: targetDateIso,
        meal_slots: {},
        recommended_meals: [],
        workout_override: nextOverride,
        source: 'manual',
        updated_at: new Date().toISOString(),
      };
      routineSyncClient.applyOptimisticRoutinePatch({
        dailyPlans: { [targetDateIso]: localRow },
      });
      onWorkoutMutated?.({ dailyPlanRow: localRow });
      setStatusBanner({ text: `Removed ${exName}`, tone: 'ok' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveCurrentWorkout = async () => {
    const exercises: SavedWorkoutExercisePayload[] = (currentWorkout?.exercises || []).map(
      (ex) => ({
        exerciseId: ex.id,
        sourceId: ex.sourceId || ex.exerciseKey,
        name: ex.name,
        targetMuscle: ex.targetMuscle,
        muscle_group: ex.targetMuscle,
        sets: ex.sets,
        reps: ex.reps,
        durationSeconds: ex.durationSeconds ?? null,
        restSeconds: ex.restSeconds,
        instructions: ex.instructions,
        thumbPath: '',
      })
    );
    if (exercises.length === 0) {
      setStatusBanner({ text: 'Add at least one exercise before saving.', tone: 'err' });
      return;
    }
    setBusyKey('save_current');
    try {
      const updated = await saveWorkoutBookmarkApi({
        title: saveTitle.trim() || currentWorkout.planName || 'Saved Workout',
        primaryFocus: currentWorkout.primaryFocus || 'Custom Split',
        location: currentWorkout.locationLabel || 'home',
        durationMin: currentWorkout.durationMin || 25,
        estimatedCalories: Math.max(90, Math.round((currentWorkout.durationMin || 25) * 6.5)),
        exercises,
      });
      setSavedWorkouts(updated);
      setStatusBanner({ text: 'Saved workout to your library', tone: 'ok' });
      setActiveTab('saved');
    } catch {
      setStatusBanner({ text: 'Could not save workout right now.', tone: 'err' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplySaved = async (saved: SavedWorkoutBookmark) => {
    if (isPastDate) {
      setStatusBanner({ text: 'Cannot apply workout to a past date.', tone: 'err' });
      return;
    }
    setBusyKey(`apply_${saved.id}`);
    setStatusBanner(null);
    try {
      const res = await applySavedWorkoutApi(saved.id, targetDateIso);
      if (res?.routinePatch) {
        routineSyncClient.applyOptimisticRoutinePatch(res.routinePatch);
      }
      onWorkoutMutated?.({ dailyPlanRow: res?.dailyPlanRow });
      setStatusBanner({ text: `Applied "${saved.title}" to ${targetDateLabel}`, tone: 'ok' });
    } catch {
      const nextOverride = {
        id: saved.id,
        planName: saved.title,
        primaryFocus: saved.primaryFocus,
        location: saved.location,
        durationMin: saved.durationMin,
        estimatedCalories: saved.estimatedCalories,
        exercises: saved.exercises,
        updatedAt: new Date().toISOString(),
      };
      const localRow = {
        local_date: targetDateIso,
        meal_slots: {},
        recommended_meals: [],
        workout_override: nextOverride,
        source: 'saved_bookmark',
        updated_at: new Date().toISOString(),
      };
      routineSyncClient.applyOptimisticRoutinePatch({
        dailyPlans: { [targetDateIso]: localRow },
      });
      onWorkoutMutated?.({ dailyPlanRow: localRow });
      setStatusBanner({ text: `Applied "${saved.title}" to ${targetDateLabel}`, tone: 'ok' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteSaved = async (savedId: string) => {
    setBusyKey(`del_${savedId}`);
    try {
      const next = await deleteSavedWorkoutApi(savedId);
      setSavedWorkouts(next);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <View style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.eyebrow}>{targetDateLabel.toUpperCase()} · WORKOUTS</Text>
              <Text style={styles.title}>Find &amp; Save Workouts</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={10}>
              <X size={18} color="#111111" strokeWidth={2.2} />
            </Pressable>
          </View>

          <View style={styles.segmentRow}>
            {(
              [
                { id: 'find', label: 'Find Exercises' },
                { id: 'current', label: `Today (${currentWorkout.exercises.length})` },
                { id: 'saved', label: 'Saved Library' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => {
                    if (tab.id === 'saved') setLoadingSaved(true);
                    setActiveTab(tab.id);
                  }}
                  style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {statusBanner ? (
            <View
              style={[
                styles.banner,
                statusBanner.tone === 'err' ? styles.bannerErr : styles.bannerOk,
              ]}
            >
              <Text
                style={[
                  styles.bannerText,
                  statusBanner.tone === 'err' ? styles.bannerTextErr : styles.bannerTextOk,
                ]}
              >
                {statusBanner.text}
              </Text>
            </View>
          ) : null}

          {activeTab === 'find' ? (
            <View style={{ flex: 1 }}>
              <View style={styles.searchBox}>
                <Search size={16} color="#71717A" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search pushups, lat pulldown, plank..."
                  placeholderTextColor="#9CA3AF"
                  value={query}
                  onChangeText={setQuery}
                  autoCorrect={false}
                />
                {query.length > 0 ? (
                  <Pressable onPress={() => setQuery('')} hitSlop={8}>
                    <X size={15} color="#71717A" />
                  </Pressable>
                ) : null}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.filterScroll}
                contentContainerStyle={styles.filterContent}
              >
                {MUSCLE_FILTERS.map((f) => {
                  const selected = muscleFilter === f.key;
                  return (
                    <Pressable
                      key={f.key}
                      onPress={() => setMuscleFilter(f.key)}
                      style={[styles.filterPill, selected && styles.filterPillActive]}
                    >
                      <Text style={[styles.filterPillText, selected && styles.filterPillTextActive]}>
                        {f.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {searching ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator color="#111111" />
                </View>
              ) : (
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.listContent}
                >
                  {catalogResults.map((item) => {
                    const alreadyAdded =
                      existingNamesSet.has(item.name.toLowerCase().trim()) ||
                      (item.source_id ? existingNamesSet.has(item.source_id.toLowerCase().trim()) : false);
                    const isBusy = busyKey === `add_${item.id || item.source_id}`;
                    const imgSrc = getCachedExerciseImageSource(
                      item.thumb_url,
                      item.thumb_path,
                      item.source_id,
                      item.name
                    );

                    return (
                      <View key={item.id || item.source_id} style={styles.exerciseRow}>
                        {imgSrc ? (
                          <Image source={imgSrc} style={styles.thumbImg} contentFit="cover" />
                        ) : (
                          <View style={styles.thumbFallback}>
                            <Dumbbell size={18} color="#FF5E1A" />
                          </View>
                        )}
                        <View style={styles.rowMeta}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {item.name}
                          </Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {item.target_muscle || item.body_part} · {item.equipment || 'bodyweight'} ·{' '}
                            {item.default_sets || 3}×{item.default_reps || `${item.default_duration_sec || 40}s`}
                          </Text>
                        </View>
                        <Pressable
                          disabled={alreadyAdded || isBusy || isPastDate}
                          onPress={() => void handleAddExercise(item)}
                          style={({ pressed }) => [
                            styles.addMoveBtn,
                            alreadyAdded && styles.addMoveBtnDone,
                            (isBusy || isPastDate) && { opacity: 0.5 },
                            pressed && { opacity: 0.84 },
                          ]}
                        >
                          {isBusy ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : alreadyAdded ? (
                            <>
                              <Check size={13} color="#052E16" strokeWidth={2.5} />
                              <Text style={styles.addMoveBtnDoneText}>Added</Text>
                            </>
                          ) : (
                            <>
                              <Plus size={13} color="#FFFFFF" strokeWidth={2.5} />
                              <Text style={styles.addMoveBtnText}>Add</Text>
                            </>
                          )}
                        </Pressable>
                      </View>
                    );
                  })}
                  {catalogResults.length === 0 ? (
                    <Text style={styles.emptyText}>No matching exercises found.</Text>
                  ) : null}
                </ScrollView>
              )}
            </View>
          ) : null}

          {activeTab === 'current' ? (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.listContent}
            >
              <View style={styles.saveBox}>
                <View style={styles.saveBoxTop}>
                  <Bookmark size={16} color="#FF5E1A" />
                  <Text style={styles.saveBoxTitle}>Bookmark this workout</Text>
                </View>
                <View style={styles.saveInputRow}>
                  <TextInput
                    style={styles.saveTitleInput}
                    value={saveTitle}
                    onChangeText={setSaveTitle}
                    placeholder="Workout name..."
                    placeholderTextColor="#9CA3AF"
                  />
                  <Pressable
                    disabled={busyKey === 'save_current'}
                    onPress={() => void handleSaveCurrentWorkout()}
                    style={({ pressed }) => [
                      styles.saveSubmitBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    {busyKey === 'save_current' ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.saveSubmitBtnText}>Save</Text>
                    )}
                  </Pressable>
                </View>
              </View>

              <View style={styles.currentHeaderRow}>
                <Text style={styles.currentSub}>
                  {currentWorkout.primaryFocus} · {currentWorkout.durationMin} min ·{' '}
                  {Math.max(90, Math.round((currentWorkout.durationMin || 25) * 6.5))} kcal
                </Text>
                {!isPastDate ? (
                  <Pressable onPress={() => setActiveTab('find')}>
                    <Text style={styles.findMoreLink}>+ Add move</Text>
                  </Pressable>
                ) : null}
              </View>

              {currentWorkout.exercises.map((ex, idx) => (
                <View key={ex.id || `${ex.name}_${idx}`} style={styles.exerciseRow}>
                  <View style={styles.indexCircle}>
                    <Text style={styles.indexCircleText}>{idx + 1}</Text>
                  </View>
                  <View style={styles.rowMeta}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {ex.name}
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {ex.targetMuscle} · {ex.repsLabel} · {ex.restSeconds}s rest
                    </Text>
                  </View>
                  {!isPastDate ? (
                    <Pressable
                      disabled={busyKey === `rm_${ex.sourceId || ex.id}`}
                      onPress={() =>
                        void handleRemoveCurrentExercise(
                          ex.sourceId || ex.id,
                          ex.name
                        )
                      }
                      style={styles.removeIconBtn}
                      hitSlop={8}
                    >
                      <Trash2 size={15} color="#DC2626" />
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </ScrollView>
          ) : null}

          {activeTab === 'saved' ? (
            <View style={{ flex: 1 }}>
              {loadingSaved ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator color="#111111" />
                </View>
              ) : (
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.listContent}
                >
                  {savedWorkouts.map((wk) => {
                    const isApplying = busyKey === `apply_${wk.id}`;
                    return (
                      <View key={wk.id} style={styles.savedCard}>
                        <View style={styles.savedCardHead}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.savedTitle} numberOfLines={1}>
                              {wk.title}
                            </Text>
                            <Text style={styles.savedMeta} numberOfLines={1}>
                              {wk.primaryFocus} · {wk.exercises.length} moves · {wk.durationMin} min
                            </Text>
                          </View>
                          <Pressable
                            onPress={() => void handleDeleteSaved(wk.id)}
                            hitSlop={8}
                            style={styles.removeIconBtn}
                          >
                            <Trash2 size={15} color="#9CA3AF" />
                          </Pressable>
                        </View>

                        <View style={styles.savedChipsWrap}>
                          {wk.exercises.slice(0, 4).map((ex, idx) => (
                            <View key={`${wk.id}_ex_${idx}`} style={styles.savedChip}>
                              <Text style={styles.savedChipText} numberOfLines={1}>
                                {ex.name}
                              </Text>
                            </View>
                          ))}
                        </View>

                        <View style={styles.savedFooterRow}>
                          <View style={styles.calRow}>
                            <Flame size={13} color="#FF5E1A" />
                            <Text style={styles.calText}>{wk.estimatedCalories} kcal</Text>
                          </View>
                          <Pressable
                            disabled={isApplying || isPastDate}
                            onPress={() => void handleApplySaved(wk)}
                            style={({ pressed }) => [
                              styles.applyBtn,
                              (isApplying || isPastDate) && { opacity: 0.5 },
                              pressed && { opacity: 0.86 },
                            ]}
                          >
                            {isApplying ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <>
                                <Sparkles size={13} color="#FFFFFF" />
                                <Text style={styles.applyBtnText}>Use for {targetDateLabel}</Text>
                              </>
                            )}
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}

                  {savedWorkouts.length === 0 ? (
                    <View style={styles.emptySavedBox}>
                      <Bookmark size={28} color="#9CA3AF" />
                      <Text style={styles.emptySavedTitle}>No saved workouts yet</Text>
                      <Text style={styles.emptyText}>
                        Open &ldquo;Today&rdquo; tab to bookmark your active split for instant reuse.
                      </Text>
                      <Pressable
                        onPress={() => setActiveTab('current')}
                        style={styles.emptySwitchBtn}
                      >
                        <Text style={styles.emptySwitchBtnText}>Save Current Workout</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </ScrollView>
              )}
            </View>
          ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,16,0.52)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: Platform.OS === 'ios' ? 30 : 20,
    height: '82%',
    maxHeight: 680,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  eyebrow: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    letterSpacing: 1.1,
    color: '#FF5E1A',
    marginBottom: 2,
  },
  title: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 28,
    lineHeight: 30,
    color: '#111111',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F4F4F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: '#F4F4F5',
    borderRadius: 14,
    padding: 4,
    marginBottom: 12,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: '#111111',
  },
  segmentText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#52525B',
  },
  segmentTextActive: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    color: '#FFFFFF',
  },
  banner: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  bannerOk: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  bannerErr: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  bannerText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12.5,
  },
  bannerTextOk: {
    color: '#065F46',
  },
  bannerTextErr: {
    color: '#991B1B',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F4F4F5',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 14,
    color: '#111111',
    paddingVertical: 0,
  },
  filterScroll: {
    maxHeight: 38,
    marginBottom: 10,
  },
  filterContent: {
    gap: 6,
    paddingRight: 10,
    alignItems: 'center',
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F4F4F5',
  },
  filterPillActive: {
    backgroundColor: '#111111',
  },
  filterPillText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#52525B',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  listContent: {
    paddingBottom: 24,
    gap: 10,
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FAFAFA',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    padding: 10,
  },
  thumbImg: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#E4E4E7',
  },
  thumbFallback: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#FFF1EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexCircleText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  rowMeta: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 14,
    color: '#111111',
  },
  rowSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#71717A',
    marginTop: 2,
  },
  addMoveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  addMoveBtnDone: {
    backgroundColor: '#BBF7D0',
  },
  addMoveBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  addMoveBtnDoneText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#052E16',
  },
  removeIconBtn: {
    padding: 6,
  },
  saveBox: {
    backgroundColor: '#FFF7F3',
    borderWidth: 1,
    borderColor: '#FED7C3',
    borderRadius: 16,
    padding: 12,
    marginBottom: 4,
  },
  saveBoxTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  saveBoxTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 13,
    color: '#111111',
  },
  saveInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  saveTitleInput: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13,
    color: '#111111',
  },
  saveSubmitBtn: {
    backgroundColor: '#FF5E1A',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  saveSubmitBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  currentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  currentSub: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12.5,
    color: '#52525B',
  },
  findMoreLink: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#FF5E1A',
  },
  savedCard: {
    backgroundColor: '#FAFAFA',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    padding: 13,
    gap: 9,
  },
  savedCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  savedTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 21,
    lineHeight: 23,
    color: '#111111',
  },
  savedMeta: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12,
    color: '#71717A',
    marginTop: 2,
  },
  savedChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  savedChip: {
    backgroundColor: '#F4F4F5',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    maxWidth: '48%',
  },
  savedChipText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 11,
    color: '#27272A',
  },
  savedFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  calRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  calText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#52525B',
  },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  applyBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  emptySavedBox: {
    alignItems: 'center',
    paddingVertical: 38,
    paddingHorizontal: 20,
    gap: 8,
  },
  emptySavedTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 24,
    color: '#111111',
  },
  emptyText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13,
    color: '#71717A',
    textAlign: 'center',
  },
  emptySwitchBtn: {
    marginTop: 6,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  emptySwitchBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#FFFFFF',
  },
});
