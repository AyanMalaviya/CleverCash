// src/services/ErrorReporterService.ts
import { Linking, Platform } from 'react-native';
import * as Application from 'expo-application';
import { showThemedAlert, ThemedAlertButton, setAlertInterceptor } from './ThemedAlertService';

export const DEVELOPER_EMAIL = 'ayanmalaviya111@gmail.com';
export const APP_VERSION = Application.nativeApplicationVersion || '1.1.1';
export const APP_BUILD = Application.nativeBuildVersion || '1';

export type ErrorCategory =
    | 'NETWORK'
    | 'AUTH'
    | 'PASSWORD'
    | 'STORAGE'
    | 'PERMISSION'
    | 'NOT_FOUND'
    | 'DEV_BUG';

export interface ClassifiedError {
    isUserIssue: boolean;
    category: ErrorCategory;
    title: string;
    userFacingMessage: string;
    technicalDetails: string;
    recommendedAction?: string;
}

/**
 * Checks if a string contains raw developer, native bridge, or stack trace signatures.
 */
export const isDevErrorMessage = (msg: unknown): boolean => {
    if (!msg || typeof msg !== 'string') return false;
    const lower = msg.toLowerCase();
    return (
        lower.includes('call to function') ||
        lower.includes('exponentfilesystem') ||
        lower.includes('readasync') ||
        lower.includes('readasstringasync') ||
        lower.includes('writeasstringasync') ||
        lower.includes('deleteasync') ||
        lower.includes('nullpointerexception') ||
        lower.includes('indexoutofboundsexception') ||
        lower.includes('sqliteexception') ||
        lower.includes('sqlitebindorcolumn') ||
        lower.includes('disk image is malformed') ||
        lower.includes('unhandled promise rejection') ||
        lower.includes('typeerror:') ||
        lower.includes('referenceerror:') ||
        lower.includes('is not a function') ||
        lower.includes('undefined is not an object') ||
        lower.includes('cannot read property') ||
        lower.includes('cannot read properties') ||
        lower.includes('fatal error') ||
        lower.includes('has been rejected')
    );
};

/**
 * Classifies an incoming error into user-actionable problem vs unexpected developer bug.
 */
