import fs from 'fs';
import path from 'path';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { RelatedScreenLink } from '../../src/components/ui/RelatedScreenLink';

const REPO_ROOT = path.resolve(__dirname, '../..');

function readScreen(relPath: string): string {
    return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

describe('<RelatedScreenLink /> component tests', () => {
    it('renders prompt, action label, icon and fires onPress', async () => {
        const onPress = jest.fn();

        await render(
            <RelatedScreenLink
                testID="related-link"
                icon="scale-balance"
                prompt="Looking for updating balance?"
                actionLabel="Fix Balances"
                onPress={onPress}
            />
        );

        expect(screen.getByText('Looking for updating balance?')).toBeOnTheScreen();
        expect(screen.getByText('Fix Balances')).toBeOnTheScreen();

        await fireEvent.press(screen.getByTestId('related-link'));
        expect(onPress).toHaveBeenCalledTimes(1);
    });
});

describe('Compact cross-screen RelatedScreenLink coverage', () => {
    it('includes compact cross-screen links across all linked account, category, budget, schedule, transaction, transfer, IOU, and recycle bin screens', () => {
        const expectedLinks: { file: string; targetRoute: string }[] = [
            { file: 'src/screens/ManageAccountsScreen.tsx', targetRoute: 'APP_ROUTES.BALANCE_FIX' },
            { file: 'src/screens/AddAccountScreen.tsx', targetRoute: 'APP_ROUTES.BALANCE_FIX' },
            { file: 'src/screens/BalanceFixScreen.tsx', targetRoute: 'APP_ROUTES.MANAGE_ACCOUNTS' },
            { file: 'src/screens/ManageCategoriesScreen.tsx', targetRoute: 'APP_ROUTES.MANAGE_BUDGETS' },
            { file: 'src/screens/AddCategoryScreen.tsx', targetRoute: 'APP_ROUTES.MANAGE_BUDGETS' },
            { file: 'src/screens/ManageBudgetsScreen.tsx', targetRoute: 'APP_ROUTES.MANAGE_CATEGORIES' },
            { file: 'src/screens/ManageSchedulesScreen.tsx', targetRoute: 'APP_ROUTES.NOTIFICATION_SETTINGS' },
            { file: 'src/screens/AddScheduleScreen.tsx', targetRoute: 'APP_ROUTES.NOTIFICATION_SETTINGS' },
            { file: 'src/screens/NotificationSettingsScreen.tsx', targetRoute: 'APP_ROUTES.MANAGE_BUDGETS' },
            { file: 'src/screens/IouAccountsScreen.tsx', targetRoute: 'APP_ROUTES.GROUPS' },
            { file: 'src/screens/AddTransactionScreen.tsx', targetRoute: 'APP_ROUTES.ADD_SCHEDULE' },
            { file: 'src/screens/AddTransferScreen.tsx', targetRoute: 'APP_ROUTES.BALANCE_FIX' },
            { file: 'src/screens/RecycleBinScreen.tsx', targetRoute: 'APP_ROUTES.BALANCE_FIX' },
        ];

        for (const item of expectedLinks) {
            const content = readScreen(item.file);
            expect(content).toContain('<RelatedScreenLink');
            expect(content).toContain(item.targetRoute);
        }
    });
});
