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
          backgroundColor: theme.substrateColor,
          borderColor: theme.borderColor,
          borderTopColor: theme.borderTopColor,
          borderBottomColor: theme.borderBottomColor,
        },
      ]}
    >
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius, overflow: 'hidden' }]}
      >
        <BlurView
          intensity={Platform.OS === 'ios' ? 60 : 42}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.tintOverlayColor },
          ]}
        />
      </View>

      <Image
        source={GRAIN_TEXTURE}
        style={[StyleSheet.absoluteFill, styles.grain, { borderRadius }]}
        contentFit="cover"
        pointerEvents="none"
      />

      <View
        pointerEvents="none"
        style={[
          styles.topSheen,
          {
            backgroundColor: theme.topSheenColor,
            left: Math.max(12, borderRadius * 0.45),
            right: Math.max(12, borderRadius * 0.45),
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
    shadowOpacity: 0.3,
    shadowRadius: 14,
    elevation: 6,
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
