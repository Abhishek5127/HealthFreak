import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  GestureDetector,
  NativeGesture,
  usePanGesture,
} from 'react-native-gesture-handler';
import { SharedValue, runOnJS } from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Check, Moon, Sun } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import { playWatchTickSound } from '../../utils/watchTickSound';
import {
  SpfTimerConfig,
  formatSpfDuration,
  getSpfRemainingMinutes,
} from '../../services/skincareReminderService';
import { SkincarePhase, SkincareStepItem } from './skincareRoutineData';

/* -------------------------------------------------------------------------- */
/* Concept 02: Golden-Hour Interactive UV & SPF Reapply Arc Dial              */
/* -------------------------------------------------------------------------- */

interface SunShieldDialProps {
  width: number;
  height: number;
  initialMinutes: number;
  spfConfig: SpfTimerConfig;
  isActive?: boolean;
  outerScrollGesture?: NativeGesture;
  isInteractiveDragSv?: SharedValue<number>;
  onChangeMinutes: (minutes: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
}

const SPF_MIN_MINUTES = 60;
const SPF_MAX_MINUTES = 240;

export const SunShieldDialFace: React.FC<SunShieldDialProps> = ({
  width,
  height,
  initialMinutes,
  spfConfig,
  isActive = true,
  outerScrollGesture,
  isInteractiveDragSv,
  onChangeMinutes,
  onDragStateChange,
}) => {
  const [minutes, setMinutes] = useState<number>(
    Math.max(SPF_MIN_MINUTES, Math.min(SPF_MAX_MINUTES, initialMinutes || 120))
  );
  const [draggingVisual, setDraggingVisual] = useState<boolean>(false);
  const lastStepRef = useRef<number>(Math.round(minutes / 15));
  const boxRef = useRef<any>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: width / 2, y: height * 0.58 });
  const isDraggingRef = useRef<boolean>(false);

  const onChangeRef = useRef(onChangeMinutes);
  const onDragRef = useRef(onDragStateChange);
  useEffect(() => {
    onChangeRef.current = onChangeMinutes;
    onDragRef.current = onDragStateChange;
  }, [onChangeMinutes, onDragStateChange]);

  const measureCenter = useCallback(() => {
    const node = boxRef.current;
    if (Platform.OS === 'web' && node?.getBoundingClientRect) {
      const rect = node.getBoundingClientRect();
      if (rect && rect.width > 0) {
        centerRef.current = {
          x: rect.left + rect.width * 0.5,
          y: rect.top + rect.height * 0.58,
        };
        return;
      }
    }
    node?.measureInWindow?.((x: number, y: number, w: number, h: number) => {
      if (w > 0 && h > 0) {
        centerRef.current = { x: x + w * 0.5, y: y + h * 0.58 };
      }
    });
  }, []);

  const applyAngleDelta = useCallback((dx: number, dy: number) => {
    // Top semi-circle sweep from -120 deg (left) -> 0 deg (top) -> +120 deg (right)
    let angleDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    angleDeg = Math.max(-120, Math.min(120, angleDeg));

    const ratio = (angleDeg + 120) / 240;
    const rawMins = SPF_MIN_MINUTES + ratio * (SPF_MAX_MINUTES - SPF_MIN_MINUTES);
    const snapped = Math.max(
      SPF_MIN_MINUTES,
      Math.min(SPF_MAX_MINUTES, Math.round(rawMins / 15) * 15)
    );
    const stepIdx = Math.round(snapped / 15);
    if (stepIdx !== lastStepRef.current) {
      lastStepRef.current = stepIdx;
      playWatchTickSound();
      setMinutes(snapped);
      onChangeRef.current(snapped);
    }
  }, []);

  const beginNativeDialDrag = useCallback(
    (localX: number, localY: number) => {
      if (!isActive) return;
      isDraggingRef.current = true;
      setDraggingVisual(true);
      onDragRef.current?.(true);
      applyAngleDelta(localX - width * 0.5, localY - height * 0.58);
    },
    [applyAngleDelta, height, isActive, width]
  );

  const moveNativeDialDrag = useCallback(
    (localX: number, localY: number) => {
      if (!isActive || !isDraggingRef.current) return;
      applyAngleDelta(localX - width * 0.5, localY - height * 0.58);
    },
    [applyAngleDelta, height, isActive, width]
  );

  const endNativeDialDrag = useCallback(() => {
    isDraggingRef.current = false;
    setDraggingVisual(false);
    onDragRef.current?.(false);
  }, []);

  useEffect(() => {
    if (!isActive && isDraggingRef.current) {
      isDraggingRef.current = false;
      setDraggingVisual(false);
      isInteractiveDragSv?.set(0);
      onDragRef.current?.(false);
    }
    return () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        isInteractiveDragSv?.set(0);
        onDragRef.current?.(false);
      }
    };
  }, [isActive, isInteractiveDragSv]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onWinMove = (ev: PointerEvent) => {
      if (!isDraggingRef.current) return;
      ev.preventDefault();
      applyAngleDelta(ev.clientX - centerRef.current.x, ev.clientY - centerRef.current.y);
    };
    const onWinEnd = () => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      setDraggingVisual(false);
      isInteractiveDragSv?.set(0);
      onDragRef.current?.(false);
    };
    window.addEventListener('pointermove', onWinMove, { passive: false });
    window.addEventListener('pointerup', onWinEnd);
    window.addEventListener('pointercancel', onWinEnd);
    return () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinEnd);
      window.removeEventListener('pointercancel', onWinEnd);
    };
  }, [applyAngleDelta, isInteractiveDragSv]);

  const handleWebPointerDown = (ev: {
    nativeEvent?: { clientX?: number; clientY?: number; pointerId?: number };
    clientX?: number;
    clientY?: number;
    pointerId?: number;
    currentTarget?: { setPointerCapture?: (id: number) => void };
    preventDefault?: () => void;
    stopPropagation?: () => void;
  }) => {
    if (!isActive) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    const pid = ev.nativeEvent?.pointerId ?? ev.pointerId;
    if (typeof pid === 'number') {
      try {
        ev.currentTarget?.setPointerCapture?.(pid);
      } catch {}
    }
    const px = ev.nativeEvent?.clientX ?? ev.clientX ?? 0;
    const py = ev.nativeEvent?.clientY ?? ev.clientY ?? 0;
    isDraggingRef.current = true;
    setDraggingVisual(true);
    isInteractiveDragSv?.set(1);
    onDragRef.current?.(true);
    measureCenter();
    applyAngleDelta(px - centerRef.current.x, py - centerRef.current.y);
  };

  const dialPanGesture = usePanGesture({
    enabled: isActive && Platform.OS !== 'web',
    minDistance: 0,
    maxPointers: 1,
    shouldCancelWhenOutside: false,
    ...(outerScrollGesture ? { block: outerScrollGesture } : {}),
    onTouchesDown: () => {
      'worklet';
      if (isInteractiveDragSv) isInteractiveDragSv.set(1);
    },
    onBegin: (e) => {
      'worklet';
      if (isInteractiveDragSv) isInteractiveDragSv.set(1);
      runOnJS(beginNativeDialDrag)(e.x, e.y);
    },
    onUpdate: (e) => {
      'worklet';
      if (isInteractiveDragSv) isInteractiveDragSv.set(1);
      runOnJS(moveNativeDialDrag)(e.x, e.y);
    },
    onFinalize: () => {
      'worklet';
      if (isInteractiveDragSv) isInteractiveDragSv.set(0);
      runOnJS(endNativeDialDrag)();
    },
  });

  const cx = width / 2;
  const cy = height * 0.58;
  const radius = Math.min(width, height) * 0.37;
  const ratio = (minutes - SPF_MIN_MINUTES) / (SPF_MAX_MINUTES - SPF_MIN_MINUTES);
  const knobAngleRad = ((-120 + ratio * 240) * Math.PI) / 180;
  const knobX = cx + radius * Math.sin(knobAngleRad);
  const knobY = cy - radius * Math.cos(knobAngleRad);

  const ticks = useMemo(() => {
    return Array.from({ length: 25 }).map((_, i) => {
      const tRatio = i / 24;
      const rad = ((-120 + tRatio * 240) * Math.PI) / 180;
      const isMajor = i % 6 === 0;
      const outer = radius + (isMajor ? 10 : 6);
      const inner = radius - 3;
      return {
        i,
        isMajor,
        active: tRatio <= ratio + 0.001,
        x1: cx + inner * Math.sin(rad),
        y1: cy - inner * Math.cos(rad),
        x2: cx + outer * Math.sin(rad),
        y2: cy - outer * Math.cos(rad),
      };
    });
  }, [cx, cy, radius, ratio]);

  const startArcRad = (-120 * Math.PI) / 180;
  const sx = cx + radius * Math.sin(startArcRad);
  const sy = cy - radius * Math.cos(startArcRad);
  const arcSpanDeg = ratio * 240;
  const largeArcFlag = arcSpanDeg > 180 ? 1 : 0;
  const activeArcPath =
    ratio > 0.01
      ? `M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(
          1
        )} 0 ${largeArcFlag} 1 ${knobX.toFixed(1)} ${knobY.toFixed(1)}`
      : '';

  const remainingMin = getSpfRemainingMinutes(spfConfig);

  return (
    <View
      ref={boxRef}
      onLayout={() => measureCenter()}
      style={[styles.dialRoot, { width, height }]}
    >
      <View style={styles.dialTopLabelRow} pointerEvents="none">
        <Text style={styles.dialEyebrow}>UV Shield Cadence</Text>
        <Text style={styles.dialStatusText}>
          {remainingMin > 0
            ? `${formatSpfDuration(remainingMin)} left`
            : 'Ready to apply'}
        </Text>
      </View>

      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={width} height={height}>
          {ticks.map((t) => (
            <Line
              key={t.i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={t.active ? '#FBBF24' : 'rgba(255, 250, 240, 0.22)'}
              strokeWidth={t.isMajor ? 2.6 : 1.4}
              strokeLinecap="round"
            />
          ))}
          {activeArcPath ? (
            <Path
              d={activeArcPath}
              stroke="#F59E0B"
              strokeWidth={3.5}
              strokeLinecap="round"
              fill="none"
            />
          ) : null}
          <Circle cx={knobX} cy={knobY} r={10} fill="#FFFDF9" />
          <Circle cx={knobX} cy={knobY} r={4} fill="#D97706" />
        </Svg>
      </View>

      <View pointerEvents="none" style={[styles.dialCenterTextWrap, { top: cy - 30 }]}>
        <Text style={styles.dialCenterBig}>Every {formatSpfDuration(minutes)}</Text>
        <Text style={styles.dialCenterSub}>Drag arc · 1h to 4h</Text>
      </View>

      {isActive ? (
        Platform.OS === 'web' ? (
          <View
            {...({
              onPointerDown: handleWebPointerDown,
              onTouchStart: (e: { stopPropagation?: () => void }) => {
                e.stopPropagation?.();
                isInteractiveDragSv?.set(1);
                onDragRef.current?.(true);
              },
              onTouchMove: (e: {
                preventDefault?: () => void;
                stopPropagation?: () => void;
              }) => {
                e.preventDefault?.();
                e.stopPropagation?.();
              },
              onWheel: (e: { stopPropagation?: () => void }) => {
                e.stopPropagation?.();
              },
            } as object)}
            style={[
              styles.dialHitArea,
              {
                cursor: draggingVisual ? 'grabbing' : 'grab',
                touchAction: 'none',
                userSelect: 'none',
              } as object,
            ]}
          />
        ) : (
          <GestureDetector gesture={dialPanGesture} touchAction="none">
            <View style={styles.dialHitArea} />
          </GestureDetector>
        )
      ) : null}
    </View>
  );
};

