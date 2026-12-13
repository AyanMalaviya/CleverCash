// src/components/ThemedAlertModal.tsx
import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Pressable,
  useWindowDimensions,
  ScrollView,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import {
  ThemedAlertData,
  ThemedAlertButton,
  subscribeToThemedAlerts,
  hideThemedAlert,
} from '../services/ThemedAlertService';

interface IconDescriptor {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
  bgColor: string;
}

export const ThemedAlertModal: React.FC = () => {
  const { colors, isDark, themeMode } = useAppTheme();
  const { t } = useLanguage();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const dialogWidth = Math.min(Math.max(windowWidth - 40, 260), 380);
  const dialogMaxHeight = Math.max(240, windowHeight * 0.86);
  const msgMaxHeight = Math.max(100, Math.min(260, windowHeight * 0.38));

  const getLocalizedButtonText = (rawText?: string) => {
    if (!rawText) return t('common.ok');
    const lower = rawText.trim().toLowerCase();
    if (lower === 'ok') return t('common.ok');
    if (lower === 'cancel') return t('common.cancel');
    if (lower === 'delete') return t('common.delete');
    if (lower === 'remove') return t('common.remove');
    if (lower === 'confirm') return t('common.confirm');
    if (lower === 'save') return t('common.save');
    if (lower === 'done') return t('common.done');
    if (lower === 'close') return t('common.close');
    if (lower === 'yes') return t('common.yes');
    if (lower === 'no') return t('common.no');
    if (lower === 'retry') return t('common.retry');
    if (lower.includes('report bug')) return t('errors.reportBug');
    if (lower.includes('sign out')) return t('drawer.signOut');
    return rawText;
  };
  const [alertData, setAlertData] = useState<ThemedAlertData | null>(null);
  const fadeSV = useSharedValue(0);
  const scaleSV = useSharedValue(0.92);

  useEffect(() => {
    const unsubscribe = subscribeToThemedAlerts((data) => {
      setAlertData(data);
      cancelAnimation(fadeSV);
      cancelAnimation(scaleSV);
      if (data) {
        fadeSV.value = 0;
        scaleSV.value = 0.92;
        fadeSV.value = withTiming(1, { duration: 180 });
        scaleSV.value = withSpring(1, { damping: 16, stiffness: 240, mass: 0.85 });
      } else {
        fadeSV.value = 0;
        scaleSV.value = 0.92;
      }
    });

    return () => {
      cancelAnimation(fadeSV);
      cancelAnimation(scaleSV);
      unsubscribe();
    };
  }, [fadeSV, scaleSV]);

  const dialogAnimatedStyle = useAnimatedStyle(() => ({
    opacity: fadeSV.value,
    transform: [{ scale: scaleSV.value }],
  }));

  if (!alertData) return null;

  const handleDismiss = () => {
    hideThemedAlert();
    alertData.options?.onDismiss?.();
  };

  const handleButtonPress = (button: ThemedAlertButton) => {
    hideThemedAlert();
    if (button.onPress) {
      setTimeout(() => {
        try {
          button.onPress?.();
        } catch (e) {
          console.error('Error executing alert button callback:', e);
        }
      }, 50);
    }
  };

  // Resolve contextual icon and accent colors based on title, message, and button styles
  const resolveIconDescriptor = (): IconDescriptor => {
    const text = `${alertData.title} ${alertData.message || ''}`.toLowerCase();
    const hasDestructive = alertData.buttons?.some(
      (b) =>
        b.style === 'destructive' ||
        ['delete', 'remove', 'clear', 'reset', 'leave', 'decline'].some((w) =>
          (b.text || '').toLowerCase().includes(w)
        )
    );

    if (
      hasDestructive ||
      text.includes('delete') ||
      text.includes('reset') ||
      text.includes('remove') ||
      text.includes('recycle')
    ) {
      return {
        icon: 'trash-can-outline',
        color: colors.error,
        bgColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#fee2e2',
      };
    }

    if (
      text.includes('error') ||
      text.includes('failed') ||
      text.includes('denied') ||
      text.includes('mismatch')
    ) {
      return {
        icon: 'alert-circle-outline',
        color: colors.error,
        bgColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#fee2e2',
      };
    }

    if (
      text.includes('success') ||
      text.includes('confirmed') ||
      text.includes('logged') ||
      text.includes('activated') ||
      text.includes('switched')
    ) {
      return {
        icon: 'check-circle-outline',
        color: colors.success,
        bgColor: isDark ? 'rgba(16, 185, 129, 0.16)' : '#dcfce7',
      };
    }

    if (
      text.includes('security') ||
      text.includes('lock') ||
      text.includes('pin') ||
      text.includes('biometric') ||
      text.includes('password')
    ) {
      return {
        icon: 'shield-check-outline',
        color: colors.primary,
        bgColor: isDark ? 'rgba(187, 134, 252, 0.16)' : '#f3e8ff',
      };
    }

    if (
      text.includes('update') ||
      text.includes('download') ||
      text.includes('version') ||
      text.includes('cloud') ||
      text.includes('backup')
    ) {
      return {
        icon: 'cloud-download-outline',
        color: colors.info,
        bgColor: isDark ? 'rgba(56, 189, 248, 0.16)' : '#e0f2fe',
      };
    }

    if (
      text.includes('warning') ||
      text.includes('oops') ||
      text.includes('required') ||
      text.includes('invalid') ||
      text.includes('notice') ||
      text.includes('alert')
    ) {
      return {
        icon: 'alert-outline',
        color: colors.warning,
        bgColor: isDark ? 'rgba(245, 158, 11, 0.16)' : '#fef3c7',
      };
    }

    if (text.includes('notifications') || text.includes('reminder')) {
      return {
        icon: 'bell-outline',
        color: colors.warning,
        bgColor: isDark ? 'rgba(245, 158, 11, 0.16)' : '#fef3c7',
      };
    }

    // Default information / question icon
    return {
      icon: 'information-outline',
      color: colors.primary,
      bgColor: isDark ? 'rgba(187, 134, 252, 0.16)' : '#f3e8ff',
    };
  };

  const iconDesc = resolveIconDescriptor();
  const buttons = alertData.buttons && alertData.buttons.length > 0 ? alertData.buttons : [{ text: 'OK' }];
  const isMultiButton = buttons.length > 2;
  const isTwoButtons = buttons.length === 2;

  return (
    <Modal
      transparent
      visible={true}
      animationType="none"
      onRequestClose={() => {
        if (alertData.options?.cancelable !== false) {
          handleDismiss();
        }
      }}
    >
      <View style={styles.backdropContainer}>
        {/* Backdrop Pressable */}
        <Pressable
          style={[styles.backdrop, { backgroundColor: colors.modalBackdrop }]}
          onPress={() => {
            if (alertData.options?.cancelable !== false) {
              handleDismiss();
            }
          }}
        />

        {/* Themed Dialog Card */}
        <Animated.View
          style={[
            styles.dialogCard,
            {
              width: dialogWidth,
              maxHeight: dialogMaxHeight,
              backgroundColor: colors.surface,
              borderColor:
                themeMode === 'MIDNIGHT'
                  ? '#27272a'
                  : isDark
                  ? 'rgba(255, 255, 255, 0.12)'
                  : '#e2e8f0',
            },
            dialogAnimatedStyle,
          ]}
        >
          {/* Contextual Icon Header */}
          <View style={[styles.iconCircle, { backgroundColor: iconDesc.bgColor }]}>
            <MaterialCommunityIcons name={iconDesc.icon} size={28} color={iconDesc.color} />
          </View>

          {/* Dialog Title */}
          <Text style={[styles.titleText, { color: colors.text }]}>{alertData.title}</Text>

          {/* Dialog Message */}
          {alertData.message ? (
            <ScrollView style={{ maxHeight: msgMaxHeight }} showsVerticalScrollIndicator={false}>
              <Text style={[styles.messageText, { color: colors.textSecondary }]}>
                {alertData.message}
              </Text>
            </ScrollView>
          ) : null}

          {/* Action Buttons */}
          <View style={[styles.buttonArea, isMultiButton ? styles.buttonAreaStacked : undefined]}>
            {isTwoButtons ? (
              <View style={styles.twoButtonRow}>
                {buttons.map((btn, index) => {
                  const isCancel = btn.style === 'cancel' || btn.text?.toLowerCase() === 'cancel';
                  const isReportBug = (btn.text || '').toLowerCase().includes('report bug');
                  const isDestructive =
                    btn.style === 'destructive' ||
                    ['delete', 'remove', 'clear', 'reset', 'leave', 'decline'].some((w) =>
                      (btn.text || '').toLowerCase().includes(w)
                    );

                  return (
                    <TouchableOpacity
                      key={`${btn.text}_${index}`}
                      activeOpacity={0.75}
                      onPress={() => handleButtonPress(btn)}
                      style={[
                        styles.dialogButton,
                        styles.halfButton,
                        isCancel
                          ? [styles.cancelButton, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]
                          : isDestructive
                          ? [styles.actionButton, { backgroundColor: colors.error }]
                          : [styles.actionButton, { backgroundColor: colors.primary }],
                      ]}
                    >
                      {isReportBug && (
                        <MaterialCommunityIcons name="email-fast-outline" size={16} color={isDestructive ? '#ffffff' : colors.onPrimary} style={{ marginRight: 6 }} />
                      )}
                      <Text
                        style={[
                          styles.buttonText,
                          isCancel
                            ? { color: colors.textSecondary, fontWeight: '600' }
                            : { color: isDestructive ? '#ffffff' : colors.onPrimary, fontWeight: '700' },
                        ]}
                        numberOfLines={1}
                      >
                        {getLocalizedButtonText(btn.text)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : isMultiButton ? (
              <View style={styles.stackedButtonCol}>
                {buttons.map((btn, index) => {
                  const isCancel = btn.style === 'cancel' || btn.text?.toLowerCase() === 'cancel';
                  const isReportBug = (btn.text || '').toLowerCase().includes('report bug');
                  const isDestructive =
                    btn.style === 'destructive' ||
                    ['delete', 'remove', 'clear', 'reset', 'leave', 'decline'].some((w) =>
                      (btn.text || '').toLowerCase().includes(w)
                    );

                  return (
                    <TouchableOpacity
                      key={`${btn.text}_${index}`}
                      activeOpacity={0.75}
                      onPress={() => handleButtonPress(btn)}
                      style={[
                        styles.dialogButton,
                        styles.fullButton,
                        isCancel
                          ? [styles.cancelButton, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]
                          : isDestructive
                          ? [styles.actionButton, { backgroundColor: colors.error }]
                          : [styles.actionButton, { backgroundColor: colors.primary }],
                      ]}
                    >
                      {isReportBug && (
                        <MaterialCommunityIcons name="email-fast-outline" size={16} color={isDestructive ? '#ffffff' : colors.onPrimary} style={{ marginRight: 6 }} />
                      )}
                      <Text
                        style={[
                          styles.buttonText,
                          isCancel
                            ? { color: colors.textSecondary, fontWeight: '600' }
                            : { color: isDestructive ? '#ffffff' : colors.onPrimary, fontWeight: '700' },
                        ]}
                        numberOfLines={1}
                      >
                        {getLocalizedButtonText(btn.text)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              // Single button layout
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => handleButtonPress(buttons[0])}
                style={[styles.dialogButton, styles.fullButton, { backgroundColor: colors.primary }]}
              >
                {(buttons[0]?.text || '').toLowerCase().includes('report bug') && (
                  <MaterialCommunityIcons name="email-fast-outline" size={16} color={colors.onPrimary} style={{ marginRight: 6 }} />
                )}
                <Text style={[styles.buttonText, { color: colors.onPrimary, fontWeight: '700' }]}>
                  {getLocalizedButtonText(buttons[0]?.text)}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdropContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  dialogCard: {
    borderRadius: 24,
    borderWidth: 1.5,
    paddingTop: 24,
    paddingBottom: 20,
    paddingHorizontal: 22,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 18,
    elevation: 10,
  },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  titleText: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
    textAlign: 'center',
    marginBottom: 8,
  },
  messageText: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  buttonArea: {
    width: '100%',
    marginTop: 18,
  },
  buttonAreaStacked: {
    marginTop: 16,
  },
  twoButtonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  stackedButtonCol: {
    flexDirection: 'column',
    gap: 8,
    width: '100%',
  },
  dialogButton: {
    flexDirection: 'row',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfButton: {
    flex: 1,
  },
  fullButton: {
    width: '100%',
  },
  actionButton: {
    elevation: 1,
  },
  cancelButton: {
    borderWidth: 1,
  },
  buttonText: {
    fontSize: 14.5,
    letterSpacing: 0.1,
  },
});

export default ThemedAlertModal;
