import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Check, Droplets, Moon, Shield, Sparkles } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import {
  HairSheddingLevel,
} from '../../services/hairCareStorage';

/* -------------------------------------------------------------------------- */
/* Hair Concept 02: 4-Minute Follicle Blood Flow & Circulation Timer Studio   */
/* -------------------------------------------------------------------------- */

const MASSAGE_TOTAL_SECONDS = 240;

interface ZoneMeta {
  title: string;
  cue: string;
}

function getZoneForRemainingSeconds(remainingSec: number): ZoneMeta {
  const elapsed = MASSAGE_TOTAL_SECONDS - Math.max(0, remainingSec);
  if (elapsed < 60) {
    return {
      title: 'Temples & Hairline',
      cue: 'Pinch-lift skin upward with finger pads (no nail friction)',
    };
  }
  if (elapsed < 120) {
    return {
      title: 'Crown Apex',
      cue: 'Slow 2cm circular stretches to decompress tight galea tension',
    };
  }
  if (elapsed < 180) {
    return {
      title: 'Above Ears & Parietal',
      cue: 'Knead upward toward the top crown to boost arterial inflow',
    };
  }
  return {
    title: 'Nape & Suboccipital',
    cue: 'Warm upward sweeps from base of skull to loosen cervical fascia',
  };
}

export function formatMassageClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

interface FollicleCirculationStudioProps {
  width: number;
  height: number;
  secondsLeft: number;
  isRunning: boolean;
  completedToday: boolean;
  dermaStampDone: boolean;
  onToggleDermaStamp: () => void;
}

export const FollicleCirculationStudio: React.FC<FollicleCirculationStudioProps> = ({
  width,
  height,
  secondsLeft,
  isRunning,
  completedToday,
  dermaStampDone,
  onToggleDermaStamp,
}) => {
  const ringRadius = Math.min(width, height) * 0.34;
  const cx = width / 2;
  const cy = height * 0.52;
  const circumference = 2 * Math.PI * ringRadius;
  const progress = completedToday
    ? 1
    : Math.max(0, Math.min(1, (MASSAGE_TOTAL_SECONDS - secondsLeft) / MASSAGE_TOTAL_SECONDS));
  const strokeDashoffset = circumference * (1 - progress);
  const zone = getZoneForRemainingSeconds(secondsLeft);

  return (
    <View style={[styles.studioRoot, { width, height }]}>
      <View style={styles.studioTopRow}>
        <Text style={styles.studioEyebrow}>
          {completedToday
            ? 'Blood flow target met'
            : isRunning
            ? 'Active Circulation'
            : 'Scalp Vasodilation'}
        </Text>

        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            onToggleDermaStamp();
          }}
          style={[
            styles.dermaChip,
            dermaStampDone && styles.dermaChipDone,
          ]}
        >
          <Sparkles
            size={10}
            color={dermaStampDone ? '#0B0A08' : '#E7C88B'}
            strokeWidth={2.2}
          />
          <Text
            style={[
              styles.dermaChipText,
              dermaStampDone && styles.dermaChipTextDone,
            ]}
          >
            {dermaStampDone ? 'Stamp Logged' : '0.5mm Stamp'}
          </Text>
        </Pressable>
      </View>

      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={width} height={height}>
          <Circle
            cx={cx}
            cy={cy}
            r={ringRadius}
            stroke="rgba(255, 245, 224, 0.14)"
            strokeWidth={2.5}
            fill="none"
          />
          <Circle
            cx={cx}
            cy={cy}
            r={ringRadius - 9}
            stroke="rgba(231, 200, 139, 0.08)"
            strokeWidth={1}
            fill="none"
          />
          <Circle
            cx={cx}
            cy={cy}
            r={ringRadius}
            stroke={completedToday ? '#86EFAC' : '#E7C88B'}
            strokeWidth={3.5}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="none"
            rotation={-90}
            origin={`${cx}, ${cy}`}
          />
        </Svg>
      </View>

      <View pointerEvents="none" style={[styles.studioCenterWrap, { top: cy - 36 }]}>
        <Text style={styles.studioTimerBig}>
          {completedToday ? 'Done' : formatMassageClock(secondsLeft)}
        </Text>
        <Text style={styles.studioZoneTitle} numberOfLines={1}>
          {completedToday ? '4 min completed' : zone.title}
        </Text>
      </View>

      <View pointerEvents="none" style={styles.studioBottomCueWrap}>
        <Text style={styles.studioZoneCue} numberOfLines={2}>
          {completedToday
            ? ' Follicle micro-circulation stimulated — pair with peptide drops for maximum absorption.'
            : zone.cue}
        </Text>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Hair Concept 03: Root Strength & Daily Shedding Control Ledger             */
