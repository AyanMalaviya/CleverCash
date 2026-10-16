// src/components/AppIcon3D.tsx
import React, { useMemo } from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';

export type Icon3DName =
  | 'bank'
  | 'cash'
  | 'wallet'
  | 'credit'
  | 'transfer'
  | 'add-account'
  | 'iou'
  | 'calendar'
  | 'filter'
  | 'tune'
  | 'bell'
  | 'check'
  | 'chart'
  | 'swap'
  | 'coins'
  | 'sparkles'
  | 'dashboard'
  | 'analytics'
  | 'groups'
  | 'categories'
  | 'schedules'
  | 'budget'
  | 'security'
  | 'help'
  | 'update';

export type Icon3DSize = 'xsmall' | 'small' | 'medium' | 'large' | 'xlarge' | number;
export type Icon3DShape = 'squircle' | 'circle' | 'pill';

interface Icon3DProps {
  name: Icon3DName | string;
  size?: Icon3DSize;
  shape?: Icon3DShape;
  badgeCount?: number;
  showModalIndicator?: boolean;
  style?: StyleProp<ViewStyle>;
  customGradient?: readonly [string, string, ...string[]];
  customIcon?: string;
  customGlyphColor?: string;
}

interface IconConfig {
  icon: string;
  gradient: readonly [string, string];
  darkGradient: readonly [string, string];
  shadowColor: string;
}

const ICON_CONFIGS: Record<Icon3DName, IconConfig> = {
  bank: {
    icon: 'bank',
    gradient: ['#2563eb', '#1d4ed8'] as const,
    darkGradient: ['#1d4ed8', '#172554'] as const,
    shadowColor: '#1d4ed8',
  },
  cash: {
    icon: 'cash-multiple',
    gradient: ['#10b981', '#059669'] as const,
    darkGradient: ['#059669', '#064e3b'] as const,
    shadowColor: '#059669',
  },
  wallet: {
    icon: 'wallet',
    gradient: ['#7c3aed', '#6d28d9'] as const,
    darkGradient: ['#6d28d9', '#4c1d95'] as const,
    shadowColor: '#6d28d9',
  },
  credit: {
    icon: 'credit-card-chip',
    gradient: ['#d97706', '#b45309'] as const,
    darkGradient: ['#b45309', '#78350f'] as const,
    shadowColor: '#b45309',
  },
  transfer: {
    icon: 'swap-horizontal-bold',
    gradient: ['#0284c7', '#0369a1'] as const,
    darkGradient: ['#0369a1', '#082f49'] as const,
    shadowColor: '#0369a1',
  },
  'add-account': {
    icon: 'plus',
    gradient: ['#7c3aed', '#6d28d9'] as const,
    darkGradient: ['#6d28d9', '#4c1d95'] as const,
    shadowColor: '#6d28d9',
  },
  iou: {
    icon: 'handshake',
    gradient: ['#6366f1', '#4f46e5'] as const,
    darkGradient: ['#4f46e5', '#312e81'] as const,
    shadowColor: '#4f46e5',
  },
  calendar: {
    icon: 'calendar-month',
    gradient: ['#6366f1', '#4f46e5'] as const,
    darkGradient: ['#4f46e5', '#312e81'] as const,
    shadowColor: '#4f46e5',
  },
  filter: {
    icon: 'tune-vertical-variant',
    gradient: ['#6366f1', '#4f46e5'] as const,
    darkGradient: ['#4f46e5', '#312e81'] as const,
    shadowColor: '#4f46e5',
  },
  tune: {
    icon: 'tune',
    gradient: ['#6366f1', '#4f46e5'] as const,
    darkGradient: ['#4f46e5', '#312e81'] as const,
    shadowColor: '#4f46e5',
  },
  bell: {
    icon: 'bell-ring',
    gradient: ['#ef4444', '#dc2626'] as const,
    darkGradient: ['#dc2626', '#7f1d1d'] as const,
    shadowColor: '#dc2626',
  },
  check: {
    icon: 'check-decagram',
    gradient: ['#10b981', '#059669'] as const,
    darkGradient: ['#059669', '#064e3b'] as const,
    shadowColor: '#059669',
  },
  chart: {
    icon: 'chart-arc',
    gradient: ['#2563eb', '#1d4ed8'] as const,
    darkGradient: ['#1d4ed8', '#172554'] as const,
    shadowColor: '#1d4ed8',
  },
  swap: {
    icon: 'arrow-left-right-bold',
    gradient: ['#0284c7', '#0369a1'] as const,
    darkGradient: ['#0369a1', '#082f49'] as const,
    shadowColor: '#0369a1',
  },
  coins: {
    icon: 'circle-multiple',
    gradient: ['#d97706', '#b45309'] as const,
    darkGradient: ['#b45309', '#78350f'] as const,
    shadowColor: '#b45309',
  },
  sparkles: {
    icon: 'creation',
    gradient: ['#7c3aed', '#6d28d9'] as const,
    darkGradient: ['#6d28d9', '#4c1d95'] as const,
    shadowColor: '#6d28d9',
  },
  dashboard: {
    icon: 'view-dashboard',
    gradient: ['#6366f1', '#4f46e5'] as const,
    darkGradient: ['#4f46e5', '#312e81'] as const,
    shadowColor: '#4f46e5',
  },
  analytics: {
    icon: 'chart-pie',
    gradient: ['#2563eb', '#1d4ed8'] as const,
    darkGradient: ['#1d4ed8', '#172554'] as const,
    shadowColor: '#1d4ed8',
  },
  groups: {
    icon: 'account-group',
    gradient: ['#6366f1', '#4f46e5'] as const,
    darkGradient: ['#4f46e5', '#312e81'] as const,
    shadowColor: '#4f46e5',
  },
  categories: {
    icon: 'shape',
    gradient: ['#7c3aed', '#6d28d9'] as const,
    darkGradient: ['#6d28d9', '#4c1d95'] as const,
    shadowColor: '#6d28d9',
  },
  schedules: {
    icon: 'calendar-clock',
    gradient: ['#ef4444', '#dc2626'] as const,
    darkGradient: ['#dc2626', '#7f1d1d'] as const,
    shadowColor: '#dc2626',
  },
  budget: {
    icon: 'piggy-bank',
    gradient: ['#0d9488', '#0f766e'] as const,
    darkGradient: ['#0f766e', '#134e4a'] as const,
    shadowColor: '#0f766e',
  },
  security: {
    icon: 'shield-check',
    gradient: ['#475569', '#334155'] as const,
    darkGradient: ['#334155', '#1e293b'] as const,
    shadowColor: '#334155',
  },
  help: {
    icon: 'help-circle',
    gradient: ['#64748b', '#475569'] as const,
    darkGradient: ['#475569', '#334155'] as const,
    shadowColor: '#475569',
  },
  update: {
    icon: 'cloud-download',
    gradient: ['#2563eb', '#1d4ed8'] as const,
    darkGradient: ['#1d4ed8', '#172554'] as const,
    shadowColor: '#1d4ed8',
  },
};

