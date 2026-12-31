import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Text } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { ThemeProvider, useAppTheme, midnightColors } from '../../src/context/ThemeContext';
import { FrostedSurface, getGlassCardStyle } from '../../src/components/ui/FrostedGlass';
import AppearanceSettingsScreen from '../../src/screens/AppearanceSettingsScreen';
import SettingsScreen from '../../src/screens/SettingsScreen';

jest.mock('expo-application', () => ({
    nativeApplicationVersion: '1.1.0',
    nativeBuildVersion: '2',
}));

jest.mock('../../src/context/LanguageContext', () => {
    const en = require('../../src/i18n/locales/en').default;
    const resolve = (key: string) => {
        const parts = key.split('.');
        let cur: any = en;
        for (const p of parts) {
            cur = cur?.[p];
        }
        return typeof cur === 'string' ? cur : key;
    };
    return {
        useLanguage: () => ({
            t: resolve,
            currentLanguage: 'en',
            setLanguage: jest.fn(),
            languageOptions: [{ code: 'en', name: 'English', nativeName: 'English', flag: '🇺🇸' }],
        }),
    };
});

jest.mock('../../src/context/CurrencyContext', () => ({
    useCurrency: () => ({
        currencySymbol: '₹',
        numberFormat: 'INDIAN',
    }),
}));

jest.mock('../../src/services/SecurityLockService', () => ({
    isAppLockEnabled: jest.fn(async () => false),
}));

jest.mock('../../src/services/BudgetAlertService', () => ({
    isBudgetAlertsEnabled: jest.fn(async () => true),
}));

jest.mock('../../src/services/UpdateService', () => ({
    checkAppUpdate: jest.fn(async () => {}),
}));

jest.mock('../../src/services/AuthService', () => ({
    getUserUpiId: jest.fn(async () => 'ayan@okhdfc'),
    saveUserUpiId: jest.fn(async (v: string) => v || null),
    getSavedUserProfile: jest.fn(async () => ({
        uid: 'u1',
        displayName: 'Ayan',
        email: 'ayan@example.com',
        upiId: 'ayan@okhdfc',
    })),
}));

jest.mock('../../src/services/GroupService', () => ({
    updateUserUpiInAllGroups: jest.fn(async () => {}),
}));

const mockAuthUser = {
    uid: 'u1',
    displayName: 'Ayan',
    email: 'ayan@example.com',
    upiId: 'ayan@okhdfc',
};

jest.mock('../../src/context/AuthContext', () => ({
    useAuth: () => ({
        user: mockAuthUser,
        isLoading: false,
        isSigningIn: false,
        lastSignInTime: null,
        signIn: jest.fn(),
        signOut: jest.fn(),
        switchAccount: jest.fn(),
        refreshAuth: jest.fn(async () => {}),
        clearLastSignIn: jest.fn(),
    }),
}));

const ThemeProbe = () => {
    const { frostedGlass, setFrostedGlass, themeMode, iconTheme } = useAppTheme();
    return (
        <>
            <Text testID="theme-state">{`${themeMode}|${iconTheme}`}</Text>
            <Text testID="glass-state">{String(frostedGlass)}</Text>
            <Text testID="disable-glass" onPress={() => setFrostedGlass(false)}>
                Turn Off
            </Text>
            <FrostedSurface testID="probe-card" borderRadius={20}>
                <Text>Glass Card</Text>
            </FrostedSurface>
        </>
    );
};

