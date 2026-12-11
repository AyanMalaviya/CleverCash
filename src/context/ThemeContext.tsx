// src/context/ThemeContext.tsx
import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MD3LightTheme, MD3DarkTheme, MD3Theme } from 'react-native-paper';
import { DefaultTheme as NavDefaultTheme, DarkTheme as NavDarkTheme, Theme as NavTheme } from 'expo-router';
import * as SystemUI from 'expo-system-ui';

export type ThemeMode = 'LIGHT' | 'DARK' | 'MIDNIGHT' | 'SYSTEM';
export type IconTheme = 'MODERN_CLEAN' | 'VIBRANT_3D' | 'MONOCHROME' | 'NEON_CYBER' | 'PASTEL_SOFT';

export interface AppColors {
    isDark: boolean;
    // Core background and surface
    background: string;
    surface: string;
    surfaceVariant: string;
    surfaceElevated: string;
    
    // Borders & dividers
    border: string;
    borderSubtle: string;
    divider: string;
    
    // Typography
    text: string;
    textSecondary: string;
    textMuted: string;
    
    // Brand / Primary
    primary: string;
    primaryLight: string;
    primaryDark: string;
    onPrimary: string;
    fabBg: string;
    fabIcon: string;
    
    // Status colors
    success: string;
    successLight: string;
    successDark: string;
    
    error: string;
    errorLight: string;
    errorDark: string;
    
    warning: string;
    warningLight: string;
    warningDark: string;
    
    info: string;
    infoLight: string;
    infoDark: string;
    
    // UI Elements
    card: string;
    cardBorder: string;
    inputBg: string;
    chipBg: string;
    chipText: string;
    modalBackdrop: string;
    modalBg: string;
    
    // Navigation
    tabBarBg: string;
    tabBarBorder: string;
    tabBarActive: string;
    tabBarInactive: string;
    headerBg: string;
    headerText: string;
    headerBorder: string;
    drawerBg: string;
    drawerItemBg: string;
    logoBg: string;
    logoBorder: string;
}

export const lightColors: AppColors = {
    isDark: false,
    background: '#f8f9fa',
    surface: '#ffffff',
    surfaceVariant: '#f1f5f9',
    surfaceElevated: '#ffffff',
    
    border: '#e5e7eb',
    borderSubtle: '#e2e8f0',
    divider: '#e5e7eb',
    
    text: '#111827',
    textSecondary: '#4b5563',
    textMuted: '#64748b',
    
    primary: '#6200ee',
    primaryLight: '#f0e6ff',
    primaryDark: '#3700b3',
    onPrimary: '#ffffff',
    fabBg: '#6200ee',
    fabIcon: '#ffffff',
    
    success: '#059669',
    successLight: '#e8f5e9',
    successDark: '#047857',
    
    error: '#dc2626',
    errorLight: '#ffebee',
    errorDark: '#b91c1c',
    
    warning: '#d97706',
    warningLight: '#fff3e0',
    warningDark: '#b45309',
    
    info: '#0284c7',
    infoLight: '#e0f2fe',
    infoDark: '#0369a1',
    
    card: '#ffffff',
    cardBorder: '#e5e7eb',
    inputBg: '#ffffff',
    chipBg: '#f0f0f0',
    chipText: '#374151',
    modalBackdrop: 'rgba(0, 0, 0, 0.5)',
    modalBg: '#ffffff',
    
    tabBarBg: '#ffffff',
    tabBarBorder: '#e5e7eb',
    tabBarActive: '#6200ee',
    tabBarInactive: '#64748b',
    headerBg: '#f8f9fa',
    headerText: '#111827',
    headerBorder: '#e5e7eb',
    drawerBg: '#ffffff',
    drawerItemBg: '#f9fafb',
    logoBg: '#ffffff',
    logoBorder: '#e2e8f0',
};

