import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Typography } from '../../../theme/typography';

interface DailyProgressHeroCardProps {
  progressPercent: number;
  caloriesBurned: number;
  exerciseMinutes: number;
  dateLabel?: string;
  onPress?: () => void;
}

const DIGIT_DOTS: Record<string, string[]> = {
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['01110', '10001', '00001', '00110', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDefaultDate(): string {
  const now = new Date();
  return `${DAYS_SHORT[now.getDay()]}, ${now.getDate()} ${MONTHS_SHORT[now.getMonth()]}`;
}

const TOTAL_TICKS = 38;

const DotMatrixNumber: React.FC<{ valueText: string }> = ({ valueText }) => {
  const chars = valueText.split('');
  const dotR = 3.2;
  const colStep = 9.2;
  const rowStep = 9.2;
  const digitW = 4 * colStep + dotR * 2;
  const digitGap = 11;
  const decimalW = 8;

  let cursorX = 0;
  const circles: { key: string; cx: number; cy: number; r: number }[] = [];

  chars.forEach((ch, charIdx) => {
    if (ch === '.') {
      circles.push({
        key: `dot_${charIdx}`,
        cx: cursorX + decimalW / 2 - 1,
        cy: 6 * rowStep + dotR,
        r: 3.5,
      });
      cursorX += decimalW + 5;
      return;
    }

    const matrix = DIGIT_DOTS[ch];
    if (!matrix) return;

    for (let r = 0; r < 7; r++) {
      const rowStr = matrix[r];
      for (let c = 0; c < 5; c++) {
        if (rowStr[c] === '1') {
          circles.push({
            key: `d_${charIdx}_${r}_${c}`,
            cx: cursorX + dotR + c * colStep,
            cy: dotR + r * rowStep,
            r: dotR,
          });
        }
      }
    }
    cursorX += digitW + digitGap;
  });

  const totalWidth = Math.max(10, cursorX - digitGap);
  const totalHeight = 6 * rowStep + dotR * 2;

  return (
    <Svg width={totalWidth} height={totalHeight} viewBox={`0 0 ${totalWidth} ${totalHeight}`}>
      {circles.map((dot) => (
        <Circle key={dot.key} cx={dot.cx} cy={dot.cy} r={dot.r} fill="#FFFFFF" />
      ))}
    </Svg>
  );
};

export const DailyProgressHeroCard: React.FC<DailyProgressHeroCardProps> = ({
  progressPercent,
  caloriesBurned,
  exerciseMinutes,
  dateLabel,
  onPress,
}) => {
  const clampedPct = Math.max(0, Math.min(100, Number.isFinite(progressPercent) ? progressPercent : 0));
  const formattedPct = clampedPct.toFixed(1);
  const activeTickIdx =
    clampedPct <= 0 ? 0 : Math.min(TOTAL_TICKS - 1, Math.round((clampedPct / 100) * (TOTAL_TICKS - 1)));
  const resolvedDate = dateLabel || formatDefaultDate();

  // Header small arc geometry (open gap on the right side like reference)
  const iconSize = 16;
  const iconR = 6.2;
  const iconCircumference = 2 * Math.PI * iconR;
  const arcFraction = 0.78;
  const arcOffset = iconCircumference * (1 - arcFraction);

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.outerWrap, pressed && onPress && styles.pressed]}
    >
      <LinearGradient
        colors={['#271913', '#442416', '#8D3C19', '#CC5F26', '#E07233']}
        locations={[0, 0.25, 0.56, 0.84, 1]}
        start={{ x: 0.14, y: 0 }}
        end={{ x: 0.62, y: 1 }}
        style={styles.card}
      >
        {/* Soft warm glow wash centered near lower third */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id="warmGlow" cx="56%" cy="88%" rx="65%" ry="55%">
                <Stop offset="0%" stopColor="#FF8E47" stopOpacity="0.48" />
                <Stop offset="55%" stopColor="#D8652B" stopOpacity="0.16" />
                <Stop offset="100%" stopColor="#271913" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="100" fill="url(#warmGlow)" />
          </Svg>
        </View>

        {/* Top Header Row */}
        <View style={styles.headerRow}>
          <View style={styles.titleLeft}>
            <View style={styles.ringBadge}>
              <Svg width={iconSize} height={iconSize} style={{ transform: [{ rotate: '28deg' }] }}>
                <Circle
                  cx={iconSize / 2}
                  cy={iconSize / 2}
                  r={iconR}
                  stroke="rgba(255,255,255,0.92)"
                  strokeWidth={1.7}
                  strokeDasharray={`${iconCircumference} ${iconCircumference}`}
                  strokeDashoffset={arcOffset}
                  strokeLinecap="round"
                  fill="none"
                />
              </Svg>
            </View>
            <Text style={styles.cardTitle}>Daily Progress</Text>
          </View>

          <View style={styles.datePill}>
            <Text style={styles.datePillText}>{resolvedDate}</Text>
          </View>
        </View>

        {/* Center Big Dot-Matrix Readout */}
        <View style={styles.centerRow}>
          <DotMatrixNumber valueText={formattedPct} />
          <Text style={styles.percentSign}>%</Text>
        </View>

        {/* Bottom Stats Row */}
        <View style={styles.statsRow}>
          <View style={styles.statLeft}>
            <Text style={styles.statValueLine}>
              {Math.max(0, Math.round(caloriesBurned)).toLocaleString()}{' '}
              <Text style={styles.statUnit}>kcal</Text>
            </Text>
            <Text style={styles.statLabel}>Calories burned</Text>
          </View>

          <View style={styles.statRight}>
            <Text style={styles.statValueLine}>
              {Math.max(0, Math.round(exerciseMinutes))}{' '}
              <Text style={styles.statUnit}>min</Text>
            </Text>
            <Text style={styles.statLabel}>Exercise time</Text>
          </View>
        </View>

        {/* Segmented Tick Progress Bar */}
        <View style={styles.ticksRow}>
          {Array.from({ length: TOTAL_TICKS }).map((_, idx) => {
            const isMarker = idx === activeTickIdx;
            const isFilled = clampedPct > 0 && idx < activeTickIdx;
            if (isMarker) {
              return (
                <View
                  key={idx}
                  style={[
                    styles.tickMarker,
                    clampedPct <= 0 && styles.tickMarkerZero,
                  ]}
                />
              );
            }
            return (
              <View
                key={idx}
                style={[
                  styles.tick,
                  isFilled ? styles.tickFilled : styles.tickEmpty,
                ]}
              />
            );
          })}
        </View>
      </LinearGradient>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    borderRadius: 26,
    marginBottom: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 6,
  },
  pressed: {
    opacity: 0.94,
    transform: [{ scale: 0.99 }],
  },
  card: {
    borderRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 198, 162, 0.14)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  ringBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  cardTitle: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 15,
    color: 'rgba(255, 255, 255, 0.94)',
    letterSpacing: -0.1,
  },
  datePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.13)',
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  datePillText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.92)',
  },
  centerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginTop: 22,
    marginBottom: 22,
  },
  percentSign: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 22,
    color: 'rgba(255, 255, 255, 0.9)',
    marginLeft: 5,
    marginBottom: -2,
    includeFontPadding: false,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  statLeft: {
    alignItems: 'flex-start',
  },
  statRight: {
    alignItems: 'flex-end',
  },
  statValueLine: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 19,
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  statUnit: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.86)',
  },
  statLabel: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.74)',
    marginTop: 2,
  },
  ticksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 26,
  },
  tick: {
    width: 3,
    height: 20,
    borderRadius: 1.5,
  },
  tickFilled: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  tickEmpty: {
    backgroundColor: 'rgba(42, 16, 6, 0.34)',
  },
  tickMarker: {
    width: 9,
    height: 25,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  tickMarkerZero: {
    backgroundColor: 'rgba(255, 255, 255, 0.5)',
  },
});
