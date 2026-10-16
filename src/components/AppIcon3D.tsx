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
  gradient: readonly [string, string, ...string[]];
  shadowColor: string;
  accentGlow: string;
}

const ICON_CONFIGS: Record<Icon3DName, IconConfig> = {
  bank: {
    icon: 'bank',
    gradient: ['#60a5fa', '#2563eb', '#1d4ed8'] as const,
    shadowColor: '#2563eb',
    accentGlow: 'rgba(96, 165, 250, 0.4)',
  },
  cash: {
    icon: 'cash-multiple',
    gradient: ['#4ade80', '#16a34a', '#15803d'] as const,
    shadowColor: '#16a34a',
    accentGlow: 'rgba(74, 222, 128, 0.4)',
  },
  wallet: {
    icon: 'wallet',
    gradient: ['#c084fc', '#8b5cf6', '#6d28d9'] as const,
    shadowColor: '#8b5cf6',
    accentGlow: 'rgba(192, 132, 252, 0.45)',
  },
  credit: {
    icon: 'credit-card-chip',
    gradient: ['#fbbf24', '#f59e0b', '#d97706'] as const,
    shadowColor: '#f59e0b',
    accentGlow: 'rgba(251, 191, 36, 0.4)',
  },
  transfer: {
    icon: 'swap-horizontal-bold',
    gradient: ['#38bdf8', '#0284c7', '#0369a1'] as const,
    shadowColor: '#0284c7',
    accentGlow: 'rgba(56, 189, 248, 0.4)',
  },
  'add-account': {
    icon: 'plus-circle-outline',
    gradient: ['#2dd4bf', '#0d9488', '#115e59'] as const,
    shadowColor: '#0d9488',
    accentGlow: 'rgba(45, 212, 191, 0.4)',
  },
  iou: {
    icon: 'handshake',
    gradient: ['#818cf8', '#6366f1', '#4338ca'] as const,
    shadowColor: '#6366f1',
    accentGlow: 'rgba(129, 140, 248, 0.4)',
  },
  calendar: {
    icon: 'calendar-month',
    gradient: ['#fb7185', '#e11d48', '#be123c'] as const,
    shadowColor: '#e11d48',
    accentGlow: 'rgba(251, 113, 133, 0.4)',
  },
  filter: {
    icon: 'tune-vertical-variant',
    gradient: ['#818cf8', '#6366f1', '#4338ca'] as const,
    shadowColor: '#6366f1',
    accentGlow: 'rgba(99, 102, 241, 0.45)',
  },
  tune: {
    icon: 'tune',
    gradient: ['#a78bfa', '#7c3aed', '#5b21b6'] as const,
    shadowColor: '#7c3aed',
    accentGlow: 'rgba(167, 139, 250, 0.4)',
  },
  bell: {
    icon: 'bell-ring',
    gradient: ['#f43f5e', '#e11d48', '#9f1239'] as const,
    shadowColor: '#f43f5e',
    accentGlow: 'rgba(244, 63, 94, 0.45)',
  },
  check: {
    icon: 'check-decagram',
    gradient: ['#34d399', '#059669', '#047857'] as const,
    shadowColor: '#059669',
    accentGlow: 'rgba(52, 211, 153, 0.4)',
  },
  chart: {
    icon: 'chart-arc',
    gradient: ['#f472b6', '#db2777', '#9d174d'] as const,
    shadowColor: '#db2777',
    accentGlow: 'rgba(244, 114, 182, 0.4)',
  },
  swap: {
    icon: 'arrow-left-right-bold',
    gradient: ['#38bdf8', '#0284c7', '#075985'] as const,
    shadowColor: '#0284c7',
    accentGlow: 'rgba(56, 189, 248, 0.4)',
  },
  coins: {
    icon: 'circle-multiple',
    gradient: ['#facc15', '#eab308', '#ca8a04'] as const,
    shadowColor: '#eab308',
    accentGlow: 'rgba(250, 204, 21, 0.4)',
  },
  sparkles: {
    icon: 'creation',
    gradient: ['#f472b6', '#c084fc', '#818cf8'] as const,
    shadowColor: '#c084fc',
    accentGlow: 'rgba(192, 132, 252, 0.4)',
  },
  dashboard: {
    icon: 'view-dashboard',
    gradient: ['#818cf8', '#6366f1', '#4338ca'] as const,
    shadowColor: '#6366f1',
    accentGlow: 'rgba(99, 102, 241, 0.45)',
  },
  analytics: {
    icon: 'chart-pie',
    gradient: ['#60a5fa', '#2563eb', '#1d4ed8'] as const,
    shadowColor: '#2563eb',
    accentGlow: 'rgba(96, 165, 250, 0.4)',
  },
  groups: {
    icon: 'account-group',
    gradient: ['#fbbf24', '#f59e0b', '#d97706'] as const,
    shadowColor: '#f59e0b',
    accentGlow: 'rgba(251, 191, 36, 0.4)',
  },
  categories: {
    icon: 'shape',
    gradient: ['#c084fc', '#9333ea', '#6b21a8'] as const,
    shadowColor: '#9333ea',
    accentGlow: 'rgba(192, 132, 252, 0.45)',
  },
  schedules: {
    icon: 'calendar-clock',
    gradient: ['#f87171', '#ef4444', '#b91c1c'] as const,
    shadowColor: '#ef4444',
    accentGlow: 'rgba(248, 113, 113, 0.45)',
  },
  budget: {
    icon: 'piggy-bank',
    gradient: ['#2dd4bf', '#0d9488', '#0f766e'] as const,
    shadowColor: '#0d9488',
    accentGlow: 'rgba(45, 212, 191, 0.4)',
  },
  security: {
    icon: 'shield-check',
    gradient: ['#94a3b8', '#64748b', '#334155'] as const,
    shadowColor: '#64748b',
    accentGlow: 'rgba(148, 163, 184, 0.4)',
  },
  help: {
    icon: 'help-circle',
    gradient: ['#f472b6', '#ec4899', '#be185d'] as const,
    shadowColor: '#ec4899',
    accentGlow: 'rgba(244, 114, 182, 0.4)',
  },
  update: {
    icon: 'cloud-download',
    gradient: ['#38bdf8', '#0284c7', '#0369a1'] as const,
    shadowColor: '#0284c7',
    accentGlow: 'rgba(56, 189, 248, 0.4)',
  },
};

