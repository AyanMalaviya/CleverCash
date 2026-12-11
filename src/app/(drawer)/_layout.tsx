import React, { useCallback } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Drawer } from 'expo-router/drawer';
import type { DrawerContentComponentProps } from 'expo-router/drawer';
import { router } from 'expo-router';
import { DrawerActions, getFocusedRouteNameFromRoute } from 'expo-router/react-navigation';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { DrawerContent } from '../../components/DrawerContent';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAppTheme } from '../../context/ThemeContext';

export default function DrawerLayout() {
    const { colors, isDark, themeMode, frostedGlass } = useAppTheme();
    const { user } = useAuth();
    const { t, currentLanguage, setLanguage } = useLanguage();
    const { width: windowWidth } = useWindowDimensions();
    const responsiveDrawerWidth = Math.min(Math.round(windowWidth * 0.82), 340);

    const renderBackButton = useCallback(
        () => (
            <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
                <MaterialCommunityIcons name="arrow-left" size={26} color={colors.headerText} />
            </TouchableOpacity>
        ),
        [colors.headerText]
    );

    const renderDrawerContent = useCallback(
        (props: DrawerContentComponentProps) => <DrawerContent {...props} />,
        []
    );

    return (
        <GestureHandlerRootView style={{ flex: 1 }}>
            <Drawer
                backBehavior="history"
                drawerContent={renderDrawerContent}
                screenOptions={({ navigation, route }) => {
                    const routeName = getFocusedRouteNameFromRoute(route) ?? 'index';
                    const screenTitle =
                        routeName === 'analytics'
                            ? t('tabs.analytics')
                            : routeName === 'groups'
                              ? t('tabs.cleverSplit')
                              : routeName === 'activity'
                                ? t('tabs.activity')
                                : t('tabs.dashboard');

                    return {
                        drawerPosition: 'right',
                        headerStyle: { backgroundColor: colors.headerBg },
                        headerShadowVisible: false,
                        headerTintColor: colors.headerText,
                        headerLeft: () => (
                            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingLeft: 16, flexShrink: 1 }}>
                                <View
                                    style={{
                                        width: 42,
                                        height: 42,
                                        borderRadius: 14,
                                        marginRight: 10,
                                        overflow: 'hidden',
                                        borderWidth: 1,
                                        borderColor: colors.logoBorder,
                                        backgroundColor: colors.logoBg,
                                        elevation: frostedGlass !== false ? 5 : themeMode === 'MIDNIGHT' ? 0 : 2,
                                        shadowColor: themeMode === 'MIDNIGHT' && frostedGlass !== false ? '#6366f1' : '#000',
                                        shadowOffset: { width: 0, height: frostedGlass !== false ? 3 : 1 },
                                        shadowOpacity: frostedGlass !== false ? (isDark ? 0.35 : 0.16) : (themeMode === 'MIDNIGHT' ? 0 : 0.15),
                                        shadowRadius: frostedGlass !== false ? 8 : 3,
                                        justifyContent: 'center',
                                        alignItems: 'center',
                                    }}
                                >
                                    <Image
                                        source={require('../../assets/images/logo-navbar.png')}
                                        style={{ width: '92%', height: '92%' }}
                                        resizeMode="contain"
                                    />
                                </View>
                                <View style={{ flexShrink: 1 }}>
                                    <Text
                                        style={{
                                            fontSize: 11,
                                            color: colors.textMuted,
                                            fontWeight: '800',
                                            letterSpacing: 1,
                                            textTransform: 'uppercase',
                                        }}
                                        numberOfLines={1}
                                    >
                                        CleverCash
                                    </Text>
                                    <Text
                                        style={{
                                            fontSize: 22,
                                            color: colors.headerText,
                                            fontWeight: '900',
                                            letterSpacing: -0.5,
                                            marginTop: -2,
                                        }}
                                        numberOfLines={1}
                                        adjustsFontSizeToFit
                                        minimumFontScale={0.75}
                                    >
                                        {screenTitle}
                                    </Text>
                                </View>
                            </View>
                        ),
                        headerTitle: () => null,
                        headerRight: () => (
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 16, gap: 8 }}>
                                {currentLanguage !== 'en' && (
                                    <TouchableOpacity
                                        activeOpacity={0.7}
                                        onPress={async () => {
                                            await setLanguage('en');
                                        }}
                                        style={[
                                            styles.headerEnglishBtn,
                                            {
                                                backgroundColor: isDark ? '#1e1b4b' : '#eff6ff',
                                                borderColor: isDark ? '#4338ca' : '#bfdbfe',
                                            },
                                        ]}
                                    >
                                        <Text style={{ fontSize: 13, marginRight: 2 }}>🇬🇧</Text>
                                        <Text style={[styles.headerEnglishBtnText, { color: isDark ? '#c7d2fe' : '#1d4ed8' }]}>EN</Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                    activeOpacity={0.75}
                                    onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
                                    style={styles.headerProfileBtn}
                                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                                    accessibilityLabel="Open Navigation Drawer and Account"
                                >
                                    <View
                                        pointerEvents="none"
                                        style={[
                                            styles.headerAvatarContainer,
                                            { borderColor: user ? (isDark ? '#3b82f6' : '#2563eb') : isDark ? '#475569' : '#cbd5e1' },
                                        ]}
                                    >
                                        {user?.photoURL ? (
                                            <Image source={{ uri: user.photoURL }} style={styles.headerAvatarImg} />
                                        ) : (
                                            <View
                                                style={[
                                                    styles.headerAvatarFallback,
                                                    { backgroundColor: user ? colors.primary : isDark ? '#334155' : '#e2e8f0' },
                                                ]}
                                            >
                                                {user ? (
                                                    <Text style={styles.headerAvatarInitial}>
                                                        {(user.displayName || user.email || 'U')[0].toUpperCase()}
                                                    </Text>
                                                ) : (
                                                    <MaterialCommunityIcons
                                                        name="account"
                                                        size={20}
                                                        color={isDark ? '#94a3b8' : '#64748b'}
                                                    />
                                                )}
                                            </View>
                                        )}
                                    </View>
                                    <View
                                        pointerEvents="none"
                                        style={[
                                            styles.headerStatusBadge,
                                            {
                                                backgroundColor: user ? '#10b981' : '#f59e0b',
                                                borderColor: colors.headerBg,
                                            },
                                        ]}
                                    >
                                        <MaterialCommunityIcons name={user ? 'check' : 'alert'} size={8} color="#ffffff" />
                                    </View>
                                </TouchableOpacity>
                            </View>
                        ),
                        drawerStyle: { width: responsiveDrawerWidth, backgroundColor: isDark ? '#121212' : '#f8fafc' },
                    };
                }}
            >
                <Drawer.Screen name="(tabs)" />
                <Drawer.Screen
                    name="settings"
                    options={{
                        headerTitle: t('settings.title'),
                        headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                        headerLeft: renderBackButton,
                        headerRight: () => null,
                    }}
                />
                <Drawer.Screen
                    name="manage-accounts"
                    options={{
                        headerTitle: t('manageAccounts.title'),
                        headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                        headerLeft: renderBackButton,
                        headerRight: () => null,
                    }}
                />
                <Drawer.Screen
                    name="manage-categories"
                    options={{
                        headerTitle: t('manageCategories.title'),
                        headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                        headerLeft: renderBackButton,
                        headerRight: () => null,
                    }}
                />
                <Drawer.Screen
                    name="manage-schedules"
                    options={{
                        headerTitle: t('schedules.title'),
                        headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                        headerLeft: renderBackButton,
                        headerRight: () => null,
                    }}
                />
                <Drawer.Screen
                    name="manage-budgets"
                    options={{
                        headerTitle: t('manageBudgets.title'),
                        headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                        headerLeft: renderBackButton,
                        headerRight: () => null,
                    }}
                />
                <Drawer.Screen
                    name="help"
                    options={{
                        headerTitle: t('help.title'),
                        headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                        headerLeft: renderBackButton,
                        headerRight: () => null,
                    }}
                />
            </Drawer>
        </GestureHandlerRootView>
    );
}

const styles = StyleSheet.create({
    headerEnglishBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 10,
        borderWidth: 1,
        marginRight: 2,
    },
    headerEnglishBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    headerProfileBtn: {
        padding: 2,
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative',
    },
    headerAvatarContainer: {
        width: 38,
        height: 38,
        borderRadius: 19,
        borderWidth: 1.5,
        overflow: 'hidden',
        justifyContent: 'center',
        alignItems: 'center',
    },
    headerAvatarImg: { width: '100%', height: '100%' },
    headerAvatarFallback: {
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerAvatarInitial: { fontSize: 16, fontWeight: '900', color: '#ffffff' },
    headerStatusBadge: {
        position: 'absolute',
        bottom: -1,
        right: -1,
        width: 14,
        height: 14,
        borderRadius: 7,
        borderWidth: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
