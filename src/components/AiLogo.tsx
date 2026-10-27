// src/components/AiLogo.tsx
import React from 'react';
import { View, Image, ViewStyle, ImageStyle, StyleSheet } from 'react-native';

export interface AiLogoProps {
  size?: 'small' | 'medium' | 'large' | 'hero' | number;
  style?: ViewStyle;
  imageStyle?: ImageStyle;
}

export const AiLogo: React.FC<AiLogoProps> = ({
  size = 'medium',
  style,
  imageStyle,
}) => {
  const dimension = typeof size === 'number'
    ? size
    : size === 'small'
    ? 20
    : size === 'large'
    ? 32
    : size === 'hero'
    ? 64
    : 24;

  return (
    <View style={[styles.container, { width: dimension, height: dimension }, style]}>
      <Image
        source={require('../assets/images/ai-logo.png')}
        style={[
          {
            width: dimension,
            height: dimension,
          },
          imageStyle,
        ]}
        resizeMode="contain"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default AiLogo;