const getSizeDimension = (size: Icon3DSize): { dim: number; iconSize: number; radius: number } => {
  if (typeof size === 'number') {
    return { dim: size, iconSize: Math.round(size * 0.52), radius: Math.round(size * 0.28) };
  }
  switch (size) {
    case 'xsmall':
      return { dim: 22, iconSize: 13, radius: 6.5 };
    case 'small':
      return { dim: 28, iconSize: 16, radius: 8 };
    case 'medium':
      return { dim: 38, iconSize: 21, radius: 11 };
    case 'large':
      return { dim: 48, iconSize: 26, radius: 14 };
    case 'xlarge':
      return { dim: 58, iconSize: 32, radius: 16 };
    default:
      return { dim: 38, iconSize: 21, radius: 11 };
  }
};

export const AppIcon3D: React.FC<Icon3DProps> = ({
  name,
  size = 'medium',
  shape = 'squircle',
  badgeCount,
  showModalIndicator = false,
  style,
  customGradient,
  customIcon,
  customGlyphColor = '#ffffff',
}) => {
  const { isDark } = useAppTheme();
  const config = ICON_CONFIGS[name as Icon3DName] || {
    icon: customIcon || 'star',
    gradient: ['#6366f1', '#4f46e5'] as const,
    darkGradient: ['#4f46e5', '#312e81'] as const,
    shadowColor: '#4f46e5',
  };

  const activeGradient = isDark ? config.darkGradient : config.gradient;
  const { dim, iconSize, radius } = useMemo(() => getSizeDimension(size), [size]);
  const borderRadius = shape === 'circle' ? dim / 2 : radius;

  return (
    <View
      style={[
        styles.outerContainer,
        {
          width: dim,
          height: dim,
          borderRadius,
          shadowColor: isDark ? '#000000' : config.shadowColor,
          shadowOpacity: isDark ? 0.35 : 0.16,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={customGradient || activeGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.gradientBody,
          {
            borderRadius,
            borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(255, 255, 255, 0.35)',
          },
        ]}
      >
        <MaterialCommunityIcons
          name={(customIcon || config.icon) as any}
          size={iconSize}
          color={customGlyphColor}
        />

        {showModalIndicator && (
          <View style={styles.modalIndicatorBadge}>
            <MaterialCommunityIcons name="arrow-top-right" size={Math.max(8, Math.round(iconSize * 0.45))} color="#ffffff" />
          </View>
        )}
      </LinearGradient>
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    shadowOffset: { width: 0, height: 1.5 },
    shadowRadius: 3.5,
    elevation: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  gradientBody: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalIndicatorBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderRadius: 5,
    padding: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default AppIcon3D;
