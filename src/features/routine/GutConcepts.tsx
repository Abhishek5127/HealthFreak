import React, { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ScrollView as GHScrollView,
  NativeGesture,
} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  SharedValue,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Check, Plus, RotateCcw, Sparkles } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import { playWatchTickSound } from '../../utils/watchTickSound';
import {
  DailyGutState,
  GutMotilityStatus,
  GutSymptomZone,
} from '../../services/gutCareStorage';

/* -------------------------------------------------------------------------- */
/* Gut Concept 01: MMC Sweeper — Migrating Motor Complex & Meal Gap Timer     */
/* -------------------------------------------------------------------------- */

function formatElapsedClock(totalMinutes: number): string {
  const clamped = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${h}h ${m < 10 ? '0' : ''}${m}m`;
}

function buildPeristalsisPath(width: number, height: number, activeWaves: boolean): string {
  const midY = height * 0.52;
  const amp = activeWaves ? height * 0.34 : height * 0.14;
  const seg = width / 4;
  return (
    `M 0 ${midY} ` +
    `Q ${seg * 0.5} ${midY - amp}, ${seg} ${midY} ` +
    `T ${seg * 2} ${midY} ` +
    `T ${seg * 3} ${midY} ` +
    `T ${width} ${midY}`
  );
}

interface GutMmcProps {
  width: number;
  elapsedMinutes: number;
  isExpanded: boolean;
  gutState: DailyGutState;
  onResetMealNow: () => void;
  onToggleRitual: (field: 'bitterGingerPreMeal' | 'slowChewDone' | 'noSnackGapDone') => void;
}

export const GutMmcSweeperBody: React.FC<GutMmcProps> = ({
  width,
  elapsedMinutes,
  isExpanded,
  gutState,
  onResetMealNow,
  onToggleRitual,
}) => {
  const isMmcActive = elapsedMinutes >= 90 && elapsedMinutes < 240;
  const isGutRested = elapsedMinutes >= 240;
  const waveW = Math.max(200, width - 36);
  const waveH = isExpanded ? 54 : 52;
  const sweepRatio = Math.max(0.03, Math.min(1, elapsedMinutes / 240));
  const markerX = Math.max(8, Math.min(waveW - 8, waveW * sweepRatio));
  const markerY = waveH * 0.52;

  const sweepBeadSv = useSharedValue<number>(0);

  useEffect(() => {
    if (!isExpanded || (!isMmcActive && !isGutRested)) {
      cancelAnimation(sweepBeadSv);
      sweepBeadSv.value = 0;
      return;
    }
    sweepBeadSv.value = withRepeat(
      withTiming(1, { duration: 2800, easing: Easing.linear }),
      -1,
      false
    );
    return () => cancelAnimation(sweepBeadSv);
  }, [isExpanded, isGutRested, isMmcActive, sweepBeadSv]);

  const beadStyle = useAnimatedStyle(() => {
    return {
      transform: [{ translateX: sweepBeadSv.value * (waveW - 14) }],
      opacity: isMmcActive || isGutRested ? 0.9 : 0,
    };
  }, [isGutRested, isMmcActive, waveW]);

  const phaseTitle = isGutRested
    ? 'Gut Rested · Ready'
    : isMmcActive
    ? 'MMC Waves Sweeping'
    : 'Active Digestion';

  const wavePath = buildPeristalsisPath(waveW, waveH, isMmcActive || isGutRested);

  if (!isExpanded) {
    return (
      <View style={styles.mmcRoot}>
        <View style={styles.topHeaderRow}>
          <Text style={styles.mmcBigTimer} numberOfLines={1} adjustsFontSizeToFit>
            {formatElapsedClock(elapsedMinutes)}
          </Text>
          <View
            style={[
              styles.mmcStateDot,
              {
                backgroundColor: isGutRested
                  ? '#86EFAC'
                  : isMmcActive
                  ? '#5EEAD4'
                  : '#FCD34D',
              },
            ]}
          />
        </View>

        <View pointerEvents="none" style={styles.mmcWaveWrap}>
          <Svg width={waveW} height={waveH}>
            <Path
              d={wavePath}
              stroke={isMmcActive || isGutRested ? '#5EEAD4' : 'rgba(252,211,77,0.75)'}
              strokeWidth={2.5}
              strokeLinecap="round"
              fill="none"
            />
            <Circle cx={markerX} cy={markerY} r={5} fill="#FFFFFF" />
          </Svg>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.mmcEyebrow}>{phaseTitle}</Text>
          <Text style={styles.cardTitleSerif}>MMC Sweeper</Text>
        </View>
      </View>
    );
  }

  const rituals: {
    field: 'bitterGingerPreMeal' | 'slowChewDone' | 'noSnackGapDone';
    label: string;
    note: string;
  }[] = [
    { field: 'bitterGingerPreMeal', label: 'Ginger / Bitters', note: 'Acid prime' },
    { field: 'slowChewDone', label: '20-Chew Pace', note: 'Zero gas' },
    { field: 'noSnackGapDone', label: '3.5h Clean Gap', note: 'Full sweep' },
  ];

  return (
    <View style={[styles.mmcRoot, styles.mmcExpandedRoot]}>
      <View style={styles.mmcExpandedTop}>
        <View>
          <Text style={styles.mmcSmallClock}>{formatElapsedClock(elapsedMinutes)}</Text>
          <Text style={styles.mmcEyebrow}>{phaseTitle}</Text>
        </View>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onResetMealNow();
          }}
          style={({ pressed }) => [
            styles.justAteBtn,
            pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] },
          ]}
        >
          <RotateCcw size={10} color="#061A1D" strokeWidth={2.5} />
          <Text style={styles.justAteText}>Just Ate</Text>
        </Pressable>
      </View>

      <View style={styles.mmcTrackBox}>
        <Svg width={waveW} height={waveH}>
          <Line
            x1={0}
            y1={waveH * 0.52}
            x2={waveW}
            y2={waveH * 0.52}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={1}
          />
          <Path
            d={wavePath}
            stroke={isMmcActive || isGutRested ? '#5EEAD4' : '#FCD34D'}
            strokeWidth={2.8}
            fill="none"
          />
          <Circle cx={markerX} cy={markerY} r={5.5} fill="#FFFFFF" />
        </Svg>
        {isMmcActive || isGutRested ? (
          <Animated.View style={[styles.mmcSweepBead, beadStyle]} pointerEvents="none" />
        ) : null}
        <View style={styles.mmcStageLabels}>
          <Text style={styles.mmcAxisText}>0m Meal</Text>
          <Text style={styles.mmcAxisText}>90m MMC On</Text>
          <Text style={styles.mmcAxisText}>4h Clean</Text>
        </View>
      </View>

      <View style={styles.mmcRitualsList}>
        {rituals.map((r) => {
          const on = gutState[r.field];
          return (
            <Pressable
              key={r.field}
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onToggleRitual(r.field);
              }}
              style={[styles.mmcRitualRow, on && styles.mmcRitualRowOn]}
            >
              <Text style={[styles.mmcRitualTitle, on && { color: '#061A1D' }]}>
                {r.label}
              </Text>
              <View style={styles.mmcRitualRight}>
                <Text
                  style={[
                    styles.mmcRitualNote,
                    on && { color: 'rgba(6,26,29,0.72)' },
                  ]}
                >
                  {r.note}
                </Text>
                <View style={[styles.mmcCheck, on && styles.mmcCheckOn]}>
                  {on ? <Check size={10} color="#5EEAD4" strokeWidth={3} /> : null}
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Gut Concept 02: Microbiome 30 — Weekly Diverse Plants & Ferments Counter   */
/* -------------------------------------------------------------------------- */

const GUT_PLANT_SPECIES: { id: string; label: string; kind: 'ferment' | 'plant' }[] = [
  { id: 'pl_curd', label: 'Curd / Dahi', kind: 'ferment' },
  { id: 'pl_kanji', label: 'Kanji / Kefir', kind: 'ferment' },
  { id: 'pl_mint', label: 'Mint / Pudina', kind: 'plant' },
  { id: 'pl_ginger', label: 'Ginger', kind: 'plant' },
  { id: 'pl_fennel', label: 'Fennel / Saunf', kind: 'plant' },
  { id: 'pl_turmeric', label: 'Turmeric', kind: 'plant' },
  { id: 'pl_kiwi', label: 'Green Kiwi', kind: 'plant' },
  { id: 'pl_berries', label: 'Berries', kind: 'plant' },
  { id: 'pl_spinach', label: 'Spinach', kind: 'plant' },
  { id: 'pl_broccoli', label: 'Crucifers', kind: 'plant' },
  { id: 'pl_moong', label: 'Moong Sprouts', kind: 'plant' },
  { id: 'pl_flax', label: 'Flax / Chia', kind: 'plant' },
  { id: 'pl_walnut', label: 'Walnuts', kind: 'plant' },
  { id: 'pl_oats', label: 'Oats / Millets', kind: 'plant' },
  { id: 'pl_pomegranate', label: 'Pomegranate', kind: 'plant' },
];

interface GutMicrobiomeProps {
  weeklyPlantIds: string[];
  isExpanded: boolean;
  microbiomeSwaps?: Record<string, { plantId?: string; originalFood?: string; replacementFood?: string }>;
  outerScrollGesture?: NativeGesture;
  isInteractiveDragSv?: SharedValue<number>;
  onDragStateChange?: (dragging: boolean) => void;
  onTogglePlant: (plantId: string) => void;
  onAddExtraPlant: () => void;
  onResetWeek: () => void;
}

export const GutMicrobiomeGardenBody: React.FC<GutMicrobiomeProps> = ({
  weeklyPlantIds,
  isExpanded,
  microbiomeSwaps,
  outerScrollGesture,
  isInteractiveDragSv,
  onDragStateChange,
  onTogglePlant,
  onAddExtraPlant,
  onResetWeek,
}) => {
  const totalCount = Math.min(30, weeklyPlantIds.length);

  if (!isExpanded) {
    return (
      <View style={styles.microRoot}>
        <View style={styles.topHeaderRow}>
          <Text style={styles.microHeroNum} numberOfLines={1}>
            {totalCount}/30
          </Text>
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.microEyebrow}>Weekly Plants · Ferments &amp; Fiber</Text>
          <Text style={styles.cardTitleSerif}>Microbiome 30</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.microRoot, styles.microExpandedRoot]}>
      <View style={styles.microExpandedHeader}>
        <View>
          <Text style={styles.microSmallHero}>{totalCount} / 30 Plants</Text>
          <Text style={styles.microEyebrow}>
            {totalCount >= 30
              ? 'Peak diversity achieved!'
              : `${30 - totalCount} unique species left this week`}
          </Text>
        </View>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onResetWeek();
          }}
          style={styles.microResetBtn}
          hitSlop={8}
        >
          <RotateCcw size={12} color="#BEF264" strokeWidth={2.3} />
        </Pressable>
      </View>

      <View style={styles.microBarBg}>
        <View
          style={[
            styles.microBarFill,
            { width: `${Math.round((totalCount / 30) * 100)}%` },
          ]}
        />
      </View>

      <GHScrollView
        style={[
          styles.speciesScrollArea,
          Platform.OS === 'web' ? ({ overscrollBehavior: 'contain' } as object) : undefined,
        ]}
        contentContainerStyle={styles.speciesWrapContainer}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        disallowInterruption
        block={outerScrollGesture}
        onScrollBeginDrag={() => {
          isInteractiveDragSv?.set(1);
          onDragStateChange?.(true);
        }}
        onScrollEndDrag={() => {
          isInteractiveDragSv?.set(0);
          onDragStateChange?.(false);
        }}
        onMomentumScrollEnd={() => {
          isInteractiveDragSv?.set(0);
          onDragStateChange?.(false);
        }}
        onTouchStart={(e) => {
          e.stopPropagation?.();
          isInteractiveDragSv?.set(1);
        }}
        onTouchEnd={() => {
          isInteractiveDragSv?.set(0);
          onDragStateChange?.(false);
        }}
        onTouchCancel={() => {
          isInteractiveDragSv?.set(0);
          onDragStateChange?.(false);
        }}
        {...(Platform.OS === 'web'
          ? ({
              onWheel: (e: { stopPropagation?: () => void }) => {
                e.stopPropagation?.();
              },
            } as object)
          : {})}
      >
        {GUT_PLANT_SPECIES.map((item) => {
          const picked = weeklyPlantIds.includes(item.id);
          const swapLabel = microbiomeSwaps?.[item.id]?.replacementFood;
          const displayLabel = swapLabel ? `${swapLabel}` : item.label;
          return (
            <Pressable
              key={item.id}
              onPress={(e) => {
                e.stopPropagation?.();
                playWatchTickSound();
                onTogglePlant(item.id);
              }}
              style={[
                styles.speciesChip,
                picked && styles.speciesChipPicked,
              ]}
            >
              {item.kind === 'ferment' ? (
                <Sparkles
                  size={10}
                  color={picked ? '#14190E' : '#BEF264'}
                  strokeWidth={2.2}
                />
              ) : null}
              <Text
                style={[
                  styles.speciesChipText,
                  picked && styles.speciesChipTextPicked,
                ]}
              >
                {displayLabel}
              </Text>
            </Pressable>
          );
        })}

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onAddExtraPlant();
          }}
          style={styles.speciesAddCustomChip}
        >
          <Plus size={11} color="#BEF264" strokeWidth={2.5} />
          <Text style={styles.speciesAddCustomText}>+1 Other Herb/Veg</Text>
        </Pressable>
      </GHScrollView>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Gut Concept 03: Clinical Bloat & Transit Diagnostic Remedy Decoder         */
/* -------------------------------------------------------------------------- */

function getRemedyPrescription(
  motility: GutMotilityStatus | null,
  zone: GutSymptomZone
): string {
  if (zone === 'acidity') {
    return 'Sip crushed fennel + coriander infusion; avoid iced drinks & coffee before food.';
  }
  if (zone === 'lower_bloat') {
    return motility === 'slow'
      ? '2 Green Kiwis + 400ml warm water AM; 5m deep squat release & pause raw salads tonight.'
      : 'Steep warm ajwain + ginger tea; eat cooked warm dinners & 10m walk post-meal.';
  }
  if (zone === 'upper_heavy') {
    return 'Stay upright 45m post-meal; sip warm lemon-ginger before meals to boost stomach acid.';
  }
  if (motility === 'slow') {
    return 'Soaked chia/raisin water on waking + 2 kiwis + gentle belly clockwise sweep.';
  }
  if (motility === 'sensitive') {
    return 'Keep rice-moong khichdi warm & soft; add fresh homemade dahi probiotics cleanly.';
  }
  return 'Gut-skin barrier smooth — pair fermented curd + polyphenols cleanly today.';
}

interface GutDecoderProps {
  isExpanded: boolean;
  gutState: DailyGutState;
  onSelectMotility: (m: GutMotilityStatus) => void;
  onSelectZone: (z: GutSymptomZone) => void;
  onToggleElixir: () => void;
}

export const GutDecoderCardBody: React.FC<GutDecoderProps> = ({
  isExpanded,
  gutState,
  onSelectMotility,
  onSelectZone,
  onToggleElixir,
}) => {
  const heroWord =
    gutState.motility === 'smooth'
      ? 'Smooth'
      : gutState.motility === 'slow'
      ? 'Slow'
      : gutState.motility === 'sensitive'
      ? 'Tender'
      : 'Track';

  const zoneLabels: { key: GutSymptomZone; label: string }[] = [
    { key: 'calm', label: 'All Calm' },
    { key: 'upper_heavy', label: 'Upper Heavy' },
    { key: 'lower_bloat', label: 'Lower Bloat' },
    { key: 'acidity', label: 'Acidity' },
  ];

  const prescription = getRemedyPrescription(gutState.motility, gutState.symptomZone);

  if (!isExpanded) {
    return (
      <View style={styles.decoderRestingRoot}>
        <View style={styles.topHeaderRow}>
          <Text style={styles.decoderHeroWord} numberOfLines={1}>
            {heroWord}
          </Text>
          <View
            style={[
              styles.decoderStatusDot,
              gutState.elixirTaken && { backgroundColor: '#16A34A' },
            ]}
          />
        </View>

        <View style={styles.bottomCaptionBlock}>
          <Text style={styles.decoderEyebrow}>Transit &amp; Bloat Diagnostic</Text>
          <Text style={styles.decoderHeading}>Gut Decoder</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.decoderExpandedRoot}>
      <View style={styles.decoderSectionRow}>
        <Text style={styles.decoderSectionLabel}>Today&apos;s Transit</Text>
        <View style={styles.decoderPillsRow}>
          {(['slow', 'smooth', 'sensitive'] as GutMotilityStatus[]).map((m) => {
            const on = gutState.motility === m;
            return (
              <Pressable
                key={m}
                onPress={(e) => {
                  e.stopPropagation?.();
                  playWatchTickSound();
                  onSelectMotility(m);
                }}
                style={[styles.decoderPill, on && styles.decoderPillActive]}
              >
                <Text
                  style={[styles.decoderPillText, on && styles.decoderPillTextActive]}
                >
                  {m === 'slow' ? 'Slow' : m === 'smooth' ? 'Smooth' : 'Sensitive'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.decoderSectionRow}>
        <Text style={styles.decoderSectionLabel}>Where does gut feel off?</Text>
        <View style={styles.decoderPillsRow}>
          {zoneLabels.map((z) => {
            const on = gutState.symptomZone === z.key;
            return (
              <Pressable
                key={z.key}
                onPress={(e) => {
                  e.stopPropagation?.();
                  playWatchTickSound();
                  onSelectZone(z.key);
                }}
                style={[styles.decoderZoneChip, on && styles.decoderZoneChipActive]}
              >
                <Text
                  style={[
                    styles.decoderZoneText,
                    on && styles.decoderZoneTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {z.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.prescriptionCard}>
        <Text style={styles.prescriptionEyebrow}>Targeted Gut Remedy</Text>
        <Text style={styles.prescriptionText} numberOfLines={3}>
          {prescription}
        </Text>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            playWatchTickSound();
            onToggleElixir();
          }}
          style={[
            styles.elixirBtn,
            gutState.elixirTaken && styles.elixirBtnDone,
          ]}
        >
          <Check
            size={11}
            color={gutState.elixirTaken ? '#E7DDD1' : '#1D1916'}
            strokeWidth={2.6}
          />
          <Text
            style={[
              styles.elixirBtnText,
              gutState.elixirTaken && { color: '#E7DDD1' },
            ]}
          >
            {gutState.elixirTaken ? 'Remedy Applied' : 'Mark Remedy Done'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  topHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingRight: 44,
  },
  bottomCaptionBlock: {
    justifyContent: 'flex-end',
  },
  cardTitleSerif: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#FFFFFF',
  },

  // Gut Concept 01: MMC Sweeper
  mmcRoot: {
    flex: 1,
    backgroundColor: '#0C1719',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  mmcExpandedRoot: {
    paddingBottom: 14,
  },
  mmcBigTimer: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 66,
    lineHeight: 66,
    letterSpacing: -1.6,
    color: '#FFFFFF',
    maxWidth: '82%',
  },
  mmcStateDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    marginTop: 10,
  },
  mmcWaveWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  mmcEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: '#99F6E4',
    marginBottom: 2,
  },
  mmcExpandedTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  mmcSmallClock: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 32,
    lineHeight: 34,
    color: '#FFFFFF',
  },
  justAteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#5EEAD4',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  justAteText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11,
    color: '#061A1D',
  },
  mmcTrackBox: {
    position: 'relative',
    justifyContent: 'center',
  },
  mmcSweepBead: {
    position: 'absolute',
    top: 23,
    left: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#99F6E4',
  },
  mmcStageLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  mmcAxisText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 9.5,
    color: 'rgba(255,255,255,0.52)',
  },
  mmcRitualsList: {
    gap: 6,
  },
  mmcRitualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  mmcRitualRowOn: {
    backgroundColor: '#CCFBF1',
  },
  mmcRitualTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 18,
    color: '#FFFFFF',
  },
  mmcRitualRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  mmcRitualNote: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    color: 'rgba(255,255,255,0.62)',
  },
  mmcCheck: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    borderWidth: 1.4,
    borderColor: 'rgba(255,255,255,0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mmcCheckOn: {
    backgroundColor: '#061A1D',
    borderColor: '#061A1D',
  },

  // Gut Concept 02: Microbiome 30
  microRoot: {
    flex: 1,
    backgroundColor: '#161B11',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  microExpandedRoot: {
    paddingBottom: 12,
  },
  microHeroNum: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 68,
    lineHeight: 68,
    letterSpacing: -1.8,
    color: '#F3F1E4',
  },
  microEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: '#D9F99D',
    marginBottom: 2,
  },
  microExpandedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  microSmallHero: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 30,
    lineHeight: 32,
    color: '#F3F1E4',
  },
  microResetBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  microBarBg: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
    marginVertical: 8,
  },
  microBarFill: {
    height: '100%',
    backgroundColor: '#BEF264',
    borderRadius: 2,
  },
  speciesScrollArea: {
    flex: 1,
  },
  speciesWrapContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingBottom: 4,
  },
  speciesChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  speciesChipPicked: {
    backgroundColor: '#BEF264',
  },
  speciesChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#F3F1E4',
  },
  speciesChipTextPicked: {
    color: '#14190E',
  },
  speciesAddCustomChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(190, 242, 100, 0.45)',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  speciesAddCustomText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#BEF264',
  },

  // Gut Concept 03: Bloat & Transit Decoder
  decoderRestingRoot: {
    flex: 1,
    backgroundColor: '#E7DDD1',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#D4C7B8',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  decoderHeroWord: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 70,
    lineHeight: 70,
    letterSpacing: -1.6,
    color: '#1D1916',
  },
  decoderStatusDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: 'rgba(29, 25, 22, 0.25)',
    marginTop: 10,
  },
  decoderEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16.5,
    color: '#6D6257',
    marginBottom: 2,
  },
  decoderHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 34,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: '#1D1916',
  },
  decoderExpandedRoot: {
    flex: 1,
    backgroundColor: '#E7DDD1',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#D4C7B8',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    justifyContent: 'space-between',
  },
  decoderSectionRow: {
    gap: 5,
  },
  decoderSectionLabel: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 14,
    color: '#5C5248',
  },
  decoderPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  decoderPill: {
    flex: 1,
    backgroundColor: '#DAD0C2',
    borderRadius: 10,
    paddingVertical: 6,
    alignItems: 'center',
  },
  decoderPillActive: {
    backgroundColor: '#1D1916',
  },
  decoderPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#443E37',
  },
  decoderPillTextActive: {
    color: '#F5F0E8',
  },
  decoderZoneChip: {
    backgroundColor: '#DAD0C2',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  decoderZoneChipActive: {
    backgroundColor: '#C2410C',
  },
  decoderZoneText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#443E37',
  },
  decoderZoneTextActive: {
    color: '#FFFFFF',
  },
  prescriptionCard: {
    backgroundColor: '#DFD4C6',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 6,
  },
  prescriptionEyebrow: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 10,
    color: '#9A3412',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  prescriptionText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 15,
    color: '#1D1916',
  },
  elixirBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#CFC2B2',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  elixirBtnDone: {
    backgroundColor: '#1D1916',
  },
  elixirBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#1D1916',
  },
});