export const classifyError = (error: unknown, context?: string): ClassifiedError => {
    const rawMessage = typeof error === 'string'
        ? error
        : (error as any)?.message || (error as any)?.error || String(error || 'Unknown error');
    
    const stack = (error as any)?.stack || '';
    const technicalDetails = `${rawMessage}${stack ? `\n\nStack:\n${stack}` : ''}`.trim();
    const lower = rawMessage.toLowerCase();

    // 1. NETWORK / OFFLINE
    if (
        lower.includes('network request failed') ||
        lower.includes('failed to fetch') ||
        lower.includes('network') ||
        lower.includes('offline') ||
        lower.includes('enotfound') ||
        lower.includes('econnreset') ||
        lower.includes('etimedout') ||
        lower.includes('timeout') ||
        lower.includes('socket closed') ||
        lower.includes('internet')
    ) {
        return {
            isUserIssue: true,
            category: 'NETWORK',
            title: 'No Internet Connection',
            userFacingMessage: 'CleverCash could not reach Google Drive or online services. Please check your Wi-Fi or mobile data connection and try again.',
            technicalDetails,
            recommendedAction: 'Check your internet connection',
        };
    }

    // 2. AUTH / GOOGLE SIGN-IN / TOKEN EXPIRED
    if (
        lower.includes('401') ||
        lower.includes('invalid_grant') ||
        lower.includes('token expired') ||
        lower.includes('unauthorized') ||
        lower.includes('sign-in required') ||
        lower.includes('sign in required') ||
        lower.includes('play_services_not_available') ||
        lower.includes('google account not connected') ||
        lower.includes('google drive account is not connected') ||
        lower.includes('session expired')
    ) {
        return {
            isUserIssue: true,
            category: 'AUTH',
            title: 'Google Account Disconnected',
            userFacingMessage: 'Your Google Drive session has expired or requires authorization. Please reconnect Google Drive in Settings.',
            technicalDetails,
            recommendedAction: 'Reconnect Google Drive in Settings',
        };
    }

    // 3. PASSWORD / DECRYPTION
    if (
        lower.includes('bad decrypt') ||
        lower.includes('mac check failed') ||
        lower.includes('incorrect password') ||
        lower.includes('wrong password') ||
        lower.includes('invalid password') ||
        lower.includes('decryption failed') ||
        lower.includes('corrupted backup file')
    ) {
        return {
            isUserIssue: true,
            category: 'PASSWORD',
            title: 'Incorrect Backup Password',
            userFacingMessage: 'The password entered is incorrect, or the backup file has been modified or corrupted.',
            technicalDetails,
            recommendedAction: 'Re-enter your backup password',
        };
    }

    // 4. STORAGE / GOOGLE DRIVE QUOTA
    if (
        lower.includes('quotaexceeded') ||
        lower.includes('storagequotaexceeded') ||
        lower.includes('insufficient permissions to upload') ||
        lower.includes('out of storage') ||
        lower.includes('disk full') ||
        lower.includes('403')
    ) {
        return {
            isUserIssue: true,
            category: 'STORAGE',
            title: 'Google Drive Storage Full',
            userFacingMessage: 'Your Google Drive storage is full or upload quota has been reached. Please free up space in your Google Drive and try again.',
            technicalDetails,
            recommendedAction: 'Free up Google Drive storage',
        };
    }

    // 5. STORAGE / PERMISSIONS
    if (
        lower.includes('eacces') ||
        lower.includes('permission denied') ||
        lower.includes('permission to access') ||
        lower.includes('not permitted')
    ) {
        return {
            isUserIssue: true,
            category: 'PERMISSION',
            title: 'Storage Permission Required',
            userFacingMessage: 'CleverCash needs storage access to read and write backup files. Please enable storage permissions in your device settings.',
            technicalDetails,
            recommendedAction: 'Grant storage permission in Settings',
        };
    }

    // 6. NOT FOUND
    if (lower.includes('404') || lower.includes('file not found') || lower.includes('not found')) {
        return {
            isUserIssue: true,
            category: 'NOT_FOUND',
            title: 'Backup File Not Found',
            userFacingMessage: 'The requested backup file could not be found on Google Drive. It may have been moved or removed.',
            technicalDetails,
            recommendedAction: 'Select a different backup file',
        };
    }

    // 7. DEVELOPER BUG / NATIVE / UNEXPECTED SYSTEM ERROR
    const contextStr = context ? ` in ${context}` : '';
    let friendlySummary = `An unexpected technical issue occurred${contextStr}.`;
    if (lower.includes('exponentfilesystem') || lower.includes('readasync') || lower.includes('readasstringasync')) {
        friendlySummary = `A file access error occurred${contextStr}.`;
    } else if (lower.includes('sqlite') || lower.includes('database')) {
        friendlySummary = `A database operation error occurred${contextStr}.`;
    }

    return {
        isUserIssue: false,
        category: 'DEV_BUG',
        title: 'Something Went Wrong',
        userFacingMessage: `${friendlySummary} Our developer has been notified. You can send a quick bug report so we can resolve this immediately in the next update.`,
        technicalDetails,
        recommendedAction: 'Report Bug',
    };
};

/**
 * Opens email client to report the bug directly to the developer (ayanmalaviya111@gmail.com).
 */