const getSizeDimension = (size: Icon3DSize): { dim: number; iconSize: number; radius: number } => {
  if (typeof size === 'number') {
    return { dim: size, iconSize: Math.round(size * 0.52), radius: Math.round(size * 0.3) };
  }
  switch (size) {
    case 'xsmall':
      return { dim: 22, iconSize: 12, radius: 7 };
    case 'small':
      return { dim: 28, iconSize: 15, radius: 9 };
    case 'medium':
      return { dim: 38, iconSize: 20, radius: 12 };
    case 'large':
      return { dim: 48, iconSize: 26, radius: 15 };
    case 'xlarge':
      return { dim: 58, iconSize: 32, radius: 18 };
    default:
      return { dim: 38, iconSize: 20, radius: 12 };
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
    gradient: customGradient || (['#6366f1', '#4f46e5', '#3730a3'] as const),
    shadowColor: '#6366f1',
    accentGlow: 'rgba(99, 102, 241, 0.4)',
  };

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
          shadowColor: config.shadowColor,
        },
        style,
      ]}
    >
      {/* 3D Primary Gradient Body */}
      <LinearGradient
        colors={customGradient || config.gradient}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={[
          styles.gradientBody,
          {
            borderRadius,
            borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 255, 255, 0.55)',
          },
        ]}
      >
        {/* Specular 3D Gloss Highlight (Top Half Dome) */}
        <LinearGradient
          colors={['rgba(255, 255, 255, 0.55)', 'rgba(255, 255, 255, 0.05)']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={[styles.specularGloss, { borderTopLeftRadius: borderRadius - 1, borderTopRightRadius: borderRadius - 1 }]}
        />

        {/* Ambient Bottom Shadow for Depth */}
        <View style={[styles.bottomDepthShadow, { borderBottomLeftRadius: borderRadius - 1, borderBottomRightRadius: borderRadius - 1 }]} />

        {/* Embossed Drop Shadow Glyph (Behind) */}
        <MaterialCommunityIcons
          name={(customIcon || config.icon) as any}
          size={iconSize}
          color="rgba(0, 0, 0, 0.35)"
          style={[styles.glyphLayer, { transform: [{ translateY: 1 }, { translateX: 0.5 }] }]}
        />

        {/* Primary Foreground Glyph */}
        <MaterialCommunityIcons
          name={(customIcon || config.icon) as any}
          size={iconSize}
          color={customGlyphColor}
          style={styles.glyphLayer}
        />

        {/* Modal Indicator (Tiny diagonal arrow badge on bottom-right) */}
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
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 5.5,
    elevation: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  gradientBody: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  specularGloss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '48%',
  },
  bottomDepthShadow: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '30%',
    backgroundColor: 'rgba(0, 0, 0, 0.15)',
  },
  glyphLayer: {
    position: 'absolute',
  },
  modalIndicatorBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    borderRadius: 6,
    padding: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default AppIcon3D;

