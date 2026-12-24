'use no memo';
import React from 'react';
import { FlexWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import { generateFoodScannerSvg } from './foodScannerSvg';

export interface FoodScannerWidgetProps {
  caloriesLogged?: number;
  caloriesTarget?: number;
  widgetWidth?: number;
  widgetHeight?: number;
}

/**
 * Native Android Home Screen (Phone Desktop) Food Scanner Widget.
 * Compact 2x1 card matching SleepTrackingWidget and WaterBottleWidget dimensions.
 * Tapping launches HealthFreak directly into the AI Meal Scanner.
 */
export function FoodScannerWidget({
  caloriesLogged = 0,
  caloriesTarget = 2200,
}: FoodScannerWidgetProps) {
  const scannerCoralSvg = generateFoodScannerSvg('#FF715F', 15);
  const scannerWhiteSvg = generateFoodScannerSvg('#FFFFFF', 13);
  const hasCalories = caloriesLogged > 0;

  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'healthfreak://meal-scanner' }}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundGradient: {
          from: '#1E2320',
          to: '#101412',
          orientation: 'TL_BR',
        },
        borderColor: 'rgba(255, 113, 95, 0.45)',
        borderWidth: 1.5,
        borderRadius: 20,
        padding: 10,
        justifyContent: 'space-between',
      }}
    >
      {/* Top row: Scanner icon + Calories */}
      <FlexWidget
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: 'match_parent',
        }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <SvgWidget svg={scannerCoralSvg} style={{ width: 15, height: 15 }} />
          <TextWidget
            text={hasCalories ? `${caloriesLogged} kcal` : 'AI Scan'}
            style={{
              color: '#FFFFFF',
              fontSize: 15,
              fontWeight: 'bold',
              marginLeft: 6,
            }}
          />
        </FlexWidget>

        <TextWidget
          text={hasCalories ? `/${caloriesTarget}` : 'Food'}
          style={{
            color: '#9EB0A3',
            fontSize: 10,
          }}
        />
      </FlexWidget>

      {/* Action Button: SCAN MEAL */}
      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: 'healthfreak://meal-scanner' }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#3A2320',
          borderColor: '#FF715F',
          borderWidth: 1,
          borderRadius: 12,
          
          paddingVertical: 8,
          paddingHorizontal: 10,
          width: 'match_parent',
        }}
      >
        <SvgWidget svg={scannerWhiteSvg} style={{ width: 13, height: 13 }} />
        <TextWidget
          text="Scan Meal"
          style={{
            color: '#FFFFFF',
            fontSize: 12,
            fontWeight: 'bold',
            marginLeft: 5,
          }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}