/* -------------------------------------------------------------------------- */

export interface HairRootFactor {
  id: string;
  title: string;
  subtitle: string;
  icon: 'protein' | 'shield' | 'drops' | 'sleep';
}

export const HAIR_ROOT_FACTORS: HairRootFactor[] = [
  {
    id: 'hair_factor_protein',
    title: 'Follicle Protein & Ferritin',
    subtitle: '80g+ protein, zinc & iron meal',
    icon: 'protein',
  },
  {
    id: 'hair_factor_tension',
    title: 'Zero Heat & Loose Part',
    subtitle: 'Silk rest, zero traction pull',
    icon: 'shield',
  },
  {
    id: 'hair_factor_topical',
    title: 'Growth Serum Applied',
    subtitle: 'Redensyl / Rosemary cleanly at roots',
    icon: 'drops',
  },
  {
    id: 'hair_factor_recovery',
    title: '7h+ Cortisol Recovery',
    subtitle: 'Protect anagen growth cycle',
    icon: 'sleep',
  },
];

interface HairRootLedgerExpandedProps {
  doneMap: Record<string, boolean>;
  sheddingLevel: HairSheddingLevel | null;
  hairConcernLabel: string;
  onToggleFactor: (factorId: string) => void;
  onSelectShedding: (level: HairSheddingLevel) => void;
}

