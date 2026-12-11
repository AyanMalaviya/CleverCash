import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { QrUpiBadgeButton } from '../../src/components/PayViaUpiModal';
import { DrawerContent } from '../../src/components/DrawerContent';

jest.mock('expo-router/drawer', () => {
    const { ScrollView } = require('react-native');
    return {
        DrawerContentScrollView: ({ children }: { children: React.ReactNode }) => (
            <ScrollView>{children}</ScrollView>
        ),
    };
});

jest.mock('../../src/context/ThemeContext', () => ({
    useAppTheme: () => ({
        isDark: false,
        colors: {
            background: '#ffffff',
            surface: '#ffffff',
            surfaceVariant: '#f1f5f9',
            surfaceElevated: '#ffffff',
            text: '#0f172a',
            textSecondary: '#64748b',
            textMuted: '#94a3b8',
            primary: '#4f46e5',
            onPrimary: '#ffffff',
            success: '#10b981',
            successLight: '#ecfdf5',
            error: '#ef4444',
            border: '#e2e8f0',
            divider: '#e2e8f0',
            logoBg: '#ffffff',
            logoBorder: '#e2e8f0',
        },
    }),
}));

jest.mock('../../src/context/AuthContext', () => ({
    useAuth: () => ({
        user: null,
        signOut: jest.fn(),
        switchAccount: jest.fn(),
        isSigningIn: false,
        signIn: jest.fn(),
    }),
}));

jest.mock('../../src/context/LanguageContext', () => ({
    useLanguage: () => ({
        currentLanguage: 'en',
        setLanguage: jest.fn(),
        t: (key: string) => {
            const map: Record<string, string> = {
                'drawer.financialData': 'Financial Data',
                'drawer.accounts': 'Accounts',
                'drawer.accountsSub': 'Manage accounts',
                'drawer.categoryBudgets': 'Category Budgets',
                'drawer.categoryBudgetsSub': 'Spending limits',
                'drawer.scheduledPayments': 'Scheduled Payments',
                'drawer.scheduledPaymentsSub': 'Bills & reminders',
                'drawer.categories': 'Categories',
                'drawer.categoriesSub': 'Organize tags',
                'tabs.activity': 'Activity',
                'settings.title': 'Settings',
                'drawer.settings': 'App Settings',
                'help.title': 'Help Center',
            };
            return map[key] || key;
        },
    }),
}));

jest.mock('../../src/services/UpdateService', () => ({
    checkAppUpdate: jest.fn(async () => ({ updateAvailable: false })),
}));

jest.mock('../../src/components/AppIcon3D', () => ({
    AppIcon3D: ({ name }: { name: string }) => {
        const { View } = require('react-native');
        return <View testID={`app-icon-${name}`} />;
    },
}));

describe('QrUpiBadgeButton and DrawerContent priority order', () => {
    it('renders compact QR + UPI badge button and fires onPress cleanly', async () => {
        const onPress = jest.fn();
        await render(<QrUpiBadgeButton onPress={onPress} />);
        const btn = screen.getByTestId('qr-upi-badge-btn');
        expect(screen.getByText('UPI')).toBeOnTheScreen();
        await fireEvent.press(btn);
        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('renders Fix Balances & History at the end of Financial Data items in the Drawer', async () => {
        const { toJSON } = await render(
            <DrawerContent
                state={{} as any}
                descriptors={{} as any}
                navigation={{ closeDrawer: jest.fn() } as any}
            />
        );

        const serialized = JSON.stringify(toJSON());
        const orderedLabels = [
            'Accounts',
            'Category Budgets',
            'Scheduled Payments',
            'IOU & Peer Debts',
            'Categories',
            'Activity',
            'Export Statements',
            'Recycle Bin',
            'Fix Balances & History',
        ];

        let prevIdx = -1;
        for (const label of orderedLabels) {
            const idx = serialized.indexOf(`"${label}"`);
            expect(idx).toBeGreaterThan(prevIdx);
            prevIdx = idx;
        }
    });
});
