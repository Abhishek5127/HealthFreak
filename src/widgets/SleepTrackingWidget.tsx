'use no memo';
import React from 'react';
import { FlexWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import { SleepWidgetData } from './widgetStorage';
import {
  generateMoonSvg,
  generateSunSvg,
  generateBedSvg,
} from './sleepWidgetSvg';

export interface SleepTrackingWidgetProps {
  state?: SleepWidgetData;
  widgetWidth?: number;
  widgetHeight?: number;
}

/**
 * Native Android Home Screen (Phone Desktop) Sleep Tracking Widget.
 *
 * Provides instant 1-tap sleep tracking directly from the phone launcher:
 * - At night: Tap "Going to Bed" to start tracking sleep.
 * - In the morning: Tap "I Woke Up" to complete tracking and view duration & recovery.
 *
 * Fully synchronized in real-time with the in-app HealthFreak sleep tracker.
 */
export function SleepTrackingWidget({
  state,
  widgetWidth,
  widgetHeight,
}: SleepTrackingWidgetProps) {
  const isSleeping = state?.isSleeping ?? false;
  const duration = state?.durationMinutes ?? 0;
  const hours = Math.floor(duration / 60);
  const mins = duration % 60;
  const hasLogged = duration > 0;

  const durationText = hasLogged
    ? hours > 0
      ? `${hours}h ${mins}m`
      : `${mins}m`
    : 'No sleep';

  const bedtimeFormatted = state?.bedtimeIso
    ? new Date(state.bedtimeIso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '--:--';

  const recoveryScore = state?.recoveryScore ?? 0;

  const moonSvg = generateMoonSvg('#7AE69E', 15);
  const moonWhiteSvg = generateMoonSvg('#FFFFFF', 13);
  const sunSvg = generateSunSvg('#FFFFFF', 13);
  const bedSvg = generateBedSvg('#7AE69E', 15);

  if (isSleeping) {
    // -------------------------------------------------------------
    // ACTIVE NIGHT / SLEEP IN PROGRESS MODE (Compact & Simplified)
    // -------------------------------------------------------------
    return (
      <FlexWidget
        style={{
          height: 'match_parent',
          width: 'match_parent',
          backgroundGradient: {
            from: '#16241C',
            to: '#0B120E',
            orientation: 'TL_BR',
          },
          borderColor: '#4B7761',
          borderWidth: 1.5,
          borderRadius: 20,
          padding: 10,
          justifyContent: 'space-between',
        }}
      >
        {/* Top row: Moon + Status + Bedtime */}
        <FlexWidget
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: 'match_parent',
          }}
        >
          <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
            <SvgWidget svg={moonSvg} style={{ width: 15, height: 15 }} />
            <TextWidget
              text="Sleeping"
              style={{
                color: '#7AE69E',
                fontSize: 13,
                fontWeight: 'bold',
                marginLeft: 5,
              }}
            />
          </FlexWidget>

          <TextWidget
            text={bedtimeFormatted}
            style={{
              color: '#A8B5AB',
              fontSize: 11,
            }}
          />
        </FlexWidget>

        {/* Action Button: I WOKE UP */}
        <FlexWidget
          clickAction="WAKE_UP"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#4B7761',
            borderColor: '#7AE69E',
            borderWidth: 1,
            borderRadius: 12,
            paddingVertical: 8,
            paddingHorizontal: 10,
            width: 'match_parent',
          }}
        >
          <SvgWidget svg={sunSvg} style={{ width: 13, height: 13 }} />
          <TextWidget
            text="I Woke Up"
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

  // ---------------------------------------------------------------
  // NORMAL DAYTIME / AWAKE MODE (Compact & Simplified)
  // ---------------------------------------------------------------
  return (
    <FlexWidget
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundGradient: {
          from: '#1E2320',
          to: '#101412',
          orientation: 'TL_BR',
        },
        borderColor: 'rgba(75, 119, 97, 0.4)',
        borderWidth: 1.5,
        borderRadius: 20,
        padding: 10,
        justifyContent: 'space-between',
      }}
    >
      {/* Top row: Bed icon + Duration + Recovery % */}
      <FlexWidget
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: 'match_parent',
        }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <SvgWidget svg={bedSvg} style={{ width: 15, height: 15 }} />
          <TextWidget
            text={durationText}
            style={{
              color: '#FFFFFF',
              fontSize: 16,
              fontWeight: 'bold',
              marginLeft: 6,
            }}
          />
        </FlexWidget>

        {hasLogged && recoveryScore > 0 ? (
          <TextWidget
            text={`${recoveryScore}%`}
            style={{
              color: '#7AE69E',
              fontSize: 12,
              fontWeight: 'bold',
            }}
          />
        ) : (
          <TextWidget
            text="Sleep"
            style={{
              color: '#738276',
              fontSize: 11,
            }}
          />
        )}
      </FlexWidget>

      {/* Action Button: GOING TO BED */}
      <FlexWidget
        clickAction="START_SLEEP"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#27382F',
          borderColor: '#4B7761',
          borderWidth: 1,
          borderRadius: 12,
          paddingVertical: 8,
          paddingHorizontal: 10,
          width: 'match_parent',
        }}
      >
        <SvgWidget svg={moonWhiteSvg} style={{ width: 13, height: 13 }} />
        <TextWidget
          text="Going to Bed"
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