/* -------------------------------------------------------------------------- */
/* Concept 03: Warm Porcelain & Obsidian Interactive 4-Step Vanity Ledger      */
/* -------------------------------------------------------------------------- */

interface PorcelainLedgerExpandedProps {
  phase: SkincarePhase;
  skinTypeLabel: string;
  steps: SkincareStepItem[];
  doneMap: Record<string, boolean>;
  onChangePhase: (phase: SkincarePhase) => void;
  onToggleStep: (stepId: string) => void;
}

export const PorcelainLedgerExpanded: React.FC<PorcelainLedgerExpandedProps> = ({
  phase,
  skinTypeLabel,
  steps,
  doneMap,
  onChangePhase,
  onToggleStep,
}) => {
  const doneCount = steps.filter((s) => Boolean(doneMap[s.id])).length;

  return (
    <View style={styles.ledgerRoot}>
      <View style={styles.ledgerHeaderRow}>
        <View>
          <Text style={styles.ledgerBigCount}>
            {doneCount}/{steps.length}
          </Text>
          <Text style={styles.ledgerMeta}>{skinTypeLabel}</Text>
        </View>

        <View style={styles.phaseSegmentWrap}>
          {(['AM', 'PM'] as SkincarePhase[]).map((p) => {
            const active = phase === p;
            return (
              <Pressable
                key={p}
                onPress={(e) => {
                  e.stopPropagation?.();
                  onChangePhase(p);
                }}
                style={[styles.phaseSegBtn, active && styles.phaseSegBtnActive]}
              >
                {p === 'AM' ? (
                  <Sun size={11} color={active ? '#F5F1E8' : '#57534E'} strokeWidth={2.2} />
                ) : (
                  <Moon size={11} color={active ? '#F5F1E8' : '#57534E'} strokeWidth={2.2} />
                )}
                <Text
                  style={[styles.phaseSegText, active && styles.phaseSegTextActive]}
                >
                  {p}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.ledgerList}>
        {steps.map((step) => {
          const isDone = Boolean(doneMap[step.id]);
          return (
            <Pressable
              key={step.id}
              onPress={(e) => {
                e.stopPropagation?.();
                onToggleStep(step.id);
              }}
              style={({ pressed }) => [
                styles.ledgerRowStrip,
                isDone && styles.ledgerRowStripDone,
                pressed && { transform: [{ scale: 0.985 }] },
              ]}
            >
              <Text
                style={[
                  styles.ledgerRowIndex,
                  isDone && styles.ledgerRowIndexDone,
                ]}
              >
                {step.stepNumber}
              </Text>

              <View style={styles.ledgerRowTextCol}>
                <Text
                  style={[
                    styles.ledgerRowTitle,
                    isDone && styles.ledgerRowTitleDone,
                  ]}
                  numberOfLines={1}
                >
                  {step.fullTitle}
                </Text>
                <Text
                  style={[
                    styles.ledgerRowSub,
                    isDone && styles.ledgerRowSubDone,
                  ]}
                  numberOfLines={1}
                >
                  {step.waitSeconds}
                </Text>
              </View>

              <View
                style={[
                  styles.ledgerCheckCircle,
                  isDone && styles.ledgerCheckCircleDone,
                ]}
              >
                {isDone ? (
                  <Check size={12} color="#141210" strokeWidth={2.8} />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  dialRoot: {
    backgroundColor: '#120C06',
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 24,
  },
  dialTopLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 15,
    paddingHorizontal: 18,
  },
  dialEyebrow: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: 'rgba(255, 245, 230, 0.78)',
  },
  dialStatusText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FCD34D',
  },
  dialCenterTextWrap: {
    position: 'absolute',
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  dialCenterBig: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 30,
    lineHeight: 33,
    color: '#FFFDF9',
  },
  dialCenterSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    color: 'rgba(255, 243, 224, 0.56)',
    marginTop: 3,
  },
  dialHitArea: {
    position: 'absolute',
    top: 42,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
  },

  // Concept 03 Expanded Ledger
  ledgerRoot: {
    flex: 1,
    backgroundColor: '#F5F1E8',
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    justifyContent: 'space-between',
  },
  ledgerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  ledgerBigCount: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 40,
    lineHeight: 38,
    color: '#141210',
  },
  ledgerMeta: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 14,
    color: '#6B655D',
    marginTop: 1,
  },
  phaseSegmentWrap: {
    flexDirection: 'row',
    backgroundColor: '#E8E2D5',
    borderRadius: 999,
    padding: 3,
    gap: 2,
  },
  phaseSegBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  phaseSegBtnActive: {
    backgroundColor: '#141210',
  },
  phaseSegText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#57534E',
  },
  phaseSegTextActive: {
    color: '#F5F1E8',
  },
  ledgerList: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 6,
  },
  ledgerRowStrip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EAE4D7',
    borderRadius: 13,
    paddingHorizontal: 12,
    gap: 10,
  },
  ledgerRowStripDone: {
    backgroundColor: '#141210',
  },
  ledgerRowIndex: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 16,
    color: '#78716C',
    width: 22,
  },
  ledgerRowIndexDone: {
    color: '#D6CEC0',
  },
  ledgerRowTextCol: {
    flex: 1,
    minWidth: 0,
  },
  ledgerRowTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 19,
    lineHeight: 21,
    color: '#141210',
  },
  ledgerRowTitleDone: {
    color: '#FAF7F2',
  },
  ledgerRowSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 10.5,
    color: '#78716C',
  },
  ledgerRowSubDone: {
    color: 'rgba(250, 247, 242, 0.66)',
  },
  ledgerCheckCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: 'rgba(20, 18, 16, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ledgerCheckCircleDone: {
    backgroundColor: '#F5F1E8',
    borderColor: '#F5F1E8',
  },
});
