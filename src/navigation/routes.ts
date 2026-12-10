import { router, type Href } from 'expo-router';

/**
 * Canonical Expo Router paths used across CleverCash.
 */
export const APP_ROUTES = {
    DASHBOARD: '/',
    ANALYTICS: '/analytics',
    GROUPS: '/groups',
    ACTIVITY: '/activity',
    SETTINGS: '/settings',
    MANAGE_ACCOUNTS: '/manage-accounts',
    MANAGE_CATEGORIES: '/manage-categories',
    MANAGE_SCHEDULES: '/manage-schedules',
    MANAGE_BUDGETS: '/manage-budgets',
    HELP: '/help',
    ADD_TRANSACTION: '/add-transaction',
    ADD_ACCOUNT: '/add-account',
    ADD_CATEGORY: '/add-category',
    ADD_SCHEDULE: '/add-schedule',
    ADD_TRANSFER: '/add-transfer',
    IOU_ACCOUNTS: '/iou-accounts',
    PERSON_LEDGER: '/person-ledger',
    RECYCLE_BIN: '/recycle-bin',
    BALANCE_FIX: '/balance-fix',
    APPEARANCE_SETTINGS: '/appearance-settings',
    CURRENCY_SETTINGS: '/currency-settings',
    SECURITY_SETTINGS: '/security-settings',
    BACKUP_SETTINGS: '/backup-settings',
    NOTIFICATION_SETTINGS: '/notification-settings',
    PRIVACY_TERMS: '/privacy-terms',
} as const;

const LEGACY_SCREEN_TO_PATH: Record<string, string> = {
    Dashboard: APP_ROUTES.DASHBOARD,
    Analytics: APP_ROUTES.ANALYTICS,
    Groups: APP_ROUTES.GROUPS,
    Activity: APP_ROUTES.ACTIVITY,
    Settings: APP_ROUTES.SETTINGS,
    ManageAccounts: APP_ROUTES.MANAGE_ACCOUNTS,
    ManageCategories: APP_ROUTES.MANAGE_CATEGORIES,
    ManageSchedules: APP_ROUTES.MANAGE_SCHEDULES,
    ManageBudgets: APP_ROUTES.MANAGE_BUDGETS,
    Help: APP_ROUTES.HELP,
    AddTransaction: APP_ROUTES.ADD_TRANSACTION,
    AddAccount: APP_ROUTES.ADD_ACCOUNT,
    AddCategory: APP_ROUTES.ADD_CATEGORY,
    AddSchedule: APP_ROUTES.ADD_SCHEDULE,
    AddTransfer: APP_ROUTES.ADD_TRANSFER,
    IouAccounts: APP_ROUTES.IOU_ACCOUNTS,
    PersonLedger: APP_ROUTES.PERSON_LEDGER,
    RecycleBin: APP_ROUTES.RECYCLE_BIN,
    BalanceFix: APP_ROUTES.BALANCE_FIX,
    AppearanceSettings: APP_ROUTES.APPEARANCE_SETTINGS,
    CurrencySettings: APP_ROUTES.CURRENCY_SETTINGS,
    SecuritySettings: APP_ROUTES.SECURITY_SETTINGS,
    BackupSettings: APP_ROUTES.BACKUP_SETTINGS,
    NotificationSettings: APP_ROUTES.NOTIFICATION_SETTINGS,
    PrivacyTerms: APP_ROUTES.PRIVACY_TERMS,
};

/**
 * Serializes plain parameter values to Expo Router query strings.
 */
export function toRouteParams(
    params?: Record<string, unknown>
): Record<string, string> | undefined {
    if (!params) return undefined;
    const serialized: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null) continue;
        if (typeof value === 'boolean') {
            serialized[key] = value ? '1' : '0';
        } else if (typeof value === 'string' || typeof value === 'number') {
            serialized[key] = String(value);
        }
    }
    return Object.keys(serialized).length > 0 ? serialized : undefined;
}

/**
 * Imperatively navigates to either a canonical Expo Router path or a legacy
 * React Navigation screen name + params payload (e.g. from stored push notifications).
 */
export function navigateToScreen(
    screenName: string,
    params?: Record<string, unknown>
): void {
    const pathname = screenName.startsWith('/')
        ? screenName
        : LEGACY_SCREEN_TO_PATH[screenName] ?? APP_ROUTES.DASHBOARD;
    const serialized = toRouteParams(params);
    if (serialized) {
        router.push({ pathname, params: serialized } as Href);
    } else {
        router.push(pathname as Href);
    }
}
