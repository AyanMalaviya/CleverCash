// src/services/AuthService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import {
    GoogleAuthProvider,
    signInWithCredential,
    signOut as firebaseSignOut,
    onAuthStateChanged,
    User,
} from '@react-native-firebase/auth';
import { getFirebaseAuth } from '../config/firebase';
import { ensureGoogleConfigured } from './GoogleDriveService';

export interface UserProfile {
    uid: string;
    displayName: string;
    email: string;
    photoURL?: string | null;
}

const STORAGE_KEYS = {
    UID: '@google_user_uid',
    NAME: '@google_user_name',
    EMAIL: '@google_user_email',
    PHOTO: '@google_user_photo',
};

let inMemoryProfile: UserProfile | null = null;

/**
 * Returns the currently cached in-memory user profile synchronously.
 */
export const getCachedUserProfile = (): UserProfile | null => inMemoryProfile;

/**
 * Retrieves the currently cached profile from AsyncStorage and syncs memory cache.
 */
export const getSavedUserProfile = async (): Promise<UserProfile | null> => {
    try {
        const [uid, name, email, photo] = await Promise.all([
            AsyncStorage.getItem(STORAGE_KEYS.UID),
            AsyncStorage.getItem(STORAGE_KEYS.NAME),
            AsyncStorage.getItem(STORAGE_KEYS.EMAIL),
            AsyncStorage.getItem(STORAGE_KEYS.PHOTO),
        ]);

        if (uid && email) {
            const normalizedEmail = email.trim().toLowerCase();
            const profile: UserProfile = {
                uid,
                displayName: name || normalizedEmail.split('@')[0],
                email: normalizedEmail,
                photoURL: photo || null,
            };
            inMemoryProfile = profile;
            return profile;
        }
        return null;
    } catch {
        return null;
    }
};

/**
 * Saves profile data to AsyncStorage and in-memory cache for instant recovery.
 */
const saveUserProfile = async (profile: UserProfile) => {
    inMemoryProfile = profile;
    try {
        await Promise.all([
            AsyncStorage.setItem(STORAGE_KEYS.UID, profile.uid),
            AsyncStorage.setItem(STORAGE_KEYS.NAME, profile.displayName),
            AsyncStorage.setItem(STORAGE_KEYS.EMAIL, profile.email),
            profile.photoURL ? AsyncStorage.setItem(STORAGE_KEYS.PHOTO, profile.photoURL) : AsyncStorage.removeItem(STORAGE_KEYS.PHOTO),
            // Also link Google Drive storage keys for seamless cross-feature access
            AsyncStorage.setItem('@google_drive_email', profile.email),
        ]);
    } catch (e) {
        console.warn('Failed to cache user profile:', e);
    }
};

/**
 * Clears cached profile from AsyncStorage and in-memory cache.
 */
const clearUserProfile = async () => {
    inMemoryProfile = null;
    try {
        await Promise.all([
            AsyncStorage.removeItem(STORAGE_KEYS.UID),
            AsyncStorage.removeItem(STORAGE_KEYS.NAME),
            AsyncStorage.removeItem(STORAGE_KEYS.EMAIL),
            AsyncStorage.removeItem(STORAGE_KEYS.PHOTO),
            AsyncStorage.removeItem('@google_drive_token'),
            AsyncStorage.removeItem('@google_drive_email'),
        ]);
    } catch (e) {
        console.warn('Failed to clear cached user profile:', e);
    }
};

/**
 * Initiates Google Sign-In and signs into Firebase Auth.
 */
