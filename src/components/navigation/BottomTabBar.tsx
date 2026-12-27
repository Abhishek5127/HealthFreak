import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import Svg, { Line, Rect } from 'react-native-svg';
import {
  Home,
  MessageSquare,
  Activity,
  User,
} from 'lucide-react-native';
import Animated, {
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { TabType } from '../../types';
import { useApp } from '../../state/AppContext';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const GRAIN_TEXTURE = require('../../../assets/images/glass_grain_texture.png');

interface BottomTabBarProps {
  activeTab: TabType;
  onTabPress: (tab: TabType) => void;
}

interface TabItemConfig {
  id: TabType;
  label: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
}

const DynamicCalendarTabIcon: React.FC<{
  size: number;
  color: string;
  strokeWidth?: number;
}> = ({ size, color, strokeWidth = 2 }) => {
  const { currentLocalDate } = useApp();
  const [fallbackDay] = useState(() => String(new Date().getDate()));

  const parsedDay = currentLocalDate
    ? parseInt(currentLocalDate.slice(8, 10), 10)
    : NaN;
  const dayLabel =
    Number.isFinite(parsedDay) && parsedDay >= 1 && parsedDay <= 31
      ? String(parsedDay)
      : fallbackDay;

  return (
    <View
      pointerEvents="none"
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Line
          x1="8"
          y1="2.1"
          x2="8"
          y2="5.4"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
        <Line
          x1="16"
          y1="2.1"
          x2="16"
          y2="5.4"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
        <Rect
          x="3"
          y="4.1"
          width="18"
          height="17.4"
          rx="3.4"
          stroke={color}
          strokeWidth={strokeWidth}
        />
        <Line
          x1="3.4"
          y1="8.9"
          x2="20.6"
          y2="8.9"
          stroke={color}
          strokeWidth={strokeWidth}
        />
      </Svg>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: size * 0.37,
          bottom: size * 0.11,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text
          allowFontScaling={false}
          style={{
            color,
            fontSize: dayLabel.length > 1 ? 9.5 : 10,
            lineHeight: 11,
            fontWeight: '700',
            includeFontPadding: false,
            textAlign: 'center',
            letterSpacing: dayLabel.length > 1 ? -0.4 : 0,
          }}
        >
          {dayLabel}
        </Text>
      </View>
    </View>
  );
};

const TABS: TabItemConfig[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'plan', label: 'Routine', icon: DynamicCalendarTabIcon },
  { id: 'coach', label: 'Coach', icon: MessageSquare },
  { id: 'progress', label: 'Progress', icon: Activity },
  { id: 'profile', label: 'Profile', icon: User },
];

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  activeTab,
  onTabPress,
}) => {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 12);

  const handleTabSelect = (tabId: TabType) => {
    onTabPress(tabId);
  };

  return (
    <View style={[styles.wrapper, { bottom: bottomPadding }]}>
      {/* Outer Shadow Container (Prevents Android elevation clipping issues) */}
      <View style={styles.shadowContainer}>
        {/* Inner Glass Capsule */}
        <View style={styles.glassContainer}>
          {/* 1. Underlying Native Frosted Blur (expo-blur) */}
          <View style={[StyleSheet.absoluteFill, styles.blurWrapper]}>
            <BlurView
              intensity={Platform.OS === 'ios' ? 70 : 50}
              tint="dark"
              style={StyleSheet.absoluteFill}
            />
            {/* Neutral Dark Substrate Tint (Zero color added) */}
            <View style={[StyleSheet.absoluteFill, styles.neutralDarkTint]} />
          </View>

          {/* 2. Micro-etched Sandblasted Glass Grain Noise */}
          <Image
            source={GRAIN_TEXTURE}
            style={[StyleSheet.absoluteFill, styles.grainTexture]}
            contentFit="cover"
            pointerEvents="none"
          />

          {/* 3. Top Specular Sheen Line (Incidence Light) */}
          <View pointerEvents="none" style={styles.topSheenLine} />

          {/* 4. Interactive Tab Buttons */}
          <View style={styles.tabBarInner}>
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;

              return (
                <TabButton
                  key={tab.id}
                  tab={tab}
                  isActive={isActive}
                  onPress={() => handleTabSelect(tab.id)}
                />
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
};

const TabButton: React.FC<{
  tab: TabItemConfig;
  isActive: boolean;
  onPress: () => void;
}> = ({ tab, isActive, onPress }) => {
  const Icon = tab.icon;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: withSpring(isActive ? 1.06 : 1, { damping: 14 }) }],
  }));

  return (
    <AnimatedPressable
      onPress={onPress}
      hitSlop={6}
      style={[
        styles.tabItem,
        isActive && styles.activeTabPod,
        animatedStyle,
      ]}
    >
      <Icon
        size={22}
        color={isActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.45)'}
        strokeWidth={isActive ? 2.4 : 1.9}
      />
    </AnimatedPressable>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 20,
    right: 20,
    alignItems: 'center',
    zIndex: 9999,
  },
  shadowContainer: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 32,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 22,
    elevation: 12,
  },
  // Authentic Apple iOS Control Center Glass Capsule Container (Zero Color)
  glassContainer: {
    width: '100%',
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    borderTopColor: 'rgba(255, 255, 255, 0.68)',
    borderBottomColor: 'rgba(255, 255, 255, 0.16)',
    backgroundColor: Platform.select({
      ios: 'rgba(18, 22, 20, 0.35)',
      android: 'rgba(20, 26, 22, 0.88)',
      default: 'rgba(18, 22, 20, 0.45)',
    }),
  },
  blurWrapper: {
    borderRadius: 32,
    overflow: 'hidden',
  },
  neutralDarkTint: {
    backgroundColor: Platform.select({
      ios: 'rgba(14, 18, 16, 0.55)',
      android: 'rgba(18, 24, 20, 0.82)',
      default: 'rgba(14, 18, 16, 0.60)',
    }),
  },
  grainTexture: {
    opacity: 0.055,
    borderRadius: 32,
  },
  topSheenLine: {
    position: 'absolute',
    top: 1,
    left: 28,
    right: 28,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.48)',
    opacity: 0.75,
  },
  tabBarInner: {
    width: '100%',
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    zIndex: 10,
  },
  tabItem: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Inset Circular Frosted Glass Pod for Active Tab (Matching Login Button Icon Pod)
  activeTabPod: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.32)',
    borderTopColor: 'rgba(255, 255, 255, 0.65)',
    borderBottomColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
});
