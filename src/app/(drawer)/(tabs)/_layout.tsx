import React from 'react';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import { useLanguage } from '../../../context/LanguageContext';
import { useAppTheme } from '../../../context/ThemeContext';

export default function TabsLayout() {
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();

    return (
        <NativeTabs
            backgroundColor={colors.tabBarBg}
            tintColor={colors.tabBarActive}
            iconColor={{
                default: colors.tabBarInactive,
                selected: colors.tabBarActive,
            }}
            labelStyle={{
                default: { color: colors.tabBarInactive, fontSize: 11, fontWeight: '700' },
                selected: { color: colors.tabBarActive, fontSize: 11, fontWeight: '800' },
            }}
            indicatorColor={isDark ? 'rgba(99, 102, 241, 0.22)' : colors.primaryLight}
            labelVisibilityMode="labeled"
            tabBarRespectsIMEInsets
        >
            <NativeTabs.Trigger name="index">
                <NativeTabs.Trigger.Label>{t('tabs.dashboard')}</NativeTabs.Trigger.Label>
                <NativeTabs.Trigger.Icon
                    src={{
                        default: <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="home-variant-outline" />,
                        selected: <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="home-variant" />,
                    }}
                />
            </NativeTabs.Trigger>

            <NativeTabs.Trigger name="analytics">
                <NativeTabs.Trigger.Label>{t('tabs.analytics')}</NativeTabs.Trigger.Label>
                <NativeTabs.Trigger.Icon
                    src={{
                        default: <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="chart-pie-outline" />,
                        selected: <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="chart-pie" />,
                    }}
                />
            </NativeTabs.Trigger>

            <NativeTabs.Trigger name="groups">
                <NativeTabs.Trigger.Label>{t('tabs.cleverSplit')}</NativeTabs.Trigger.Label>
                <NativeTabs.Trigger.Icon
                    src={{
                        default: <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="account-group-outline" />,
                        selected: <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="account-group" />,
                    }}
                />
            </NativeTabs.Trigger>

            <NativeTabs.Trigger name="activity">
                <NativeTabs.Trigger.Label>{t('tabs.activity')}</NativeTabs.Trigger.Label>
                <NativeTabs.Trigger.Icon
                    src={{
                        default: <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="history" />,
                        selected: <NativeTabs.Trigger.VectorIcon family={MaterialCommunityIcons} name="history" />,
                    }}
                />
            </NativeTabs.Trigger>
        </NativeTabs>
    );
}