export const signInWithGoogle = async (): Promise<UserProfile | null> => {
    ensureGoogleConfigured();
    try {
        await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        const signInResult = await GoogleSignin.signIn();
        const tokens = await GoogleSignin.getTokens().catch(() => ({ idToken: '', accessToken: '' }));

        const googleUser = (signInResult as any)?.data?.user || (signInResult as any)?.user;
        const rawEmail = googleUser?.email || (await AsyncStorage.getItem('@google_drive_email')) || '';
        const email = rawEmail.trim().toLowerCase();
        const displayName = googleUser?.name || (email ? email.split('@')[0] : 'CleverCash User');
        const photoURL = googleUser?.photo || null;

        // Resolve ID token and Access token from either signInResult or getTokens()
        const idToken = (signInResult as any)?.data?.idToken || (signInResult as any)?.idToken || tokens?.idToken || null;
        const accessToken = (signInResult as any)?.data?.accessToken || tokens?.accessToken || null;

        // Save access token for Google Drive integration
        if (accessToken) {
            await AsyncStorage.setItem('@google_drive_token', accessToken);
        }

        let userUid = '';

        // Authenticate with Firebase Auth using ID token
        const auth = getFirebaseAuth();
        if (auth && idToken) {
            try {
                const credential = GoogleAuthProvider.credential(idToken, accessToken || undefined);
                const userCredential = await signInWithCredential(auth, credential);
                if (userCredential.user?.uid) {
                    userUid = userCredential.user.uid;
                }
            } catch (firebaseErr: any) {
                const errStr = String(firebaseErr?.message || firebaseErr);
                if (errStr.includes('CONFIGURATION_NOT_FOUND') || firebaseErr?.code === 'auth/configuration-not-found') {
                    console.warn(
                        '[AuthService] Firebase Google Sign-In is not enabled or Web Client ID mismatch.\n' +
                        'To enable full Firebase Cloud Sync:\n' +
                        '1. In Firebase Console -> Authentication -> Sign-in method, enable "Google".\n' +
                        '2. In Firebase Console -> Project Settings, verify Web Client ID matches project 117552214252.\n' +
                        'CleverCash is continuing with local Google profile credentials.'
                    );
                } else {
                    console.warn('[AuthService] Firebase credential sign-in warning:', firebaseErr);
                }
            }
        }

        // Deterministic fallback UID:
        // 1. Google Account ID (googleUser.id is globally unique and identical on all devices)
        // 2. Normalized email slug (guaranteed identical across all devices for the same account)
        // NEVER use Date.now() as that causes different UIDs across devices and re-logins!
        if (!userUid) {
            const googleId = googleUser?.id || (signInResult as any)?.data?.user?.id;
            if (googleId) {
                userUid = googleId;
            } else if (email) {
                userUid = `google_${email.replace(/[^a-z0-9]/g, '_')}`;
            } else {
                userUid = `google_user_${Date.now()}`;
            }
        }

        const profile: UserProfile = {
            uid: userUid,
            displayName,
            email,
            photoURL,
        };

        await saveUserProfile(profile);
        return profile;
    } catch (error: any) {
        if (error.code === statusCodes.SIGN_IN_CANCELLED) {
            return null; // User cancelled flow
        }
        console.error('[AuthService] Google Sign-In error:', error);
        throw error;
    }
};

/**
 * Signs the user out from Firebase and Google.
 */
export const signOutUser = async (): Promise<void> => {
    try {
        const auth = getFirebaseAuth();
        if (auth) {
            await firebaseSignOut(auth).catch(() => {});
        }
        await GoogleSignin.signOut().catch(() => {});
    } catch (e) {
        console.warn('Error during sign out:', e);
    } finally {
        await clearUserProfile();
    }
};

/**
 * Switches the Google account by signing out the current account and opening the Google account picker.
 */
export const switchGoogleAccount = async (): Promise<UserProfile | null> => {
    await signOutUser();
    return await signInWithGoogle();
};

/**
 * Subscribes to Firebase and local Auth changes.
 */
export const subscribeToAuthState = (callback: (profile: UserProfile | null) => void): (() => void) => {
    let isSubscribed = true;

    // 1. Initial cached profile check
    getSavedUserProfile().then((cached) => {
        if (isSubscribed && cached) {
            callback(cached);
        }
    });

    // 2. Firebase native auth listener
    const auth = getFirebaseAuth();
    let unsubscribeFirebase: (() => void) | null = null;

    if (auth) {
        try {
            unsubscribeFirebase = onAuthStateChanged(auth, async (user: User | null) => {
                if (!isSubscribed) return;
                if (user) {
                    const normalizedEmail = (user.email || '').trim().toLowerCase();
                    const profile: UserProfile = {
                        uid: user.uid,
                        displayName: user.displayName || (normalizedEmail ? normalizedEmail.split('@')[0] : 'User'),
                        email: normalizedEmail,
                        photoURL: user.photoURL || null,
                    };
                    await saveUserProfile(profile);
                    callback(profile);
                } else {
                    const cached = await getSavedUserProfile();
                    callback(cached);
                }
            });
        } catch (e) {
            console.warn('[AuthService] Failed to bind onAuthStateChanged:', e);
        }
    }

    return () => {
        isSubscribed = false;
        if (unsubscribeFirebase) {
            unsubscribeFirebase();
        }
    };
};
