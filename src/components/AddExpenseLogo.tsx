// src/components/AddExpenseLogo.tsx
import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';

export interface AddExpenseLogoProps {
  size?: 'small' | 'medium' | 'large' | number;
  showText?: boolean;
  textColor?: string;
  variant?: 'icon' | 'full' | 'badge';
  style?: ViewStyle;
}

export const AddExpenseLogo: React.FC<AddExpenseLogoProps> = ({
  size = 'medium',
  showText = false,
  textColor,
  variant = 'icon',
  style,
}) => {
  const { isDark } = useAppTheme();

  const dimension = typeof size === 'number'
    ? size
    : size === 'small'
    ? 24
    : size === 'large'
    ? 44
    : 32;

  const iconSize = dimension * 0.58;
  const resolvedTextColor = textColor || (isDark ? '#fca5a5' : '#dc2626');

  const iconEmblem = (
    <LinearGradient
      colors={['#ef4444', '#b91c1c']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.gradientBox,
        {
          width: dimension,
          height: dimension,
          borderRadius: dimension * 0.32,
        },
      ]}
    >
      <MaterialCommunityIcons name="plus" size={iconSize} color="#ffffff" />
    </LinearGradient>
  );

  if (variant === 'icon' || !showText) {
    return <View style={[styles.container, style]}>{iconEmblem}</View>;
  }

  const content = (
    <View style={[styles.row, style]}>
      {iconEmblem}
      <Text
        style={[
          styles.labelText,
          {
            color: resolvedTextColor,
            fontSize: dimension * 0.42,
            marginLeft: dimension * 0.25,
          },
        ]}
      >
        Add Expense
      </Text>
    </View>
  );

  if (variant === 'badge') {
    return (
      <View
        style={[
          styles.badge,
          {
            backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2',
            borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#fca5a5',
            paddingHorizontal: dimension * 0.35,
            paddingVertical: dimension * 0.18,
            borderRadius: dimension * 0.35,
          },
          style,
        ]}
      >
        {content}
      </View>
    );
  }

  return content;
};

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
  gradientBox: {
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#ef4444',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  labelText: {
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
