// src/components/AppStartupLoadingScreen.tsx
import React, { useEffect, useState } from 'react';
import {
  View,
  StyleSheet,
  Image,
  StatusBar,
  TouchableOpacity,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Text, ActivityIndicator } from 'react-native-paper';
import Svg, { Path, Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';

interface AppStartupLoadingScreenProps {
  error?: Error | null;
  onRetry?: () => void;
  progress?: number;
  statusText?: string;
}

const STATUS_MESSAGES = [
  'Securing your offline vault...',
  'Preparing your smart ledger...',
  'Syncing accounts & schedules...',
  'Almost ready...',
];

const clampProgress = (value: number): number => Math.max(0.08, Math.min(1, value));

export const AppStartupLoadingScreen: React.FC<AppStartupLoadingScreenProps> = ({
  error,
  onRetry,
  progress,
  statusText,
}) => {
  const { colors, isDark, themeMode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [statusIndex, setStatusIndex] = useState(0);
  const targetProgress = clampProgress(progress ?? 0.85);

  // UI-thread Reanimated animations (start opaque at 1 so hiding OS splash has zero flicker)
  const pulseScale = useSharedValue(1);
  const progressSV = useSharedValue(progress !== undefined ? clampProgress(progress) : 0.18);

  useEffect(() => {
    pulseScale.value = withRepeat(
      withSequence(
        withTiming(1.05, { duration: 1000, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      false
    );

    // Cycle fallback status messages only when explicit statusText isn't supplied
    const interval = setInterval(() => {
      setStatusIndex((prev) => (prev + 1) % STATUS_MESSAGES.length);
    }, 900);

    return () => {
      cancelAnimation(pulseScale);
      clearInterval(interval);
    };
  }, [pulseScale]);

  useEffect(() => {
    progressSV.value = withTiming(targetProgress, {
      duration: progress !== undefined ? 280 : 1600,
      easing: Easing.out(Easing.cubic),
    });
    return () => {
      cancelAnimation(progressSV);
    };
  }, [progressSV, targetProgress, progress]);

  const logoAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  const progressAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progressSV.value }],
  }));

  const isOled = themeMode === 'MIDNIGHT';
  const displayStatusText = statusText || STATUS_MESSAGES[statusIndex];
  const displayPercent = Math.round(targetProgress * 100);

  return (
    <View testID="startup-loading-screen" style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.background}
      />

      <View
        style={[
          styles.contentWrapper,
          {
            paddingTop: insets.top + 40,
            paddingBottom: insets.bottom + 24,
          },
        ]}
      >
        {/* CENTER HERO AREA */}
        <View style={styles.centerHero}>
          {/* LOGO CONTAINER WITH AMBIENT GLOW */}
          <Animated.View
            style={[
              styles.logoWrapper,
              logoAnimatedStyle,
              {
                backgroundColor: colors.logoBg,
                borderColor: colors.logoBorder,
                shadowColor: isDark ? '#6366f1' : '#4306cd',
                shadowOpacity: isDark ? (isOled ? 0 : 0.35) : 0.15,
                elevation: isOled ? 0 : 6,
              },
            ]}
          >
            <Image
              source={require('../assets/images/logo-navbar.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
          </Animated.View>

          {/* BRAND TITLES */}
          <Text style={[styles.brandTitle, { color: colors.text }]}>CleverCash</Text>
          <Text style={[styles.brandSubtitle, { color: colors.textSecondary }]}>
            Smart Finance & Splits
          </Text>

          {/* PROGRESS OR ERROR AREA */}
          {error ? (
            <View
              style={[
                styles.errorCard,
                {
                  backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2',
                  borderColor: isDark ? '#ef4444' : '#fca5a5',
                },
              ]}
            >
              <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                <Circle cx={12} cy={12} r={9} stroke="#ef4444" strokeWidth={2} />
                <Path d="M12 8v5M12 16h.01" stroke="#ef4444" strokeWidth={2} strokeLinecap="round" />
              </Svg>
              <View style={{ flex: 1 }}>
                <Text style={styles.errorTitle}>Failed to open vault</Text>
                <Text style={styles.errorDesc}>{error.message || 'Database could not be initialized'}</Text>
              </View>
              {onRetry && (
                <TouchableOpacity activeOpacity={0.7} style={styles.retryBtn} onPress={onRetry}>
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <View style={styles.statusArea}>
              {/* PROGRESS BAR */}
              <View
                testID="startup-loading-bar"
                accessibilityRole="progressbar"
                accessibilityValue={{ min: 0, max: 100, now: displayPercent }}
                style={[
                  styles.progressBarBackground,
                  {
                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#e2e8f0',
                    borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#cbd5e1',
                  },
                ]}
              >
                <Animated.View
                  testID="startup-loading-bar-fill"
                  style={[
                    styles.progressBarFill,
                    { backgroundColor: isDark ? '#6366f1' : colors.primary },
                    progressAnimatedStyle,
                  ]}
                />
              </View>

              {/* DYNAMIC COPY */}
              <View style={styles.statusRow}>
                <ActivityIndicator
                  size={14}
                  color={isDark ? '#818cf8' : colors.primary}
                  style={{ marginRight: 8 }}
                />
                <Text testID="startup-loading-status" style={[styles.statusText, { color: colors.textSecondary }]}>
                  {displayStatusText}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* BOTTOM SECURITY TRUST BADGE */}
        <View style={styles.footerContainer}>
          <View
            style={[
              styles.trustBadge,
              {
                backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
              <Path
                d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z"
                stroke={isDark ? '#34d399' : '#059669'}
                strokeWidth={2}
                strokeLinejoin="round"
              />
              <Path
                d="M9.5 12l1.8 1.8L15 10"
                stroke={isDark ? '#34d399' : '#059669'}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
            <Text style={[styles.trustBadgeText, { color: colors.textSecondary }]}>
              100% Private • Offline-First Ledger
            </Text>
          </View>
          <Text style={[styles.subFooterText, { color: colors.textMuted }]}>
            Your financial data stays securely on your device
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000000',
  },
  contentWrapper: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },
  centerHero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  logoWrapper: {
    width: 88,
    height: 88,
    borderRadius: 24,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 16,
  },
  logoImage: {
    width: '88%',
    height: '88%',
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  brandSubtitle: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4,
    letterSpacing: 0.2,
  },
  statusArea: {
    marginTop: 32,
    alignItems: 'center',
    width: 240,
  },
  progressBarBackground: {
    width: 224,
    height: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: 14,
  },
  progressBarFill: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
    transformOrigin: 'left',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 28,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
    width: '100%',
    maxWidth: 320,
  },
  errorTitle: {
    color: '#ef4444',
    fontSize: 13,
    fontWeight: '800',
  },
  errorDesc: {
    color: '#991b1b',
    fontSize: 11,
    marginTop: 2,
  },
  retryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#ef4444',
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  footerContainer: {
    alignItems: 'center',
  },
  trustBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    gap: 6,
    marginBottom: 6,
  },
  trustBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  subFooterText: {
    fontSize: 11,
    textAlign: 'center',
  },
});
