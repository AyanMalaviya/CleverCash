// src/services/PushNotificationService.ts
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, setDoc, serverTimestamp, arrayUnion } from '@react-native-firebase/firestore';
import { getDb, getFirebaseAuth } from '../config/firebase';

const STORAGE_KEYS = {
    EXPO_PUSH_TOKEN: '@clevercash_expo_push_token',
    FCM_DEVICE_TOKEN: '@clevercash_fcm_token',
    SYNCED_UID: '@clevercash_push_synced_uid',
    TOKEN_LAST_SYNC: '@clevercash_push_last_sync_timestamp',
};

const EAS_PROJECT_ID =
    Constants?.expoConfig?.extra?.eas?.projectId ??
    Constants?.easConfig?.projectId ??
    '96aa53ac-d278-4634-ba2b-cca329afd709';

export interface PushTokenRegistrationResult {
    success: boolean;
    expoPushToken: string | null;
    fcmToken: string | null;
    status: Notifications.PermissionStatus;
    error?: string;
}

/**
 * Configure Android notification channels for remote and local push categories.
 */
export const setupPushNotificationChannels = async (): Promise<void> => {
    if (Platform.OS !== 'android') return;

    try {
        await Notifications.setNotificationChannelAsync('default', {
            name: 'General Notifications',
            importance: Notifications.AndroidImportance.DEFAULT,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#6366f1',
        });

        await Notifications.setNotificationChannelAsync('announcements', {
            name: 'Announcements & Updates',
            description: 'Important updates, news, and releases from CleverCash',
            importance: Notifications.AndroidImportance.HIGH,
            vibrationPattern: [0, 300, 200, 300],
            lightColor: '#8b5cf6',
        });

        await Notifications.setNotificationChannelAsync('group-activity', {
            name: 'Group & Split Activity',
            description: 'Notifications for shared group expenses, settlements, and member activity',
            importance: Notifications.AndroidImportance.HIGH,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#10b981',
        });
    } catch (err) {
        console.warn('[PushNotificationService] Failed to configure notification channels:', err);
    }
};

/**
 * Request notification permissions and fetch both the Expo push token
 * and native FCM device token.
 */
export const registerForPushNotificationsAsync = async (): Promise<PushTokenRegistrationResult> => {
    try {
        await setupPushNotificationChannels();

        // 1. Check existing permissions
        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;

        // 2. Request if not yet granted
        if (existingStatus !== Notifications.PermissionStatus.GRANTED) {
            const { status } = await Notifications.requestPermissionsAsync();
            finalStatus = status;
        }

        if (finalStatus !== Notifications.PermissionStatus.GRANTED) {
            return {
                success: false,
                expoPushToken: null,
                fcmToken: null,
                status: finalStatus,
                error: 'Notification permissions were not granted by the user.',
            };
        }

        // 3. Fetch Expo Push Token (used with Expo Push API / FCM v1 relay)
        let expoPushToken: string | null = null;
        try {
            const tokenResponse = await Notifications.getExpoPushTokenAsync({
                projectId: EAS_PROJECT_ID,
            });
            expoPushToken = tokenResponse.data;
            if (expoPushToken) {
                await AsyncStorage.setItem(STORAGE_KEYS.EXPO_PUSH_TOKEN, expoPushToken);
            }
        } catch (tokenErr: any) {
            console.warn('[PushNotificationService] Could not retrieve Expo push token:', tokenErr?.message || tokenErr);
        }

        // 4. Fetch Native FCM Device Token (used with direct Firebase Admin SDK)
        let fcmToken: string | null = null;
        if (Platform.OS === 'android') {
            try {
                const deviceTokenResponse = await Notifications.getDevicePushTokenAsync();
                fcmToken = deviceTokenResponse.data;
                if (fcmToken) {
                    await AsyncStorage.setItem(STORAGE_KEYS.FCM_DEVICE_TOKEN, fcmToken);
                }
            } catch (deviceTokenErr: any) {
                console.warn('[PushNotificationService] Could not retrieve FCM device token:', deviceTokenErr?.message || deviceTokenErr);
            }
        }

        return {
            success: Boolean(expoPushToken || fcmToken),
            expoPushToken,
            fcmToken,
            status: finalStatus,
        };
    } catch (err: any) {
        console.warn('[PushNotificationService] Unexpected registration error:', err);
        return {
            success: false,
            expoPushToken: null,
            fcmToken: null,
            status: Notifications.PermissionStatus.UNDETERMINED,
            error: err?.message || String(err),
        };
    }
};

let hasLoggedPermissionNotice = false;

export const isFirestorePermissionDeniedError = (error: any): boolean => {
    if (!error) return false;
    const code = error?.code || '';
    const message = error?.message || String(error);
    return code === 'firestore/permission-denied' || message.includes('permission-denied');
};

/**
 * Synchronize the user's push tokens to Firebase Firestore.
 * Saves under:
 *   1. `users/${uid}` (user-specific targeting: pushTokens array & primary expoPushToken)
 *   2. `push_subscriptions/${sanitizedToken}` (broadcast targeting for all app devices)
 */
