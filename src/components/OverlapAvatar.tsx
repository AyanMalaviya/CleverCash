import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle, Image } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';
import { Category } from '../types/database';
import { isCustomIcon, getCategoryIconUri } from '../utils/categoryIcon';

interface OverlapAvatarProps {
  category?: Category | null;
  isIou?: boolean;
  iouType?: 'THEY_PAID' | 'I_PAID' | 'SETTLEMENT';
  size?: 'small' | 'large';
  fallbackIcon?: string;
  fallbackColor?: string;
  fallbackBgColor?: string;
  style?: StyleProp<ViewStyle>;
}

export const OverlapAvatar: React.FC<OverlapAvatarProps> = ({
  category,
  isIou = false,
  iouType = 'THEY_PAID',
  size = 'small',
  fallbackIcon,
  fallbackColor,
  fallbackBgColor,
  style,
}) => {
  const { colors, isDark, iconTheme } = useAppTheme();

  const isLarge = size === 'large';
  const showDualOverlap = isIou && !!category;

  // Thematic color calculations
  const isMono = iconTheme === 'MONOCHROME';
  const isNeon = iconTheme === 'NEON_CYBER';
  const isPastel = iconTheme === 'PASTEL_SOFT';

  const handshakeBg = isMono
    ? (isDark ? '#18181b' : '#f4f4f5')
    : (isDark ? '#1e1b4b' : '#eef2ff');
  const handshakeColor = isMono
    ? (isDark ? '#ffffff' : '#18181b')
    : (isDark ? '#818cf8' : '#6366f1');

  const getCategoryBadgeStyle = () => {
    if (isMono) {
      return {
        bg: isDark ? '#27272a' : '#e4e4e7',
        border: isDark ? 'rgba(255, 255, 255, 0.25)' : 'rgba(0, 0, 0, 0.18)',
        iconColor: isDark ? '#ffffff' : '#18181b',
      };
    }
    if (isNeon) {
      return {
        bg: category?.color ? (isDark ? category.color + '40' : category.color + '25') : (isDark ? '#1e1b4b' : '#ede9fe'),
        border: category?.color || colors.primary,
        iconColor: category?.color || colors.primary,
      };
    }
    if (isPastel) {
      return {
        bg: category?.color ? (isDark ? category.color + '30' : category.color + '15') : (isDark ? '#1e293b' : '#f8fafc'),
        border: isDark ? (category?.color || colors.border) : (category?.color ? category.color + '40' : '#e2e8f0'),
        iconColor: category?.color || (isDark ? '#f8fafc' : colors.text),
      };
    }
    // Default: MODERN_CLEAN and VIBRANT_3D
    return {
      bg: category?.color ? (isDark ? category.color + '35' : category.color + '22') : (isDark ? colors.surfaceVariant : '#f3f4f6'),
      border: category?.color || (isDark ? colors.border : '#e2e8f0'),
      iconColor: category?.color || (isDark ? '#ffffff' : colors.text),
    };
  };

  const badgeStyle = getCategoryBadgeStyle();

  if (showDualOverlap) {
    if (isLarge) {
      return (
        <View style={[styles.largeOverlapContainer, style]}>
          {/* Handshake Badge (Background, partially visible 75-80%) */}
          <View
            style={[
              styles.largeHandshakeBadge,
              {
                backgroundColor: handshakeBg,
                borderColor: colors.surface,
              },
            ]}
          >
            <MaterialCommunityIcons
              name="handshake"
              size={16}
              color={handshakeColor}
            />
          </View>

          {/* Category Expense Badge (Foreground, 100% full on top) */}
          <View
            style={[
              styles.largeCategoryBadge,
              {
                backgroundColor: badgeStyle.bg,
                borderColor: badgeStyle.border,
              },
            ]}
          >
            {isCustomIcon(category.icon) ? (
              <Image
                source={{ uri: getCategoryIconUri(category.icon)! }}
                style={{ width: 22, height: 22, borderRadius: 6 }}
                resizeMode="cover"
              />
            ) : (
              <MaterialCommunityIcons
                name={(category.icon || 'receipt') as any}
                size={20}
                color={badgeStyle.iconColor}
              />
            )}
          </View>
        </View>
      );
    }

    // Small Overlap (For transaction rows in Dashboard & Analytics)
    return (
      <View style={[styles.smallOverlapContainer, style]}>
        {/* Handshake Badge (Background layer, 70-80% visible) */}
        <View
          style={[
            styles.smallHandshakeBadge,
            {
              backgroundColor: handshakeBg,
              borderColor: isDark ? colors.card : '#ffffff',
            },
          ]}
        >
          <MaterialCommunityIcons
            name="handshake"
            size={10.5}
            color={handshakeColor}
          />
        </View>

        {/* Category Expense Badge (Foreground layer, 100% full on top) */}
        <View
          style={[
            styles.smallCategoryBadge,
            {
              backgroundColor: badgeStyle.bg,
              borderColor: badgeStyle.border,
            },
          ]}
        >
          {isCustomIcon(category.icon) ? (
            <Image
              source={{ uri: getCategoryIconUri(category.icon)! }}
              style={{ width: 13, height: 13, borderRadius: 4 }}
              resizeMode="cover"
            />
          ) : (
            <MaterialCommunityIcons
              name={(category.icon || 'receipt') as any}
              size={13}
              color={badgeStyle.iconColor}
            />
          )}
        </View>
      </View>
    );
  }

  // Single Badge fallback (Pure IOU, pure category, or transfer)
  const iconName = fallbackIcon || (isIou ? 'handshake-outline' : category?.icon || 'help-circle-outline');
  const iconColor = isMono
    ? (isDark ? '#ffffff' : '#18181b')
    : (fallbackColor || (isIou ? handshakeColor : category?.color || colors.textMuted));
  const bgColor = fallbackBgColor || (
    isMono
      ? (isDark ? '#27272a' : '#e4e4e7')
      : isIou
      ? handshakeBg
      : category?.color
      ? category.color + (isDark ? '25' : '15')
      : isDark
      ? colors.surfaceVariant
      : '#f8f8f8'
  );

  const containerSizeStyle = isLarge ? styles.largeSingleContainer : styles.smallSingleContainer;

  return (
    <View
      style={[
        containerSizeStyle,
        {
          backgroundColor: bgColor,
          borderColor: isLarge ? colors.border : 'transparent',
          borderWidth: isLarge ? 1 : 0,
        },
        style,
      ]}
    >
      {isCustomIcon(iconName) ? (
        <Image
          source={{ uri: getCategoryIconUri(iconName)! }}
          style={{
            width: isLarge ? 24 : 18,
            height: isLarge ? 24 : 18,
            borderRadius: isLarge ? 6 : 4,
          }}
          resizeMode="cover"
        />
      ) : (
        <MaterialCommunityIcons
          name={iconName as any}
          size={isLarge ? 22 : 18}
          color={iconColor}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  // Small Overlap Styles (List rows)
  smallOverlapContainer: {
    width: 34,
    height: 34,
    position: 'relative',
    marginRight: 10,
    alignSelf: 'center',
  },
  smallHandshakeBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 19,
    height: 19,
    borderRadius: 9.5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  smallCategoryBadge: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 25,
    height: 25,
    borderRadius: 12.5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  smallSingleContainer: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    alignSelf: 'center',
  },

  // Large Overlap Styles (Modal headers)
  largeOverlapContainer: {
    width: 52,
    height: 48,
    position: 'relative',
    alignSelf: 'center',
    marginBottom: 8,
  },
  largeHandshakeBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  largeCategoryBadge: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  largeSingleContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
});
