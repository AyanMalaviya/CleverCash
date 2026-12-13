import React, { useEffect, useMemo, useState } from 'react';
import { StatusBar, View } from 'react-native';
import { Stack, ThemeProvider as NavThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PostHogProvider } from 'posthog-react-native';

import { posthog } from '../config/posthog';
import { AuthProvider } from '../context/AuthContext';
import { CurrencyProvider } from '../context/CurrencyContext';
import { DatabaseProvider } from '../context/DatabaseContext';
import { LanguageProvider, useLanguage } from '../context/LanguageContext';
import { ThemeProvider, useAppTheme } from '../context/ThemeContext';
import { AutoRestoreModal } from '../components/AutoRestoreModal';
import { FeedbackToastOverlay } from '../components/FeedbackToastOverlay';
import { RootErrorBoundary, RootHarness } from '../components/RootBootstrap';
import { ThemedAlertModal } from '../components/ThemedAlertModal';

function RootAppContent() {
    const { paperTheme, navTheme, isDark, colors, isThemeLoaded } = useAppTheme();
    const { t } = useLanguage();
    const [isRootLaidOut, setIsRootLaidOut] = useState(false);
    const [fontsLoaded, fontError] = useFonts({
        ...MaterialCommunityIcons.font,
        ...Ionicons.font,
    });
    const fontsReady = fontsLoaded || Boolean(fontError);

    // Hide the static OS logo-only splash as soon as the themed React tree paints,
    // revealing AppStartupLoadingScreen with its live progress bar while DB & fonts finish loading.
    useEffect(() => {
        if (isThemeLoaded && isRootLaidOut) {
            SplashScreen.hideAsync().catch(() => {});
        }
    }, [isThemeLoaded, isRootLaidOut]);

    useEffect(() => {
        const timer = setTimeout(() => {
            SplashScreen.hideAsync().catch(() => {});
        }, 1200);
        return () => clearTimeout(timer);
    }, []);

    const stackScreenOptions = useMemo(
        () => ({
            headerStyle: { backgroundColor: colors.surface },
            headerShadowVisible: false,
            headerTintColor: colors.text,
            headerTitleStyle: { fontWeight: '800' as const, fontSize: 18, color: colors.text },
            animation: 'slide_from_right' as const,
        }),
        [colors.surface, colors.text]
    );

    const stack = (
        <Stack screenOptions={stackScreenOptions}>
            <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
            <Stack.Screen name="add-transaction" options={{ title: t('addTransaction.title'), presentation: 'modal' }} />
            <Stack.Screen name="add-account" options={{ title: t('manageAccounts.addAccount'), presentation: 'modal' }} />
            <Stack.Screen name="add-category" options={{ title: t('manageCategories.addCategory'), presentation: 'modal' }} />
            <Stack.Screen name="add-schedule" options={{ title: t('schedules.addSchedule'), presentation: 'modal' }} />
            <Stack.Screen name="add-transfer" options={{ title: t('transfer.title') }} />
            <Stack.Screen name="iou-accounts" options={{ headerShown: false }} />
            <Stack.Screen name="person-ledger" options={{ headerShown: false }} />
            <Stack.Screen name="recycle-bin" options={{ headerShown: false }} />
            <Stack.Screen name="balance-fix" options={{ headerShown: false }} />
            <Stack.Screen name="appearance-settings" options={{ title: t('appearance.title') }} />
            <Stack.Screen name="currency-settings" options={{ title: t('currency.title') }} />
            <Stack.Screen name="security-settings" options={{ title: t('security.title') }} />
            <Stack.Screen name="backup-settings" options={{ title: t('backup.title') }} />
            <Stack.Screen name="notification-settings" options={{ title: t('notifications.title') }} />
            <Stack.Screen name="privacy-terms" options={{ title: t('settings.privacyTerms') }} />
        </Stack>
    );

    return (
        <NavThemeProvider value={navTheme}>
            <PaperProvider theme={paperTheme}>
                <View
                    style={{ flex: 1, backgroundColor: colors.background }}
                    onLayout={() => setIsRootLaidOut(true)}
                >
                    <RootHarness fontsReady={fontsReady}>
                        {posthog ? (
                            <PostHogProvider client={posthog} autocapture={{ captureScreens: false, captureTouches: false }}>
                                {stack}
                            </PostHogProvider>
                        ) : (
                            stack
                        )}
                    </RootHarness>
                    <ThemedAlertModal />
                    <FeedbackToastOverlay />
                    <AutoRestoreModal />
                    <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.headerBg} />
                </View>
            </PaperProvider>
        </NavThemeProvider>
    );
}

export default function RootLayout() {
    return (
        <SafeAreaProvider style={{ flex: 1, backgroundColor: '#000000' }}>
            <KeyboardProvider>
                <RootErrorBoundary>
                    <ThemeProvider>
                        <CurrencyProvider>
                            <LanguageProvider>
                                <DatabaseProvider>
                                    <AuthProvider>
                                        <RootAppContent />
                                    </AuthProvider>
                                </DatabaseProvider>
                            </LanguageProvider>
                        </CurrencyProvider>
                    </ThemeProvider>
                </RootErrorBoundary>
            </KeyboardProvider>
        </SafeAreaProvider>
    );
}
