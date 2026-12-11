import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import { useLanguage } from '../../../context/LanguageContext';
import { useAppTheme } from '../../../context/ThemeContext';
import { useLedgerRefresh } from '../../../events/ledgerEvents';
import { getUnreadNotificationCount } from '../../../services/ActivityLogService';

export default function TabsLayout() {
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const [unreadNotifCount, setUnreadNotifCount] = useState(0);

    const refreshUnread = useCallback(() => {
        getUnreadNotificationCount()
            .then((cnt) => setUnreadNotifCount(cnt))
            .catch(() => {});
    }, []);

    useFocusEffect(
        useCallback(() => {
            refreshUnread();
        }, [refreshUnread])
    );

    useLedgerRefresh('activity', refreshUnread);

    return (
        <NativeTabs
            backgroundColor={colors.tabBarBg}
            tintColor={colors.tabBarActive}
            badgeBackgroundColor="#ef4444"
            badgeTextColor="#ffffff"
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
                <NativeTabs.Trigger.Badge hidden={unreadNotifCount <= 0} selectedBackgroundColor="#ef4444">
                    {unreadNotifCount > 0 ? (unreadNotifCount > 99 ? '99+' : String(unreadNotifCount)) : undefined}
                </NativeTabs.Trigger.Badge>
            </NativeTabs.Trigger>
        </NativeTabs>
    );
}