export const darkColors: AppColors = {
    isDark: true,
    background: '#121212',
    surface: '#1e1e1e',
    surfaceVariant: '#282828',
    surfaceElevated: '#2d2d2d',
    
    border: '#333333',
    borderSubtle: '#2a2a2a',
    divider: '#2c2c2c',
    
    text: '#f9fafb',
    textSecondary: '#9ca3af',
    textMuted: '#94a3b8',
    
    primary: '#6366f1',
    primaryLight: '#2e1c4a',
    primaryDark: '#4338ca',
    onPrimary: '#ffffff',
    fabBg: '#6366f1',
    fabIcon: '#ffffff',
    
    success: '#34d399',
    successLight: '#052e16',
    successDark: '#10b981',
    
    error: '#f87171',
    errorLight: '#450a0a',
    errorDark: '#ef4444',
    
    warning: '#fbbf24',
    warningLight: '#3d2d12',
    warningDark: '#f59e0b',
    
    info: '#38bdf8',
    infoLight: '#123145',
    infoDark: '#0284c7',
    
    card: '#1e1e1e',
    cardBorder: '#2c2c2c',
    inputBg: '#252525',
    chipBg: '#2c2c2c',
    chipText: '#e5e7eb',
    modalBackdrop: 'rgba(0, 0, 0, 0.75)',
    modalBg: '#1e1e1e',
    
    tabBarBg: '#181818',
    tabBarBorder: '#262626',
    tabBarActive: '#818cf8',
    tabBarInactive: '#94a3b8',
    headerBg: '#121212',
    headerText: '#f9fafb',
    headerBorder: '#262626',
    drawerBg: '#181818',
    drawerItemBg: '#242424',
    logoBg: '#1e1e1e',
    logoBorder: '#333333',
};

export const midnightColors: AppColors = {
    isDark: true,
    background: '#000000',
    surface: '#0d0d0d',
    surfaceVariant: '#171717',
    surfaceElevated: '#1f1f1f',
    
    border: '#27272a',
    borderSubtle: '#18181b',
    divider: '#1c1c1e',
    
    text: '#ffffff',
    textSecondary: '#a1a1aa',
    textMuted: '#a1a1aa',
    
    primary: '#6366f1',
    primaryLight: '#1e1b4b',
    primaryDark: '#4338ca',
    onPrimary: '#ffffff',
    fabBg: '#6366f1',
    fabIcon: '#ffffff',
    
    success: '#4ade80',
    successLight: '#052e16',
    successDark: '#22c55e',
    
    error: '#f87171',
    errorLight: '#450a0a',
    errorDark: '#ef4444',
    
    warning: '#facc15',
    warningLight: '#422006',
    warningDark: '#eab308',
    
    info: '#38bdf8',
    infoLight: '#082f49',
    infoDark: '#0284c7',
    
    card: '#0a0a0a',
    cardBorder: '#222222',
    inputBg: '#121212',
    chipBg: '#1a1a1a',
    chipText: '#f4f4f5',
    modalBackdrop: 'rgba(0, 0, 0, 0.85)',
    modalBg: '#0d0d0d',
    
    tabBarBg: '#000000',
    tabBarBorder: '#1c1c1e',
    tabBarActive: '#ffffff',
    tabBarInactive: '#a1a1aa',
    headerBg: '#000000',
    headerText: '#ffffff',
    headerBorder: '#1c1c1e',
    drawerBg: '#050505',
    drawerItemBg: '#111111',
    logoBg: '#000000',
    logoBorder: '#27272a',
};

export const paperLightTheme: MD3Theme = {
    ...MD3LightTheme,
    colors: {
        ...MD3LightTheme.colors,
        primary: lightColors.primary,
        onPrimary: lightColors.onPrimary,
        primaryContainer: lightColors.primary,
        onPrimaryContainer: lightColors.onPrimary,
        background: lightColors.background,
        surface: lightColors.surface,
        onSurface: lightColors.text,
        elevation: {
            ...MD3LightTheme.colors.elevation,
            level1: '#ffffff',
            level2: '#f8f9fa',
        },
    },
};

