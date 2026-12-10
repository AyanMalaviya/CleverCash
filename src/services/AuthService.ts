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
    googleName?: string | null;
    customDisplayName?: string | null;
    email: string;
    photoURL?: string | null;
    upiId?: string | null;
}

const STORAGE_KEYS = {
    UID: '@google_user_uid',
    NAME: '@google_user_name',
    EMAIL: '@google_user_email',
    PHOTO: '@google_user_photo',
    UPI_ID: '@user_upi_id',
    CUSTOM_NAME: '@user_custom_group_name',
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
        const [uid, name, email, photo, savedUpi, customName] = await Promise.all([
            AsyncStorage.getItem(STORAGE_KEYS.UID),
            AsyncStorage.getItem(STORAGE_KEYS.NAME),
            AsyncStorage.getItem(STORAGE_KEYS.EMAIL),
            AsyncStorage.getItem(STORAGE_KEYS.PHOTO),
            AsyncStorage.getItem(STORAGE_KEYS.UPI_ID),
            AsyncStorage.getItem(STORAGE_KEYS.CUSTOM_NAME),
        ]);

        if (uid && email) {
            const normalizedEmail = email.trim().toLowerCase();
            const effectiveGoogleName = name || normalizedEmail.split('@')[0];
            const cleanCustom = customName?.trim() || null;
            const profile: UserProfile = {
                uid,
                displayName: cleanCustom || effectiveGoogleName,
                googleName: effectiveGoogleName,
                customDisplayName: cleanCustom,
                email: normalizedEmail,
                photoURL: photo || null,
                upiId: savedUpi?.trim() || null,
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
        const ops: Promise<void>[] = [
            AsyncStorage.setItem(STORAGE_KEYS.UID, profile.uid),
            AsyncStorage.setItem(STORAGE_KEYS.NAME, profile.googleName || profile.displayName),
            AsyncStorage.setItem(STORAGE_KEYS.EMAIL, profile.email),
            profile.photoURL ? AsyncStorage.setItem(STORAGE_KEYS.PHOTO, profile.photoURL) : AsyncStorage.removeItem(STORAGE_KEYS.PHOTO),
            profile.upiId ? AsyncStorage.setItem(STORAGE_KEYS.UPI_ID, profile.upiId.trim()) : AsyncStorage.removeItem(STORAGE_KEYS.UPI_ID),
            AsyncStorage.setItem('@google_drive_email', profile.email),
        ];
        if (profile.customDisplayName && profile.customDisplayName.trim()) {
            ops.push(AsyncStorage.setItem(STORAGE_KEYS.CUSTOM_NAME, profile.customDisplayName.trim()));
        } else {
            ops.push(AsyncStorage.removeItem(STORAGE_KEYS.CUSTOM_NAME));
        }
        await Promise.all(ops);
    } catch (e) {
        console.warn('Failed to cache user profile:', e);
    }
};

/**
 * Saves or updates the user's UPI ID and syncs it to Firestore if online.
 */
/**
 * Saves or updates the user\'s custom group display name.
 * If empty or matches googleName, removes the custom override so default Google name is used.
 */
export const saveUserCustomDisplayName = async (customName: string): Promise<string> => {
    const cleaned = customName.trim();
    const currentGoogleName = inMemoryProfile?.googleName || (await AsyncStorage.getItem(STORAGE_KEYS.NAME)) || inMemoryProfile?.displayName || 'User';
    const isCustom = Boolean(cleaned && cleaned.toLowerCase() !== currentGoogleName.toLowerCase());

    if (isCustom) {
        await AsyncStorage.setItem(STORAGE_KEYS.CUSTOM_NAME, cleaned);
    } else {
        await AsyncStorage.removeItem(STORAGE_KEYS.CUSTOM_NAME);
    }

    const activeName = isCustom ? cleaned : currentGoogleName;

    if (inMemoryProfile) {
        inMemoryProfile = {
            ...inMemoryProfile,
            displayName: activeName,
            customDisplayName: isCustom ? cleaned : null,
        };
    }

    const currentUid = inMemoryProfile?.uid || getFirebaseAuth()?.currentUser?.uid;
    if (currentUid) {
        try {
            const { getDb } = await import('../config/firebase');
            const { doc, setDoc, serverTimestamp } = await import('@react-native-firebase/firestore');
            const db = getDb();
            if (db) {
                await setDoc(doc(db, 'users', currentUid), {
                    displayName: activeName,
                    customDisplayName: isCustom ? cleaned : null,
                    updatedAt: serverTimestamp(),
                }, { merge: true });
            }
        } catch (cloudErr) {
            console.warn('[AuthService] Could not sync custom display name to cloud:', cloudErr);
        }
    }

    return activeName;
};

export const saveUserUpiId = async (upiId: string): Promise<string | null> => {
    const cleaned = upiId.trim();
    if (inMemoryProfile) {
        inMemoryProfile = {
            ...inMemoryProfile,
            upiId: cleaned || null,
        };
    }
    try {
        if (cleaned) {
            await AsyncStorage.setItem(STORAGE_KEYS.UPI_ID, cleaned);
        } else {
            await AsyncStorage.removeItem(STORAGE_KEYS.UPI_ID);
        }

        const currentUid = inMemoryProfile?.uid || getFirebaseAuth()?.currentUser?.uid;
        if (currentUid) {
            try {
                const { getDb } = await import('../config/firebase');
                const { doc, setDoc, serverTimestamp } = await import('@react-native-firebase/firestore');
                const db = getDb();
                if (db) {
                    await setDoc(doc(db, 'users', currentUid), {
                        upiId: cleaned || '',
                        displayName: inMemoryProfile?.displayName || '',
                        email: inMemoryProfile?.email || '',
                        updatedAt: serverTimestamp(),
                    }, { merge: true });
                }
            } catch (cloudErr) {
                console.warn('[AuthService] Could not sync UPI ID to cloud:', cloudErr);
            }
        }
        return cleaned || null;
    } catch (e) {
        console.warn('Failed to save UPI ID:', e);
        return null;
    }
};

/**
 * Retrieves the user's saved UPI ID.
 */
export const getUserUpiId = async (): Promise<string | null> => {
    if (inMemoryProfile?.upiId) return inMemoryProfile.upiId;
    try {
        const stored = await AsyncStorage.getItem(STORAGE_KEYS.UPI_ID);
        return stored?.trim() || null;
    } catch {
        return null;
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
            AsyncStorage.removeItem(STORAGE_KEYS.UPI_ID),
            AsyncStorage.removeItem(STORAGE_KEYS.CUSTOM_NAME),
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
        const googleName = googleUser?.name || (email ? email.split('@')[0] : 'CleverCash User');
        const savedCustomName = await AsyncStorage.getItem(STORAGE_KEYS.CUSTOM_NAME);
        const displayName = (savedCustomName && savedCustomName.trim()) ? savedCustomName.trim() : googleName;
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

        const savedUpi = await AsyncStorage.getItem(STORAGE_KEYS.UPI_ID);
        const profile: UserProfile = {
            uid: userUid,
            displayName,
            googleName,
            customDisplayName: savedCustomName?.trim() || null,
            email,
            photoURL,
            upiId: savedUpi?.trim() || null,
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
 * Switches the Google account by revoking current Google access to force the account chooser,
 * signing out, and prompting the user to pick an account.
 * If the user cancels the picker, the previous profile is safely restored.
 */
export const switchGoogleAccount = async (): Promise<UserProfile | null> => {
    ensureGoogleConfigured();
    const previousProfile = inMemoryProfile || (await getSavedUserProfile());

    try {
        try {
            await GoogleSignin.revokeAccess();
        } catch {
            // Ignore if revokeAccess is not supported or not logged in
        }
        await GoogleSignin.signOut().catch(() => {});

        const auth = getFirebaseAuth();
        if (auth) {
            await firebaseSignOut(auth).catch(() => {});
        }

        const newProfile = await signInWithGoogle();
        if (newProfile) {
            return newProfile;
        }

        // If user cancelled, restore the previous profile
        if (previousProfile) {
            await saveUserProfile(previousProfile);
            return previousProfile;
        }
        return null;
    } catch (e: any) {
        if (e?.code === statusCodes.SIGN_IN_CANCELLED) {
            if (previousProfile) {
                await saveUserProfile(previousProfile);
                return previousProfile;
            }
            return null;
        }
        if (previousProfile) {
            await saveUserProfile(previousProfile).catch(() => {});
        }
        throw e;
    }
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
                    const googleName = user.displayName || (normalizedEmail ? normalizedEmail.split('@')[0] : 'User');
                    const [savedUpi, savedCustomName] = await Promise.all([
                        AsyncStorage.getItem(STORAGE_KEYS.UPI_ID),
                        AsyncStorage.getItem(STORAGE_KEYS.CUSTOM_NAME),
                    ]);
                    const cleanCustom = savedCustomName?.trim() || null;
                    const profile: UserProfile = {
                        uid: user.uid,
                        displayName: cleanCustom || googleName,
                        googleName,
                        customDisplayName: cleanCustom,
                        email: normalizedEmail,
                        photoURL: user.photoURL || null,
                        upiId: savedUpi?.trim() || null,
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
