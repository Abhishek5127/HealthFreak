import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import {
  normalizePresetAvatarId,
  resolveAvatarImageUrl,
  useAvatarsCatalog,
} from '../../constants/avatars';

export interface AppAvatarProps {
  avatarId?: string | null;
  size?: number;
  style?: StyleProp<ViewStyle>;
  bgColor?: string;
  borderColor?: string;
  borderWidth?: number;
}

export const AppAvatar: React.FC<AppAvatarProps> = ({
  avatarId,
  size = 64,
  style,
  bgColor = '#1B2820',
  borderColor,
  borderWidth = 0,
}) => {
  const { avatars } = useAvatarsCatalog();
  const innerSize = Math.max(16, size - borderWidth * 2);
  const imageUri = resolveAvatarImageUrl(avatarId, avatars);
  const normalizedId = normalizePresetAvatarId(avatarId);
  const presetMatch = avatars.find(
    (a) => a.id === normalizedId || a.imageUrl === avatarId
  );

  return (
    <View
      style={[
        styles.wrapper,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth,
          borderColor: borderColor || 'transparent',
          backgroundColor: bgColor,
        },
        style,
      ]}
    >
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={{
            width: innerSize,
            height: innerSize,
            borderRadius: innerSize / 2,
          }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={180}
        />
      ) : (
        <View
          style={[
            styles.placeholderCircle,
            {
              width: innerSize,
              height: innerSize,
              borderRadius: innerSize / 2,
              backgroundColor: presetMatch?.color ? `${presetMatch.color}28` : bgColor,
            },
          ]}
        >
          <Text
            style={[
              styles.placeholderInitial,
              {
                fontSize: Math.max(12, Math.round(innerSize * 0.38)),
                color: presetMatch?.color || '#7CE09B',
              },
            ]}
          >
            {(presetMatch?.name || 'H').charAt(0).toUpperCase()}
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  placeholderCircle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderInitial: {
    fontWeight: '700',
  },
});
