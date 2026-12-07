import React from 'react';
import {
  Pressable,
  Text,
  StyleSheet,
  View,
  ActivityIndicator,
  StyleProp,
  ViewStyle,
  TextStyle,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { ChevronsUpDown } from 'lucide-react-native';

const GRAIN_TEXTURE = require('../../../assets/images/glass_grain_texture.png');

export type IOSGlassVariant = 'frostedDark' | 'frostedOlive' | 'frostedCoral' | 'frostedEmerald';

export interface IOSControlCenterGlassButtonProps {
  /** Text label displayed in the center of the capsule */
  title?: string;
  /** Primary icon rendered inside the circular glass pod on the left */
  icon?: React.ReactNode;
  /** Right accessory indicator (defaults to iOS-style vertical chevrons) */
  rightIndicator?: React.ReactNode;
  /** Hide the right indicator icon */
  hideRightIndicator?: boolean;
  /** Glass theme variant */
  variant?: IOSGlassVariant;
  /** Press handler */
  onPress?: () => void;
  /** Loading state with spinner */
  loading?: boolean;
  /** Custom text to display during loading */
  loadingText?: string;
  /** Disabled state */
  disabled?: boolean;
  /** Custom capsule height (defaults to 62px) */
  height?: number;
  /** Container style overrides */
  style?: StyleProp<ViewStyle>;
  /** Label text style overrides */
  textStyle?: StyleProp<TextStyle>;
  /** Optional custom children to replace default layout */
  children?: React.ReactNode;
  /** Accessibility / Test ID */
  testID?: string;
}

/**
 * Authentic Apple iOS Control Center Frosted Glass Capsule Button:
 * - Pill capsule geometry with circular inset frosted glass icon puck
 * - Real optical blur substrate via expo-blur (BlurView)
 * - Micro-etched sandblasted frosted grain noise layer
 * - Optical specular rim highlight with brighter top edge reflection
 * - Inset 3D specular curvature caps from physical lens reflection maps
 * - Tactile Apple spring physics with light haptic feedback
 */
export const IOSControlCenterGlassButton: React.FC<IOSControlCenterGlassButtonProps> = ({
  title,
  icon,
  rightIndicator,
  hideRightIndicator = false,
  variant = 'frostedDark',
  onPress,
  loading = false,
  loadingText,
  disabled = false,
  height = 62,
  style,
  textStyle,
  children,
  testID,
}) => {
  const scale = useSharedValue(1);

  const handlePressIn = () => {
    if (disabled || loading) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
    scale.value = withTiming(0.965, {
      duration: 90,
      easing: Easing.out(Easing.ease),
    });
  };

  const handlePressOut = () => {
    if (disabled || loading) return;
    scale.value = withSpring(1, {
      damping: 15,
      stiffness: 260,
      mass: 0.6,
    });
  };

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const borderRadius = height / 2;
  const innerRadius = Math.max(0, borderRadius - 1);
  const iconPodSize = Math.min(44, Math.max(height - 14, 30));

  return (
    <Animated.View
      style={[
        styles.shadowContainer,
        { height, borderRadius },
        animatedStyle,
        style,
      ]}
    >
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        unstable_pressDelay={0}
        android_disableSound={true}
        disabled={disabled || loading}
        style={[
          styles.container,
          { height, borderRadius },
          variant === 'frostedDark' && styles.borderDark,
          variant === 'frostedOlive' && styles.borderOlive,
          variant === 'frostedCoral' && styles.borderCoral,
          variant === 'frostedEmerald' && styles.borderEmerald,
          disabled && styles.disabled,
        ]}
      >
        {/* 1. Underlying Native Frosted Blur (iOS) + Clipped Substrate (Android) */}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: innerRadius, overflow: 'hidden' },
            Platform.OS === 'android' && variant === 'frostedDark' && styles.substrateDarkAndroid,
            Platform.OS === 'android' && variant === 'frostedOlive' && styles.substrateOliveAndroid,
            Platform.OS === 'android' && variant === 'frostedCoral' && styles.substrateCoralAndroid,
            Platform.OS === 'android' && variant === 'frostedEmerald' && styles.substrateEmeraldAndroid,
          ]}
        >
          {Platform.OS === 'ios' ? (
            <BlurView
              intensity={65}
              tint="dark"
              style={[StyleSheet.absoluteFill, { borderRadius: innerRadius }]}
            />
          ) : null}
          {/* Tint overlay layer for contrast over vibrant wallpapers */}
          <View
            style={[
              StyleSheet.absoluteFill,
              { borderRadius: innerRadius },
              variant === 'frostedDark' && styles.tintDark,
              variant === 'frostedOlive' && styles.tintOlive,
              variant === 'frostedCoral' && styles.tintCoral,
              variant === 'frostedEmerald' && styles.tintEmerald,
            ]}
          />
        </View>

        {/* 2. Micro-etched Sandblasted Glass Grain Noise */}
        <Image
          source={GRAIN_TEXTURE}
          style={[StyleSheet.absoluteFill, styles.grainTexture, { borderRadius: innerRadius }]}
          contentFit="cover"
          pointerEvents="none"
        />

        {/* 3. Top Specular Sheen Line (Incidence Light) */}
        <View
          pointerEvents="none"
          style={[
            styles.topSheenLine,
            {
              left: Math.max(20, Math.round(borderRadius * 0.85)),
              right: Math.max(20, Math.round(borderRadius * 0.85)),
            },
          ]}
        />

        {/* 4. Capsule Content */}
        {loading ? (
          <View style={styles.contentRow}>
            <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 10 }} />
            {loadingText ? (
              <Text style={[styles.titleText, textStyle]}>{loadingText}</Text>
            ) : null}
          </View>
        ) : children ? (
          children
        ) : (
          <View style={styles.contentRow}>
            {/* Left Inset Circular Frosted Glass Pod */}
            {icon ? (
              <View
                style={[
                  styles.iconPod,
                  { width: iconPodSize, height: iconPodSize, borderRadius: iconPodSize / 2 },
                  variant === 'frostedOlive' && styles.iconPodOlive,
                  variant === 'frostedCoral' && styles.iconPodCoral,
                  variant === 'frostedEmerald' && styles.iconPodEmerald,
                ]}
              >
                {icon}
              </View>
            ) : (
              <View style={{ width: 14 }} />
            )}

            {/* Centered Typography */}
            <Text
              style={[styles.titleText, textStyle]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {title}
            </Text>

            {/* Right Indicator (iOS Control Center chevrons) */}
            {!hideRightIndicator ? (
              <View style={styles.rightIndicatorContainer}>
                {rightIndicator ? (
                  rightIndicator
                ) : (
                  <ChevronsUpDown size={16} color="rgba(255, 255, 255, 0.62)" strokeWidth={2.4} />
                )}
              </View>
            ) : (
              <View style={{ width: 14 }} />
            )}
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  shadowContainer: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: Platform.OS === 'ios' ? 0.38 : 0,
    shadowRadius: 20,
    elevation: 0,
  },
  container: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    position: 'relative',
    overflow: 'hidden',
  },
  // Variant Borders (Optical Glass Specular Rims)
  borderDark: {
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.32)',
    borderTopColor: 'rgba(255, 255, 255, 0.72)',
    borderBottomColor: 'rgba(255, 255, 255, 0.16)',
    backgroundColor: Platform.OS === 'android' ? 'transparent' : 'rgba(18, 22, 20, 0.35)',
  },
  borderOlive: {
    borderWidth: 1.2,
    borderColor: 'rgba(215, 235, 180, 0.38)',
    borderTopColor: 'rgba(240, 255, 215, 0.82)',
    borderBottomColor: 'rgba(160, 190, 130, 0.20)',
    backgroundColor: Platform.OS === 'android' ? 'transparent' : 'rgba(24, 32, 22, 0.40)',
  },
  borderCoral: {
    borderWidth: 1.2,
    borderColor: 'rgba(255, 175, 160, 0.40)',
    borderTopColor: 'rgba(255, 220, 210, 0.85)',
    borderBottomColor: 'rgba(255, 113, 95, 0.22)',
    backgroundColor: Platform.OS === 'android' ? 'transparent' : 'rgba(38, 20, 18, 0.42)',
  },
  borderEmerald: {
    borderWidth: 1.2,
    borderColor: 'rgba(122, 230, 158, 0.46)',
    borderTopColor: 'rgba(205, 255, 222, 0.85)',
    borderBottomColor: 'rgba(74, 184, 122, 0.22)',
    backgroundColor: Platform.OS === 'android' ? 'transparent' : 'rgba(20, 52, 33, 0.38)',
  },
  // Clipped Android Substrates (prevents border-bleed & hardware texture corner glitches)
  substrateDarkAndroid: {
    backgroundColor: 'rgba(20, 25, 22, 0.55)',
  },
  substrateOliveAndroid: {
    backgroundColor: 'rgba(26, 35, 24, 0.55)',
  },
  substrateCoralAndroid: {
    backgroundColor: 'rgba(42, 22, 20, 0.55)',
  },
  substrateEmeraldAndroid: {
    backgroundColor: 'rgba(24, 68, 42, 0.55)',
  },
  // Substrate Tints
  tintDark: {
    backgroundColor: Platform.OS === 'android' ? 'rgba(14, 18, 16, 0.72)' : 'rgba(14, 18, 16, 0.52)',
  },
  tintOlive: {
    backgroundColor: Platform.OS === 'android' ? 'rgba(32, 44, 28, 0.68)' : 'rgba(32, 44, 28, 0.50)',
  },
  tintCoral: {
    backgroundColor: Platform.OS === 'android' ? 'rgba(48, 22, 18, 0.68)' : 'rgba(48, 22, 18, 0.48)',
  },
  tintEmerald: {
    backgroundColor: Platform.OS === 'android' ? 'rgba(30, 88, 54, 0.72)' : 'rgba(26, 78, 48, 0.54)',
  },
  // Grain Texture
  grainTexture: {
    opacity: 0.055,
  },
  // Top Specular Sheen
  topSheenLine: {
    position: 'absolute',
    top: 1,
    left: 28,
    right: 28,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.48)',
    opacity: 0.75,
  },
  // Content Layout
  contentRow: {
    width: '100%',
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    zIndex: 10,
  },
  // Left Circular Inset Frosted Pod
  iconPod: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.30)',
    borderTopColor: 'rgba(255, 255, 255, 0.60)',
    borderBottomColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: Platform.OS === 'ios' ? 0.25 : 0,
    shadowRadius: 4,
    elevation: 0,
  },
  iconPodOlive: {
    backgroundColor: 'rgba(180, 220, 140, 0.22)',
    borderColor: 'rgba(215, 245, 180, 0.45)',
    borderTopColor: 'rgba(240, 255, 215, 0.75)',
  },
  iconPodCoral: {
    backgroundColor: 'rgba(255, 113, 95, 0.25)',
    borderColor: 'rgba(255, 175, 160, 0.48)',
    borderTopColor: 'rgba(255, 215, 205, 0.80)',
  },
  iconPodEmerald: {
    backgroundColor: 'rgba(122, 230, 158, 0.22)',
    borderColor: 'rgba(152, 240, 184, 0.50)',
    borderTopColor: 'rgba(220, 255, 232, 0.82)',
    borderBottomColor: 'rgba(74, 184, 122, 0.18)',
  },
  // Centered Typography
  titleText: {
    flex: 1,
    textAlign: 'center',
    fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif-medium',
    fontSize: 16.5,
    fontWeight: '600',
    letterSpacing: 0.35,
    color: '#FFFDF9',
    textShadowColor: 'rgba(0, 0, 0, 0.45)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 4,
    paddingHorizontal: 8,
  },
  // Right Indicator
  rightIndicatorContainer: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.55,
  },
});