export const sendBugReportEmail = async (options: {
    error: unknown;
    context?: string;
    title?: string;
    technicalDetails?: string;
}): Promise<boolean> => {
    const { error, context = 'General', title, technicalDetails } = options;
    const classified = classifyError(error, context);
    const details = technicalDetails || classified.technicalDetails || String(error);

    const emailSubject = encodeURIComponent(`[CleverCash Bug Report] ${title || context}`);
    const emailBody = encodeURIComponent(
        `Hi Ayan,\n\n` +
        `I encountered a technical issue while using CleverCash:\n\n` +
        `--- DIAGNOSTIC DETAILS ---\n` +
        `Context: ${context}\n` +
        `App Version: ${APP_VERSION} (Build ${APP_BUILD})\n` +
        `Platform: ${Platform.OS} ${Platform.Version}\n` +
        `Device Model: ${(Platform.constants as any)?.Model || (Platform.constants as any)?.Brand || 'Device'}\n` +
        `Timestamp: ${new Date().toISOString()}\n` +
        `Error: ${details.substring(0, 800)}\n` +
        `--------------------------\n\n` +
        `What I was trying to do when this occurred:\n` +
        `[Please add any extra details here]\n\n` +
        `Thanks!`
    );

    const mailUrl = `mailto:${DEVELOPER_EMAIL}?subject=${emailSubject}&body=${emailBody}`;

    try {
        const supported = await Linking.canOpenURL(mailUrl);
        if (supported) {
            await Linking.openURL(mailUrl);
            return true;
        } else {
            await Linking.openURL(mailUrl);
            return true;
        }
    } catch {
        showThemedAlert(
            'Contact Developer',
            `Could not open your email app automatically.\n\nPlease email our developer directly at:\n\n${DEVELOPER_EMAIL}\n\nError Summary:\n${details.substring(0, 150)}...`,
            [{ text: 'OK' }]
        );
        return false;
    }
};

/**
 * Universal error modal display that intelligently determines whether to show a
 * user-actionable message or an unexpected bug report modal with a "Report Bug" action.
 */
export const showProperErrorModal = (options: {
    error: unknown;
    context?: string;
    customTitle?: string;
    onRetry?: () => void;
    onDismiss?: () => void;
}) => {
    const { error, context, customTitle, onRetry, onDismiss } = options;
    const classified = classifyError(error, context);

    if (classified.isUserIssue) {
        const buttons: ThemedAlertButton[] = [];
        if (onRetry) {
            buttons.push({ text: 'Cancel', style: 'cancel', onPress: onDismiss });
            buttons.push({ text: 'Retry', onPress: onRetry });
        } else {
            buttons.push({ text: 'OK', onPress: onDismiss });
        }

        showThemedAlert(
            customTitle || classified.title,
            classified.userFacingMessage,
            buttons
        );
    } else {
        // Unexpected / Dev Bug
        const buttons: ThemedAlertButton[] = [
            { text: 'Dismiss', style: 'cancel', onPress: onDismiss },
            {
                text: 'Report Bug',
                onPress: () => {
                    sendBugReportEmail({
                        error,
                        context,
                        title: customTitle || classified.title,
                        technicalDetails: classified.technicalDetails,
                    });
                },
            },
        ];

        const cleanSummary = classified.technicalDetails
            ? `\n\nTechnical details:\n${classified.technicalDetails.substring(0, 160)}${classified.technicalDetails.length > 160 ? '...' : ''}`
            : '';

        showThemedAlert(
            customTitle || classified.title,
            `${classified.userFacingMessage}${cleanSummary}`,
            buttons
        );
    }
};

// Register dev error interception with ThemedAlertService to avoid circular dependency
setAlertInterceptor((title, message, buttons, options) => {
    if (typeof message === 'string' && isDevErrorMessage(message)) {
        const classified = classifyError(message, title);
        const isCustomAction = buttons && buttons.length > 1;

        const alertButtons: ThemedAlertButton[] = isCustomAction
            ? buttons
            : [
                { text: 'Dismiss', style: 'cancel' },
                {
                    text: 'Report Bug',
                    onPress: () => {
                        sendBugReportEmail({
                            error: message,
                            context: title,
                            technicalDetails: classified.technicalDetails,
                        });
                    },
                },
            ];

        const cleanSummary = classified.technicalDetails
            ? `\n\nTechnical summary:\n${classified.technicalDetails.substring(0, 150)}${classified.technicalDetails.length > 150 ? '...' : ''}`
            : '';

        showThemedAlert(
            classified.title || title,
            `${classified.userFacingMessage}${cleanSummary}`,
            alertButtons,
            options
        );
        return true;
    }
    return false;
});

