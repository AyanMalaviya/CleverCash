// src/context/ThemeContext.tsx
import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MD3LightTheme, MD3DarkTheme, MD3Theme } from 'react-native-paper';
import { DefaultTheme as NavDefaultTheme, DarkTheme as NavDarkTheme, Theme as NavTheme } from '@react-navigation/native';

export type ThemeMode = 'LIGHT' | 'DARK' | 'SYSTEM';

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
}

export const lightColors: AppColors = {
    isDark: false,
    background: '#f8f9fa',
    surface: '#ffffff',
    surfaceVariant: '#f1f5f9',
    surfaceElevated: '#ffffff',
    
    border: '#e5e7eb',
    borderSubtle: '#f0f0f0',
    divider: '#f0f0f0',
    
    text: '#111827',
    textSecondary: '#4b5563',
    textMuted: '#9ca3af',
    
    primary: '#6200ee',
    primaryLight: '#f0e6ff',
    primaryDark: '#3700b3',
    onPrimary: '#ffffff',
    
    success: '#10b981',
    successLight: '#e8f5e9',
    successDark: '#047857',
    
    error: '#ef4444',
    errorLight: '#ffebee',
    errorDark: '#b91c1c',
    
    warning: '#f59e0b',
    warningLight: '#fff3e0',
    warningDark: '#b45309',
    
    info: '#0284c7',
    infoLight: '#e0f2fe',
    infoDark: '#0369a1',
    
    card: '#ffffff',
    cardBorder: '#eeeeee',
    inputBg: '#ffffff',
    chipBg: '#f0f0f0',
    chipText: '#374151',
    modalBackdrop: 'rgba(0, 0, 0, 0.5)',
    modalBg: '#ffffff',
    
    tabBarBg: '#ffffff',
    tabBarBorder: '#eeeeee',
    tabBarActive: '#6200ee',
    tabBarInactive: '#888888',
    headerBg: '#f8f9fa',
    headerText: '#111111',
    headerBorder: '#eeeeee',
    drawerBg: '#ffffff',
    drawerItemBg: '#f9fafb',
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
    textMuted: '#6b7280',
    
    primary: '#bb86fc',
    primaryLight: '#2e1c4a',
    primaryDark: '#cf6679',
    onPrimary: '#000000',
    
    success: '#34d399',
    successLight: '#143825',
    successDark: '#10b981',
    
    error: '#f87171',
    errorLight: '#3f191b',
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
    tabBarActive: '#bb86fc',
    tabBarInactive: '#777777',
    headerBg: '#121212',
    headerText: '#f9fafb',
    headerBorder: '#262626',
    drawerBg: '#181818',
    drawerItemBg: '#242424',
};

export const paperLightTheme: MD3Theme = {
    ...MD3LightTheme,
    colors: {
        ...MD3LightTheme.colors,
        primary: lightColors.primary,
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

export const navLightTheme: NavTheme = {
    ...NavDefaultTheme,
    colors: {
        ...NavDefaultTheme.colors,
        primary: lightColors.primary,
        background: lightColors.background,
        card: lightColors.surface,
        text: lightColors.text,
        border: lightColors.border,
        notification: lightColors.error,
    },
};

export const navDarkTheme: NavTheme = {
    ...NavDarkTheme,
    colors: {
        ...NavDarkTheme.colors,
        primary: darkColors.primary,
        background: darkColors.background,
        card: darkColors.surface,
        text: darkColors.text,
        border: darkColors.border,
        notification: darkColors.error,
    },
};

interface ThemeContextType {
    themeMode: ThemeMode;
    isDark: boolean;
    colors: AppColors;
    paperTheme: MD3Theme;
    navTheme: NavTheme;
    setThemeMode: (mode: ThemeMode) => Promise<void>;
}

const THEME_STORAGE_KEY = '@app_theme';

const ThemeContext = createContext<ThemeContextType>({
    themeMode: 'LIGHT',
    isDark: false,
    colors: lightColors,
    paperTheme: paperLightTheme,
    navTheme: navLightTheme,
    setThemeMode: async () => {},
});

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
    const systemColorScheme = useColorScheme();
    const [themeMode, setThemeModeState] = useState<ThemeMode>('LIGHT');

    useEffect(() => {
        const loadTheme = async () => {
            try {
                const saved = await AsyncStorage.getItem(THEME_STORAGE_KEY);
                if (saved === 'LIGHT' || saved === 'DARK' || saved === 'SYSTEM') {
                    setThemeModeState(saved);
                }
            } catch (e) {
                console.error('Failed to load theme preference', e);
            }
        };
        loadTheme();
    }, []);

    const setThemeMode = async (mode: ThemeMode) => {
        try {
            setThemeModeState(mode);
            await AsyncStorage.setItem(THEME_STORAGE_KEY, mode);
        } catch (e) {
            console.error('Failed to save theme preference', e);
        }
    };

    const isDark = useMemo(() => {
        if (themeMode === 'DARK') return true;
        if (themeMode === 'LIGHT') return false;
        return systemColorScheme === 'dark';
    }, [themeMode, systemColorScheme]);

    const colors = useMemo(() => (isDark ? darkColors : lightColors), [isDark]);
    const paperTheme = useMemo(() => (isDark ? paperDarkTheme : paperLightTheme), [isDark]);
    const navTheme = useMemo(() => (isDark ? navDarkTheme : navLightTheme), [isDark]);

    const value = useMemo(
        () => ({
            themeMode,
            isDark,
            colors,
            paperTheme,
            navTheme,
            setThemeMode,
        }),
        [themeMode, isDark, colors, paperTheme, navTheme]
    );

    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useAppTheme = () => useContext(ThemeContext);