export const HairRootLedgerExpanded: React.FC<HairRootLedgerExpandedProps> = ({
  doneMap,
  sheddingLevel,
  hairConcernLabel,
  onToggleFactor,
  onSelectShedding,
}) => {
  const doneCount = HAIR_ROOT_FACTORS.filter((f) => Boolean(doneMap[f.id])).length;

  const renderFactorIcon = (kind: HairRootFactor['icon'], done: boolean) => {
    const color = done ? '#FAF7F2' : '#574E47';
    if (kind === 'protein') return <Sparkles size={13} color={color} strokeWidth={2.1} />;
    if (kind === 'shield') return <Shield size={13} color={color} strokeWidth={2.1} />;
    if (kind === 'drops') return <Droplets size={13} color={color} strokeWidth={2.1} />;
    return <Moon size={13} color={color} strokeWidth={2.1} />;
  };

  return (
    <View style={styles.rootLedger}>
      <View style={styles.rootHeaderRow}>
        <View>
          <Text style={styles.rootBigFraction}>
            {doneCount}/{HAIR_ROOT_FACTORS.length}
          </Text>
          <Text style={styles.rootMeta} numberOfLines={1}>
            {hairConcernLabel}
          </Text>
        </View>

        <View style={styles.shedColumn}>
          <Text style={styles.shedLabel}>Daily Shedding</Text>
          <View style={styles.shedPillsRow}>
            {(['light', 'normal', 'heavy'] as HairSheddingLevel[]).map((lvl) => {
              const selected = sheddingLevel === lvl;
              return (
                <Pressable
                  key={lvl}
                  onPress={(e) => {
                    e.stopPropagation?.();
                    onSelectShedding(lvl);
                  }}
                  style={[styles.shedPill, selected && styles.shedPillActive]}
                >
                  <Text
                    style={[
                      styles.shedPillText,
                      selected && styles.shedPillTextActive,
                    ]}
                  >
                    {lvl === 'light' ? 'Low' : lvl === 'normal' ? 'Med' : 'High'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <View style={styles.rootList}>
        {HAIR_ROOT_FACTORS.map((item) => {
          const isDone = Boolean(doneMap[item.id]);
          return (
            <Pressable
              key={item.id}
              onPress={(e) => {
                e.stopPropagation?.();
                onToggleFactor(item.id);
              }}
              style={({ pressed }) => [
                styles.rootRow,
                isDone && styles.rootRowDone,
                pressed && { transform: [{ scale: 0.985 }] },
              ]}
            >
              <View style={[styles.rootIconBox, isDone && styles.rootIconBoxDone]}>
                {renderFactorIcon(item.icon, isDone)}
              </View>

              <View style={styles.rootTextCol}>
                <Text
                  style={[styles.rootRowTitle, isDone && styles.rootRowTitleDone]}
                  numberOfLines={1}
                >
                  {item.title}
                </Text>
                <Text
                  style={[styles.rootRowSub, isDone && styles.rootRowSubDone]}
                  numberOfLines={1}
                >
                  {item.subtitle}
                </Text>
              </View>

              <View style={[styles.rootCheck, isDone && styles.rootCheckDone]}>
                {isDone ? <Check size={12} color="#1A1614" strokeWidth={2.8} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // Hair Concept 02: Circulation Studio
  studioRoot: {
    backgroundColor: '#0E0B08',
    borderRadius: 24,
    overflow: 'hidden',
    position: 'relative',
  },
  studioTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    paddingHorizontal: 16,
  },
  studioEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: 'rgba(255, 245, 224, 0.78)',
  },
  dermaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(231, 200, 139, 0.14)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  dermaChipDone: {
    backgroundColor: '#E7C88B',
  },
  dermaChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#E7C88B',
  },
  dermaChipTextDone: {
    color: '#0B0A08',
  },
  studioCenterWrap: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
  },
  studioTimerBig: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 44,
    lineHeight: 46,
    color: '#FFFDF8',
  },
  studioZoneTitle: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#E7C88B',
    marginTop: 2,
  },
  studioBottomCueWrap: {
    position: 'absolute',
    bottom: 14,
    left: 18,
    right: 18,
    alignItems: 'center',
  },
  studioZoneCue: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    lineHeight: 14.5,
    color: 'rgba(255, 245, 224, 0.7)',
    textAlign: 'center',
  },

  // Hair Concept 03: Root Strength & Shed Ledger
  rootLedger: {
    flex: 1,
    backgroundColor: '#EFECE6',
    borderRadius: 24,
    paddingHorizontal: 15,
    paddingTop: 13,
    paddingBottom: 13,
    justifyContent: 'space-between',
  },
  rootHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  rootBigFraction: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 40,
    lineHeight: 38,
    color: '#1A1614',
  },
  rootMeta: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 13.5,
    color: '#6E655E',
    marginTop: 1,
  },
  shedColumn: {
    alignItems: 'flex-end',
  },
  shedLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 10,
    color: '#7A7068',
    marginBottom: 4,
  },
  shedPillsRow: {
    flexDirection: 'row',
    backgroundColor: '#E3DDD2',
    borderRadius: 999,
    padding: 3,
    gap: 2,
  },
  shedPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  shedPillActive: {
    backgroundColor: '#1A1614',
  },
  shedPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
    color: '#574E47',
  },
  shedPillTextActive: {
    color: '#FAF7F2',
  },
  rootList: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 6,
  },
  rootRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E4DFD4',
    borderRadius: 13,
    paddingHorizontal: 10,
    gap: 9,
  },
  rootRowDone: {
    backgroundColor: '#1A1614',
  },
  rootIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: 'rgba(26, 22, 20, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rootIconBoxDone: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  rootTextCol: {
    flex: 1,
    minWidth: 0,
  },
  rootRowTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 18,
    lineHeight: 20,
    color: '#1A1614',
  },
  rootRowTitleDone: {
    color: '#FAF7F2',
  },
  rootRowSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: '#6E655E',
  },
  rootRowSubDone: {
    color: 'rgba(250, 247, 242, 0.68)',
  },
  rootCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: 'rgba(26, 22, 20, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rootCheckDone: {
    backgroundColor: '#EFECE6',
    borderColor: '#EFECE6',
  },
});
