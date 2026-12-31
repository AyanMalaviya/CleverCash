// src/components/UpiLogo.tsx
import React from 'react';
import { View, Text, StyleSheet, Image, ViewStyle, ImageStyle } from 'react-native';
import { useAppTheme } from '../context/ThemeContext';

export interface UpiLogoProps {
  size?: 'small' | 'medium' | 'large' | number;
  showText?: boolean;
  textColor?: string;
  variant?: 'icon' | 'full' | 'badge';
  style?: ViewStyle;
  imageStyle?: ImageStyle;
}

export const UpiLogo: React.FC<UpiLogoProps> = React.memo(function UpiLogo({
  size = 'medium',
  showText = true,
  textColor,
  variant = 'full',
  style,
  imageStyle,
}: UpiLogoProps) {
  const { colors, isDark } = useAppTheme();

  const height = typeof size === 'number' 
    ? size 
    : size === 'small' 
    ? 16 
    : size === 'large' 
    ? 28 
    : 22;

  const width = height;
  const fontSize = height * 0.78;
  const resolvedTextColor = textColor || (isDark ? '#ffffff' : colors.text);

  const iconElement = (
    <Image
      source={require('../assets/images/upi-icon.png')}
      style={[
        {
          width,
          height,
        },
        imageStyle,
      ]}
      resizeMode="contain"
    />
  );

  if (variant === 'icon' || !showText) {
    return <View style={[styles.container, style]}>{iconElement}</View>;
  }

  const content = (
    <View style={[styles.row, style]}>
      {iconElement}
      <Text
        style={[
          styles.upiText,
          {
            fontSize,
            lineHeight: height,
            color: resolvedTextColor,
            marginLeft: height * 0.22,
          },
        ]}
      >
        UPI
      </Text>
    </View>
  );

  if (variant === 'badge') {
    return (
      <View
        style={[
          styles.badge,
          {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9',
            borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#e2e8f0',
            paddingHorizontal: height * 0.4,
            paddingVertical: height * 0.18,
            borderRadius: height * 0.4,
          },
          style,
        ]}
      >
        {content}
      </View>
    );
  }

  return content;
});

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  upiText: {
    fontWeight: '900',
    fontStyle: 'italic',
    letterSpacing: 0.5,
  },
});