export const syncPushTokenWithBackend = async (targetUid?: string): Promise<boolean> => {
    try {
        const cachedExpoToken = await AsyncStorage.getItem(STORAGE_KEYS.EXPO_PUSH_TOKEN);
        const cachedFcmToken = await AsyncStorage.getItem(STORAGE_KEYS.FCM_DEVICE_TOKEN);

        let expoPushToken = cachedExpoToken;
        let fcmToken = cachedFcmToken;

        // If not cached yet, attempt registration
        if (!expoPushToken && !fcmToken) {
            const reg = await registerForPushNotificationsAsync();
            expoPushToken = reg.expoPushToken;
            fcmToken = reg.fcmToken;
        }

        if (!expoPushToken && !fcmToken) {
            return false;
        }

        const authUser = getFirebaseAuth()?.currentUser;
        const currentUid = targetUid || authUser?.uid || 'anonymous';
        const lastSyncedUid = await AsyncStorage.getItem(STORAGE_KEYS.SYNCED_UID);
        const lastSyncTimeStr = await AsyncStorage.getItem(STORAGE_KEYS.TOKEN_LAST_SYNC);
        const lastSyncTime = lastSyncTimeStr ? parseInt(lastSyncTimeStr, 10) : 0;
        const now = Date.now();

        // Throttle sync if same UID and synced within the last 6 hours
        if (lastSyncedUid === currentUid && (now - lastSyncTime < 6 * 60 * 60 * 1000)) {
            return true;
        }

        const db = getDb();
        if (!db) {
            return false;
        }

        const appVersion = Constants?.expoConfig?.version || '1.1.6';
        let syncedAny = false;

        // 1. Save / Update User profile document if authenticated with Firebase
        // Only write to users collection if we have an authenticated Firebase session matching currentUid
        if (authUser && authUser.uid === currentUid && !authUser.isAnonymous) {
            try {
                const userRef = doc(db, 'users', currentUid);
                const userUpdate: Record<string, unknown> = {
                    updatedAt: serverTimestamp(),
                };
                if (expoPushToken) {
                    userUpdate.expoPushToken = expoPushToken;
                    userUpdate.pushTokens = arrayUnion(expoPushToken);
                }
                if (fcmToken) {
                    userUpdate.fcmToken = fcmToken;
                }
                await setDoc(userRef, userUpdate, { merge: true });
                syncedAny = true;
            } catch (userErr: any) {
                if (isFirestorePermissionDeniedError(userErr)) {
                    if (!hasLoggedPermissionNotice) {
                        hasLoggedPermissionNotice = true;
                        console.info('[PushNotificationService] Firestore permission denied for user token sync. Check firestore.rules in Firebase Console.');
                    }
                } else {
                    console.warn('[PushNotificationService] Failed to update user push token:', userErr?.message || userErr);
                }
            }
        }

        // 2. Save / Update Device broadcast subscription document
        const primaryToken = expoPushToken || fcmToken;
        if (primaryToken) {
            try {
                const docId = primaryToken.replace(/[^a-zA-Z0-9_-]/g, '_');
                const subRef = doc(db, 'push_subscriptions', docId);

                await setDoc(subRef, {
                    expoPushToken: expoPushToken || null,
                    fcmToken: fcmToken || null,
                    uid: currentUid,
                    platform: Platform.OS,
                    appVersion,
                    lastActiveAt: serverTimestamp(),
                }, { merge: true });
                syncedAny = true;
            } catch (subErr: any) {
                if (isFirestorePermissionDeniedError(subErr)) {
                    if (!hasLoggedPermissionNotice) {
                        hasLoggedPermissionNotice = true;
                        console.info('[PushNotificationService] Firestore permission denied for push subscription. Check firestore.rules in Firebase Console.');
                    }
                } else {
                    console.warn('[PushNotificationService] Failed to update push subscription:', subErr?.message || subErr);
                }
            }
        }

        // Record sync timestamp and UID so we do not spam repeated requests on every state update
        await AsyncStorage.setItem(STORAGE_KEYS.SYNCED_UID, currentUid);
        await AsyncStorage.setItem(STORAGE_KEYS.TOKEN_LAST_SYNC, now.toString());

        return syncedAny;
    } catch (syncErr: any) {
        if (isFirestorePermissionDeniedError(syncErr)) {
            if (!hasLoggedPermissionNotice) {
                hasLoggedPermissionNotice = true;
                console.info('[PushNotificationService] Push token sync skipped: Firestore permissions not granted or user unauthenticated.');
            }
            await AsyncStorage.setItem(STORAGE_KEYS.TOKEN_LAST_SYNC, Date.now().toString()).catch(() => {});
        } else {
            console.warn('[PushNotificationService] Sync to backend failed:', syncErr?.message || syncErr);
        }
        return false;
    }
};

/**
 * Get locally stored push tokens (for diagnostics & UI display in settings).
 */
export const getCachedPushTokens = async (): Promise<{
    expoPushToken: string | null;
    fcmToken: string | null;
}> => {
    try {
        const [expoPushToken, fcmToken] = await Promise.all([
            AsyncStorage.getItem(STORAGE_KEYS.EXPO_PUSH_TOKEN),
            AsyncStorage.getItem(STORAGE_KEYS.FCM_DEVICE_TOKEN),
        ]);
        return { expoPushToken, fcmToken };
    } catch {
        return { expoPushToken: null, fcmToken: null };
    }
};
