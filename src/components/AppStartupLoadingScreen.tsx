// src/components/AppStartupLoadingScreen.tsx
import React, { useEffect, useState } from 'react';
import {
  View,
  StyleSheet,
  Image,
  Animated,
  Easing,
  StatusBar,
  TouchableOpacity,
} from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';

interface AppStartupLoadingScreenProps {
  error?: Error | null;
  onRetry?: () => void;
}

const STATUS_MESSAGES = [
  'Securing your offline vault...',
  'Preparing your smart ledger...',
  'Syncing accounts & balances...',
  'Almost ready...',
];

export const AppStartupLoadingScreen: React.FC<AppStartupLoadingScreenProps> = ({
  error,
  onRetry,
}) => {
  const { colors, isDark, themeMode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [statusIndex, setStatusIndex] = useState(0);

  // Animations (React 19 compliant)
  const [pulseAnim] = useState(() => new Animated.Value(1));
  const [fadeAnim] = useState(() => new Animated.Value(0));
  const [progressAnim] = useState(() => new Animated.Value(0.15));

  useEffect(() => {
    // Fade in
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 350,
      useNativeDriver: true,
    }).start();

    // Pulse logo
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.05,
          duration: 1000,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1000,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    pulse.start();

    // Progress bar animation
    Animated.timing(progressAnim, {
      toValue: 0.9,
      duration: 1800,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();

    // Cycle friendly status messages
    const interval = setInterval(() => {
      setStatusIndex((prev) => (prev + 1) % STATUS_MESSAGES.length);
    }, 900);

    return () => {
      pulse.stop();
      clearInterval(interval);
    };
  }, [fadeAnim, progressAnim, pulseAnim]);

  const isOled = themeMode === 'MIDNIGHT';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.background}
      />

      <Animated.View
        style={[
          styles.contentWrapper,
          {
            opacity: fadeAnim,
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
              {
                transform: [{ scale: pulseAnim }],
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
              <MaterialCommunityIcons name="alert-circle-outline" size={24} color="#ef4444" />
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
                style={[
                  styles.progressBarBackground,
                  { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#e2e8f0' },
                ]}
              >
                <Animated.View
                  style={[
                    styles.progressBarFill,
                    {
                      backgroundColor: isDark ? '#6366f1' : colors.primary,
                      width: progressAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0%', '100%'],
                      }),
                    },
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
                <Text style={[styles.statusText, { color: colors.textSecondary }]}>
                  {STATUS_MESSAGES[statusIndex]}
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
            <MaterialCommunityIcons
              name="shield-lock-outline"
              size={15}
              color={isDark ? '#34d399' : '#059669'}
            />
            <Text style={[styles.trustBadgeText, { color: colors.textSecondary }]}>
              100% Private • Offline-First Ledger
            </Text>
          </View>
          <Text style={[styles.subFooterText, { color: colors.textMuted }]}>
            Your financial data stays securely on your device
          </Text>
        </View>
      </Animated.View>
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
    marginTop: 36,
    alignItems: 'center',
    width: 200,
  },
  progressBarBackground: {
    width: 180,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 16,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 2,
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