export const paperDarkTheme: MD3Theme = {
    ...MD3DarkTheme,
    colors: {
        ...MD3DarkTheme.colors,
        primary: darkColors.primary,
        onPrimary: darkColors.onPrimary,
        primaryContainer: darkColors.primary,
        onPrimaryContainer: darkColors.onPrimary,
        background: darkColors.background,
        surface: darkColors.surface,
        onSurface: darkColors.text,
        elevation: {
            ...MD3DarkTheme.colors.elevation,
            level1: '#1e1e1e',
            level2: '#282828',
        },
    },
};

export const paperMidnightTheme: MD3Theme = {
    ...MD3DarkTheme,
    colors: {
        ...MD3DarkTheme.colors,
        primary: midnightColors.primary,
        onPrimary: midnightColors.onPrimary,
        primaryContainer: midnightColors.primary,
        onPrimaryContainer: midnightColors.onPrimary,
        background: midnightColors.background,
        surface: midnightColors.surface,
        onSurface: midnightColors.text,
        elevation: {
            ...MD3DarkTheme.colors.elevation,
            level1: '#0d0d0d',
            level2: '#171717',
        },
    },
};

export const navLightTheme = {
    dark: false,
    colors: {
        primary: lightColors.primary,
        background: lightColors.background,
        card: lightColors.surface,
        text: lightColors.text,
        border: lightColors.border,
        notification: lightColors.error,
    },
    fonts: NavDefaultTheme.fonts,
};

export const navDarkTheme = {
    dark: true,
    colors: {
        primary: darkColors.primary,
        background: darkColors.background,
        card: darkColors.surface,
        text: darkColors.text,
        border: darkColors.border,
        notification: darkColors.error,
    },
    fonts: NavDarkTheme.fonts,
};

export const navMidnightTheme = {
    dark: true,
    colors: {
        primary: midnightColors.primary,
        background: midnightColors.background,
        card: midnightColors.surface,
        text: midnightColors.text,
        border: midnightColors.border,
        notification: midnightColors.error,
    },
    fonts: NavDarkTheme.fonts,
};

interface ThemeContextType {
    themeMode: ThemeMode;
    isDark: boolean;
    colors: AppColors;
    paperTheme: MD3Theme;
    navTheme: NavTheme;
    setThemeMode: (mode: ThemeMode) => Promise<void>;
    iconTheme: IconTheme;
    setIconTheme: (theme: IconTheme) => Promise<void>;
    frostedGlass: boolean;
    setFrostedGlass: (enabled: boolean) => Promise<void>;
    isThemeLoaded: boolean;
}

const THEME_STORAGE_KEY = '@app_theme';
const ICON_THEME_STORAGE_KEY = '@app_icon_theme';
const FROSTED_GLASS_STORAGE_KEY = '@app_frosted_glass';