describe('Frosted Glass Effects & Settings Icon Theme Info', () => {
    beforeEach(async () => {
        jest.clearAllMocks();
        await AsyncStorage.clear();
    });

    test('Frosted glass is ON by default, renders edge-only glass sheen, and persists toggle OFF cleanly', async () => {
        await render(
            <ThemeProvider>
                <ThemeProbe />
            </ThemeProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId('theme-state').props.children).toBe('MIDNIGHT|MODERN_CLEAN');
            expect(screen.getByTestId('glass-state').props.children).toBe('true');
        });
        expect(screen.getAllByTestId('frosted-glass-sheen').length).toBeGreaterThan(0);

        await act(async () => {
            fireEvent.press(screen.getByTestId('disable-glass'));
        });

        await waitFor(() => {
            expect(screen.getByTestId('glass-state').props.children).toBe('false');
        });
        expect(screen.queryAllByTestId('frosted-glass-sheen')).toHaveLength(0);
        expect(await AsyncStorage.getItem('@app_frosted_glass')).toBe('false');
    });

    test('getGlassCardStyle keeps deep interior for OLED with glass edges/elevation vs flat when OFF', () => {
        const glassStyle = getGlassCardStyle(midnightColors, true, true, { borderRadius: 20, elevated: 'high' });
        const flatStyle = getGlassCardStyle(midnightColors, true, false, { borderRadius: 20, elevated: 'high' });

        expect((glassStyle.elevation as number)).toBeGreaterThan((flatStyle.elevation as number));
        expect(glassStyle.backgroundColor).toBe('#0e1118');
        expect(glassStyle.borderTopColor).toBe('rgba(255, 255, 255, 0.34)');
        expect(glassStyle.borderLeftColor).toBe('rgba(255, 255, 255, 0.20)');
        expect(flatStyle.backgroundColor).toBe(midnightColors.card);
    });

    test('Personalization (AppearanceSettingsScreen) shows Live Card Preview & Frosted Glass switch toggling OFF live', async () => {
        await render(
            <PaperProvider>
                <ThemeProvider>
                    <AppearanceSettingsScreen />
                </ThemeProvider>
            </PaperProvider>
        );

        await waitFor(() => {
            expect(screen.getByText('Frosted Glass Effects')).toBeTruthy();
            expect(screen.getByText('Live Card Preview')).toBeTruthy();
        });

        expect(screen.getAllByTestId('frosted-glass-sheen').length).toBeGreaterThan(0);

        const switchControl = screen.getByTestId('frosted-glass-switch');
        await act(async () => {
            fireEvent(switchControl, 'onValueChange', false);
        });

        await waitFor(() => {
            expect(screen.queryAllByTestId('frosted-glass-sheen')).toHaveLength(0);
        });
        expect(await AsyncStorage.getItem('@app_frosted_glass')).toBe('false');
    });

    test('SettingsScreen shows both active Theme Mode (OLED) and active Icon Theme badges side-by-side', async () => {
        await AsyncStorage.setItem('@app_theme', 'MIDNIGHT');
        await AsyncStorage.setItem('@app_icon_theme', 'VIBRANT_3D');

        await render(
            <PaperProvider>
                <ThemeProvider>
                    <SettingsScreen />
                </ThemeProvider>
            </PaperProvider>
        );

        await waitFor(() => {
            expect(screen.getByText('OLED')).toBeTruthy();
            expect(screen.getByText('Vibrant 3D')).toBeTruthy();
            expect(screen.getByText('Vibrant 3D • Glass On')).toBeTruthy();
        });
        expect(screen.getByText(/Permanently synced with your Google account/)).toBeTruthy();
    });

    test('SettingsScreen defaults cleanly to OLED (MIDNIGHT) and Modern Clean icons with fresh storage even under light OS scheme', async () => {
        const rn = require('react-native');
        const schemeSpy = jest.spyOn(rn, 'useColorScheme').mockReturnValue('light');
        try {
            await render(
                <PaperProvider>
                    <ThemeProvider>
                        <SettingsScreen />
                    </ThemeProvider>
                </PaperProvider>
            );

            await waitFor(() => {
                expect(screen.getByText('OLED')).toBeTruthy();
                expect(screen.getByText('Modern Clean')).toBeTruthy();
                expect(screen.getByText('Modern Clean • Glass On')).toBeTruthy();
            });
        } finally {
            schemeSpy.mockRestore();
        }
    });
});
