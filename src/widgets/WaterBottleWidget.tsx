'use no memo';
import React from 'react';
import { FlexWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import { generateWaterBottleSvg } from './waterBottleSvg';

export interface WaterBottleWidgetProps {
  waterLoggedMl?: number;
  waterTargetMl?: number;
  lastAddedAmount?: number;
  widgetWidth?: number;
  widgetHeight?: number;
}

/**
 * Native Android Home Screen (Phone Desktop) Water Bottle Widget.
 * Frosted glass card with glowing cyber-cyan rim, dynamically scaled smiling bottle,
 * and bold percentage indicator matching the approved glassmorphic design.
 *
 * Tapping anywhere on the widget adds 150ml and immediately updates the hydration level.
 */
export function WaterBottleWidget({
  waterLoggedMl = 0,
  waterTargetMl = 3000,
  widgetWidth,
  widgetHeight,
}: WaterBottleWidgetProps) {
  const percentage = Math.round((waterLoggedMl / (waterTargetMl || 3000)) * 100);
  const isGoalMet = percentage >= 100;

  // Compact 2x1 horizontal bottle sizing matching SleepTrackingWidget (120dp x 80dp)
  const h = widgetHeight && widgetHeight > 0 ? widgetHeight : 80;
  const bottleHeight = Math.min(Math.max(h - 20, 46), 64);
  const bottleWidth = Math.round(bottleHeight * 0.6);

  const bottleSvg = generateWaterBottleSvg(percentage, bottleWidth, bottleHeight);

  return (
    <FlexWidget
      clickAction="ADD_WATER_150ML"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'row',
        backgroundGradient: {
          from: isGoalMet ? '#143628' : '#142C38',
          to: isGoalMet ? '#081710' : '#081418',
          orientation: 'TL_BR',
        },
        borderColor: isGoalMet ? '#4AB87A' : '#4FA3E2',
        borderWidth: 1.5,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 8,
        paddingHorizontal: 10,
      }}
    >
      <SvgWidget svg={bottleSvg} style={{ width: bottleWidth, height: bottleHeight }} />
      <FlexWidget style={{ flex: 1, alignItems: 'flex-end', justifyContent: 'center', marginLeft: 6 }}>
        <TextWidget
          text={`${percentage}%`}
          style={{
            color: isGoalMet ? '#72ECA2' : '#7AD3FA',
            fontSize: 18,
            fontWeight: 'bold',
            textShadowColor: isGoalMet ? 'rgba(74, 184, 122, 0.7)' : 'rgba(122, 211, 250, 0.7)',
            textShadowRadius: 6,
          }}
        />
        <TextWidget
          text={`${waterLoggedMl}ml`}
          style={{
            color: isGoalMet ? '#A4E8BE' : '#9ECBE0',
            fontSize: 10,
            marginTop: 1,
          }}
        />
        <TextWidget
          text="Tap +150ml"
          style={{
            color: '#7EA2B5',
            fontSize: 9,
            marginTop: 2,
          }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}
