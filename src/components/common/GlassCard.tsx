import React from 'react';
import {
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { getGlassTheme, GRAIN_TEXTURE } from '../../utils/glassTheme';

export interface GlassCardProps {
  children: React.ReactNode;
  accentColor?: string;
  borderRadius?: number;
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

/**
 * Reusable frosted glass surface matching GlassButton aesthetics
 * (native BlurView + tint substrate + grain noise + top specular sheen).
 */
export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  accentColor = '#FFFFFF',
  borderRadius = 20,
  onPress,
  disabled = false,
  style,
  contentStyle,
}) => {
  const theme = getGlassTheme(accentColor);
  const innerRadius = Math.max(0, borderRadius - 1);
  const flatStyle = StyleSheet.flatten(style) || {};
  const fillsOuter =
    flatStyle.flex !== undefined ||
    flatStyle.height !== undefined ||
    flatStyle.minHeight !== undefined;

  const inner = (
    <View
      style={[
        styles.container,
        fillsOuter && styles.fillFlex,
        {
          borderRadius,
          backgroundColor: Platform.OS === 'android' ? 'transparent' : theme.substrateColor,
          borderColor: theme.borderColor,
          borderTopColor: theme.borderTopColor,
          borderBottomColor: theme.borderBottomColor,
        },
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: innerRadius,
            overflow: 'hidden',
            backgroundColor: Platform.OS === 'android' ? theme.substrateColor : 'transparent',
          },
        ]}
      >
        {Platform.OS === 'ios' ? (
          <BlurView
            intensity={60}
            tint="dark"
            style={[StyleSheet.absoluteFill, { borderRadius: innerRadius }]}
          />
        ) : null}
        <View
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: innerRadius, backgroundColor: theme.tintOverlayColor },
          ]}
        />
      </View>

      <Image
        source={GRAIN_TEXTURE}
        style={[StyleSheet.absoluteFill, styles.grain, { borderRadius: innerRadius }]}
        contentFit="cover"
        pointerEvents="none"
      />

      <View
        pointerEvents="none"
        style={[
          styles.topSheen,
          {
            backgroundColor: theme.topSheenColor,
            left: Math.max(10, Math.round(borderRadius * 0.7)),
            right: Math.max(10, Math.round(borderRadius * 0.7)),
          },
        ]}
      />

      <View style={[styles.content, fillsOuter && styles.fillFlex, contentStyle]}>
        {children}
      </View>
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        disabled={disabled}
        style={({ pressed }) => [
          styles.shadow,
          { borderRadius },
          style,
          pressed && !disabled && { opacity: 0.9, transform: [{ scale: 0.985 }] },
        ]}
      >
        {inner}
      </Pressable>
    );
  }

  return <View style={[styles.shadow, { borderRadius }, style]}>{inner}</View>;
};

const styles = StyleSheet.create({
  shadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: Platform.OS === 'ios' ? 0.3 : 0,
    shadowRadius: 14,
    elevation: 0,
  },
  container: {
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  fillFlex: {
    flex: 1,
  },
  grain: {
    opacity: 0.055,
  },
  topSheen: {
    position: 'absolute',
    top: 0,
    height: 1,
    borderRadius: 1,
    zIndex: 4,
  },
  content: {
    zIndex: 5,
  },
});
