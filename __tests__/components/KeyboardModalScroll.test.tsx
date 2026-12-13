import fs from 'fs';
import path from 'path';
import React from 'react';
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { KeyboardModalContainer } from '../../src/components/ui/KeyboardModalContainer';

const REPO_ROOT = path.resolve(__dirname, '../..');

function walkFiles(dir: string, exts: string[]): string[] {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...walkFiles(full, exts));
        } else if (exts.some((ext) => entry.name.endsWith(ext))) {
            results.push(full);
        }
    }
    return results;
}

function readRepoFile(relPath: string): string {
    return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

describe('<KeyboardModalContainer /> with react-native-keyboard-controller', () => {
    it('configures KeyboardAvoidingView from react-native-keyboard-controller with edge-to-edge padding and automaticOffset', async () => {
        await render(
            <KeyboardModalContainer active={true} extraBottomPadding={16} testID="kb-modal-controller">
                <Text>Setup Inputs</Text>
            </KeyboardModalContainer>
        );

        const view = screen.getByTestId('kb-modal-controller');
        expect(view.props.behavior).toBe('padding');
        expect(view.props.enabled).toBe(true);
        expect(view.props.automaticOffset).toBe(true);
        expect(view.props.keyboardVerticalOffset).toBe(16);
        expect(view.props.style).toEqual([{ flex: 1 }, undefined]);
    });

    it('disables keyboard avoidance when active is false and forwards custom style', async () => {
        const { rerender } = await render(
            <KeyboardModalContainer active={true} testID="kb-modal-toggle" style={{ justifyContent: 'flex-end' }}>
                <Text>Modal Body</Text>
            </KeyboardModalContainer>
        );

        expect(screen.getByTestId('kb-modal-toggle').props.enabled).toBe(true);

        await rerender(
            <KeyboardModalContainer active={false} testID="kb-modal-toggle" style={{ justifyContent: 'flex-end' }}>
                <Text>Modal Body</Text>
            </KeyboardModalContainer>
        );

        const disabledView = screen.getByTestId('kb-modal-toggle');
        expect(disabledView.props.enabled).toBe(false);
        expect(disabledView.props.style).toEqual([{ flex: 1 }, { justifyContent: 'flex-end' }]);
    });
});

describe('Industry-standard Keyboard Controller & Reanimated adoption across src/', () => {
    it('wraps RootLayout with KeyboardProvider in src/app/_layout.tsx', () => {
        const layoutSrc = readRepoFile('src/app/_layout.tsx');
        expect(layoutSrc).toContain("import { KeyboardProvider } from 'react-native-keyboard-controller';");
        expect(layoutSrc).toContain('<KeyboardProvider>');
    });

    it('completely removes legacy react-native-keyboard-aware-scroll-view and RN KeyboardAvoidingView across src/', () => {
        const files = walkFiles(path.join(REPO_ROOT, 'src'), ['.ts', '.tsx']);
        const legacyKeyboardImports: string[] = [];
        const legacyRnKeyboardAvoidingImports: string[] = [];

        for (const file of files) {
            const rel = path.relative(REPO_ROOT, file);
            const content = fs.readFileSync(file, 'utf8');
            if (content.includes('react-native-keyboard-aware-scroll-view') || /\b(enableOnAndroid|extraScrollHeight|keyboardOpeningTime)\b/.test(content)) {
                legacyKeyboardImports.push(rel);
            }
            if (/import\s*\{[\s\S]*\bKeyboardAvoidingView\b[\s\S]*\}\s*from\s*['"]react-native['"]/.test(content)) {
                legacyRnKeyboardAvoidingImports.push(rel);
            }
        }

        expect(legacyKeyboardImports).toEqual([]);
        expect(legacyRnKeyboardAvoidingImports).toEqual([]);
    });

    it('uses react-native-keyboard-controller across onboarding, forms, dialogs, and KeyboardModalContainer', () => {
        const controllerFiles = [
            'src/components/ui/KeyboardModalContainer.tsx',
            'src/components/DeleteAccountDataDialog.tsx',
            'src/screens/DashboardScreen.tsx',
            'src/screens/AddTransactionScreen.tsx',
            'src/screens/AddAccountScreen.tsx',
            'src/screens/AddCategoryScreen.tsx',
            'src/screens/AddScheduleScreen.tsx',
            'src/screens/AddTransferScreen.tsx',
            'src/screens/HelpScreen.tsx',
            'src/screens/SettingsScreen.tsx',
            'src/screens/SecuritySettingsScreen.tsx',
            'src/screens/BackupSettingsScreen.tsx',
            'src/screens/ManageAccountsScreen.tsx',
            'src/screens/ManageCategoriesScreen.tsx',
            'src/screens/NotificationSettingsScreen.tsx',
        ];

        for (const file of controllerFiles) {
            expect(readRepoFile(file)).toContain("from 'react-native-keyboard-controller'");
        }

        const toolbarFormScreens = [
            'src/screens/AddTransactionScreen.tsx',
            'src/screens/AddAccountScreen.tsx',
            'src/screens/AddCategoryScreen.tsx',
            'src/screens/AddScheduleScreen.tsx',
            'src/screens/AddTransferScreen.tsx',
        ];
        for (const screenFile of toolbarFormScreens) {
            expect(readRepoFile(screenFile)).toContain('<KeyboardToolbar');
        }
    });

    it('uses react-native-reanimated everywhere animations exist and eliminates legacy RN Animated across src/', () => {
        const files = walkFiles(path.join(REPO_ROOT, 'src'), ['.ts', '.tsx']);
        const legacyAnimatedFiles: string[] = [];

        for (const file of files) {
            const rel = path.relative(REPO_ROOT, file);
            const content = fs.readFileSync(file, 'utf8');
            if (/\bnew\s+Animated\.Value\b|\bAnimated\.(timing|spring|sequence|parallel|loop)\b/.test(content)) {
                legacyAnimatedFiles.push(rel);
            }
        }

        expect(legacyAnimatedFiles).toEqual([]);

        const reanimatedFiles = [
            'src/components/AppStartupLoadingScreen.tsx',
            'src/components/FeedbackToastOverlay.tsx',
            'src/components/ThemedAlertModal.tsx',
            'src/components/AppLockOverlay.tsx',
            'src/screens/ManageSchedulesScreen.tsx',
        ];
        for (const file of reanimatedFiles) {
            expect(readRepoFile(file)).toContain("from 'react-native-reanimated'");
        }
    });
});