const ThemeContext = createContext<ThemeContextType>({
    themeMode: 'DARK',
    isDark: true,
    colors: darkColors,
    paperTheme: paperDarkTheme,
    navTheme: navDarkTheme,
    setThemeMode: async () => {},
    iconTheme: 'MODERN_CLEAN',
    setIconTheme: async () => {},
    frostedGlass: true,
    setFrostedGlass: async () => {},
    isThemeLoaded: false,
});

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
    const systemColorScheme = useColorScheme();
    // Default initial state: DARK mode / black background to prevent any white flash on launch
    const [themeMode, setThemeModeState] = useState<ThemeMode>(() =>
        systemColorScheme === 'light' ? 'LIGHT' : 'DARK'
    );
    const [iconTheme, setIconThemeState] = useState<IconTheme>('MODERN_CLEAN');
    const [frostedGlass, setFrostedGlassState] = useState<boolean>(true);
    const [isThemeLoaded, setIsThemeLoaded] = useState(false);

    useEffect(() => {
        let isActive = true;
        const loadTheme = async () => {
            try {
                const [saved, savedIcon, savedFrosted] = await Promise.all([
                    AsyncStorage.getItem(THEME_STORAGE_KEY),
                    AsyncStorage.getItem(ICON_THEME_STORAGE_KEY),
                    AsyncStorage.getItem(FROSTED_GLASS_STORAGE_KEY),
                ]);
                if (!isActive) return;
                if (saved === 'LIGHT' || saved === 'DARK' || saved === 'MIDNIGHT' || saved === 'SYSTEM') {
                    setThemeModeState(saved);
                } else if (systemColorScheme) {
                    setThemeModeState(systemColorScheme === 'dark' ? 'DARK' : 'LIGHT');
                }
                if (savedIcon && ['MODERN_CLEAN', 'VIBRANT_3D', 'MONOCHROME', 'NEON_CYBER', 'PASTEL_SOFT'].includes(savedIcon)) {
                    setIconThemeState(savedIcon as IconTheme);
                }
                if (savedFrosted === 'false') {
                    setFrostedGlassState(false);
                } else if (savedFrosted === 'true') {
                    setFrostedGlassState(true);
                }
            } catch (e) {
                console.error('Failed to load theme preference', e);
            } finally {
                if (isActive) setIsThemeLoaded(true);
            }
        };
        loadTheme();
        return () => {
            isActive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const setThemeMode = React.useCallback(async (mode: ThemeMode) => {
        try {
            setThemeModeState(mode);
            await AsyncStorage.setItem(THEME_STORAGE_KEY, mode);
        } catch (e) {
            console.error('Failed to save theme preference', e);
        }
    }, []);

    const setIconTheme = React.useCallback(async (theme: IconTheme) => {
        try {
            setIconThemeState(theme);
            await AsyncStorage.setItem(ICON_THEME_STORAGE_KEY, theme);
        } catch (e) {
            console.error('Failed to save icon theme preference', e);
        }
    }, []);

    const setFrostedGlass = React.useCallback(async (enabled: boolean) => {
        try {
            setFrostedGlassState(enabled);
            await AsyncStorage.setItem(FROSTED_GLASS_STORAGE_KEY, enabled ? 'true' : 'false');
        } catch (e) {
            console.error('Failed to save frosted glass preference', e);
        }
    }, []);

    const isDark = useMemo(() => {
        if (themeMode === 'DARK' || themeMode === 'MIDNIGHT') return true;
        if (themeMode === 'LIGHT') return false;
        return systemColorScheme === 'dark';
    }, [themeMode, systemColorScheme]);

    const colors = useMemo(() => {
        if (themeMode === 'MIDNIGHT') return midnightColors;
        return isDark ? darkColors : lightColors;
    }, [themeMode, isDark]);

    // Keep native root window background color in sync with the active theme background
    useEffect(() => {
        SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});
    }, [colors.background]);

    const paperTheme = useMemo(() => {
        if (themeMode === 'MIDNIGHT') return paperMidnightTheme;
        return isDark ? paperDarkTheme : paperLightTheme;
    }, [themeMode, isDark]);

    const navTheme = useMemo(() => {
        if (themeMode === 'MIDNIGHT') return navMidnightTheme;
        return isDark ? navDarkTheme : navLightTheme;
    }, [themeMode, isDark]);

    const value = useMemo(
        () => ({
            themeMode,
            isDark,
            colors,
            paperTheme,
            navTheme,
            setThemeMode,
            iconTheme,
            setIconTheme,
            frostedGlass,
            setFrostedGlass,
            isThemeLoaded,
        }),
        [themeMode, isDark, colors, paperTheme, navTheme, setThemeMode, iconTheme, setIconTheme, frostedGlass, setFrostedGlass, isThemeLoaded]
    );

    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useAppTheme = () => useContext(ThemeContext);
