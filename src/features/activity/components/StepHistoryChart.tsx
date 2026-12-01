import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { StepSummary } from '../types/pedometer.types';
import { formatDayAbbr, isToday, getPastDates } from '../utils/stepDateUtils';
import { Colors } from '../../../theme/colors';
import { Typography } from '../../../theme/typography';

interface StepHistoryChartProps {
  history: StepSummary[];
  stepGoal: number;
}

export const StepHistoryChart: React.FC<StepHistoryChartProps> = ({
  history,
  stepGoal,
}) => {
  // Always display a full 7-day rolling window ending today
  const past7Dates = getPastDates(7);
  const byDate = new Map(history.map((item) => [item.date, item]));
  const displayItems: StepSummary[] = past7Dates.map(
    (date) =>
      byDate.get(date) || {
        date,
        steps: 0,
        stepGoal,
        goal: stepGoal,
        distanceMeters: 0,
        caloriesBurned: 0,
        activeMinutes: 0,
        source: 'device',
        updatedAt: '',
      }
  );
  const maxSteps = Math.max(stepGoal * 1.15, ...displayItems.map((d) => d.steps), 1000);
  const maxBarHeight = 96;
  const chartHeight = 148;
  const dayRowHeight = 22;

  const formatStepCount = (steps: number) => {
    if (steps >= 1000) {
      return `${(steps / 1000).toFixed(1)}k`;
    }
    return `${steps}`;
  };

  return (
    <View style={styles.container}>
      <View style={styles.chartHeader}>
        <Text style={styles.title} numberOfLines={1}>Weekly Step Volume</Text>
        <Text style={styles.goalLabel} numberOfLines={1}>Goal: {stepGoal.toLocaleString()} steps</Text>
      </View>

      <View style={[styles.barsWrapper, { height: chartHeight }]}>
        {/* Subtle horizontal goal line */}
        <View
          style={[
            styles.goalLine,
            {
              bottom: dayRowHeight + Math.min((stepGoal / maxSteps) * maxBarHeight, maxBarHeight),
            },
          ]}
        />

        {displayItems.map((item) => {
          const isItemToday = isToday(item.date);
          const barHeight = Math.max(
            6,
            Math.min((item.steps / maxSteps) * maxBarHeight, maxBarHeight)
          );
          const goalMet = item.steps >= stepGoal && item.steps > 0;

          return (
            <View key={item.date} style={styles.barColumn}>
              <View style={styles.track}>
                <Text style={styles.barValueText} numberOfLines={1}>
                  {item.steps > 0 ? formatStepCount(item.steps) : '0'}
                </Text>
                <View
                  style={[
                    styles.bar,
                    { height: barHeight },
                    isItemToday
                      ? styles.barToday
                      : goalMet
                      ? styles.barGoalMet
                      : styles.barNormal,
                  ]}
                />
              </View>

              <Text
                style={[
                  styles.dayLabel,
                  isItemToday && styles.dayLabelToday,
                ]}
              >
                {formatDayAbbr(item.date)}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#171B18',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#242A25',
    marginVertical: 12,
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  goalLabel: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  barsWrapper: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    position: 'relative',
  },
  goalLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 113, 95, 0.4)',
    borderStyle: 'dashed',
    zIndex: 1,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
    zIndex: 2,
  },
  barValueText: {
    color: Colors.textSecondary,
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginBottom: 4,
    textAlign: 'center',
  },
  track: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  bar: {
    width: 14,
    borderRadius: 7,
  },
  barToday: {
    backgroundColor: Colors.coralCTA,
  },
  barGoalMet: {
    backgroundColor: '#4AB87A',
  },
  barNormal: {
    backgroundColor: '#2E3831',
  },
  dayLabel: {
    color: Colors.textSecondary,
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
    marginTop: 6,
  },
  dayLabelToday: {
    color: Colors.coralCTA,
    fontFamily: Typography.fontFamilies.sansBold,
  },
});
