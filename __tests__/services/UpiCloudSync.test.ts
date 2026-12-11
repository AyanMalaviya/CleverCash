import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { doc, getDoc, setDoc } from '@react-native-firebase/firestore';
import { signInWithCredential } from '@react-native-firebase/auth';
import {
    getSavedUserProfile,
    getUserUpiId,
    saveUserUpiId,
    signInWithGoogle,
    signOutUser,
    switchGoogleAccount,
} from '../../src/services/AuthService';

const mockCloudDocs: Record<string, Record<string, any>> = {};
let mockCurrentFirebaseUser: {
    uid: string;
    email: string;
    displayName: string | null;
    photoURL: string | null;
} | null = null;

jest.mock('../../src/config/firebase', () => ({
    getDb: () => ({ __mockDb: true }),
    getFirebaseAuth: () => ({
        get currentUser() {
            return mockCurrentFirebaseUser;
        },
    }),
}));

jest.mock('../../src/services/GoogleDriveService', () => ({
    ensureGoogleConfigured: jest.fn(),
}));

describe('AuthService — Permanent Google Account UPI ID Sync via Firestore', () => {
    beforeEach(async () => {
        jest.clearAllMocks();
        await AsyncStorage.clear();
        Object.keys(mockCloudDocs).forEach((k) => delete mockCloudDocs[k]);
        mockCurrentFirebaseUser = null;
        await signOutUser();

        (doc as jest.Mock).mockImplementation((_db: any, col: string, id: string) => ({
            path: `${col}/${id}`,
            id,
        }));

        (setDoc as jest.Mock).mockImplementation(async (ref: any, data: Record<string, any>) => {
            mockCloudDocs[ref.path] = {
                ...(mockCloudDocs[ref.path] || {}),
                ...data,
            };
        });

        (getDoc as jest.Mock).mockImplementation(async (ref: any) => {
            const found = mockCloudDocs[ref.path];
            return {
                exists: () => Boolean(found),
                data: () => found || {},
            };
        });

        (signInWithCredential as jest.Mock).mockImplementation(async () => ({
            user: mockCurrentFirebaseUser,
        }));
    });

    test('persists UPI ID to Firestore users/{uid} and restores automatically after clearing local data', async () => {
        mockCurrentFirebaseUser = {
            uid: 'fb_user_123',
            email: 'ayan@example.com',
            displayName: 'Ayan',
            photoURL: null,
        };
        (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
            data: {
                idToken: 'id-token-1',
                user: { id: 'g-123', email: 'ayan@example.com', name: 'Ayan' },
            },
        });
        (GoogleSignin.getTokens as jest.Mock).mockResolvedValueOnce({
            idToken: 'id-token-1',
            accessToken: 'acc-1',
        });

        const signedIn = await signInWithGoogle();
        expect(signedIn?.uid).toBe('fb_user_123');

        await saveUserUpiId('ayan@okhdfcbank');
        expect(mockCloudDocs['users/fb_user_123']?.upiId).toBe('ayan@okhdfcbank');
        expect(await AsyncStorage.getItem('@user_upi_id')).toBe('ayan@okhdfcbank');

        // Simulate clearing app data + signing out locally
        await signOutUser();
        await AsyncStorage.clear();
        expect(await AsyncStorage.getItem('@user_upi_id')).toBeNull();

        // Re-sign in with the same Google account -> UPI must come straight back from Firestore
        mockCurrentFirebaseUser = {
            uid: 'fb_user_123',
            email: 'ayan@example.com',
            displayName: 'Ayan',
            photoURL: null,
        };
        (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
            data: {
                idToken: 'id-token-2',
                user: { id: 'g-123', email: 'ayan@example.com', name: 'Ayan' },
            },
        });
        (GoogleSignin.getTokens as jest.Mock).mockResolvedValueOnce({
            idToken: 'id-token-2',
            accessToken: 'acc-2',
        });

        const restoredProfile = await signInWithGoogle();
        expect(restoredProfile?.upiId).toBe('ayan@okhdfcbank');
        expect(await AsyncStorage.getItem('@user_upi_id')).toBe('ayan@okhdfcbank');
        expect(await getUserUpiId()).toBe('ayan@okhdfcbank');
    });

    test('restores UPI ID on startup from Firestore when AsyncStorage was cleared while Firebase session persisted', async () => {
        mockCloudDocs['users/fb_persisted'] = {
            upiId: 'persisted@oksbi',
            email: 'user@example.com',
        };
        mockCurrentFirebaseUser = {
            uid: 'fb_persisted',
            email: 'user@example.com',
            displayName: 'User',
            photoURL: null,
        };

        // Wipe local storage cache
        await AsyncStorage.clear();

        const upi = await getUserUpiId();
        expect(upi).toBe('persisted@oksbi');
        expect(await AsyncStorage.getItem('@user_upi_id')).toBe('persisted@oksbi');

        await AsyncStorage.clear();
        const profile = await getSavedUserProfile();
        expect(profile?.upiId).toBe('persisted@oksbi');
    });

    test('pushes offline-saved UPI ID to Firestore upon Google Sign-In when cloud doc has none', async () => {
        await saveUserUpiId('offline@ybl');
        expect(mockCloudDocs['users/fb_new_link']).toBeUndefined();

        mockCurrentFirebaseUser = {
            uid: 'fb_new_link',
            email: 'new@example.com',
            displayName: 'New User',
            photoURL: null,
        };
        (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
            data: {
                idToken: 'id-token-3',
                user: { id: 'g-999', email: 'new@example.com', name: 'New User' },
            },
        });
        (GoogleSignin.getTokens as jest.Mock).mockResolvedValueOnce({
            idToken: 'id-token-3',
            accessToken: 'acc-3',
        });

        const profile = await signInWithGoogle();
        expect(profile?.upiId).toBe('offline@ybl');
        expect(mockCloudDocs['users/fb_new_link']?.upiId).toBe('offline@ybl');
    });

    test('switching Google accounts clears prior account UPI cache and restores the new account UPI from Firestore', async () => {
        mockCloudDocs['users/uid_alice'] = { upiId: 'alice@okaxis' };
        mockCloudDocs['users/uid_bob'] = { upiId: 'bob@icici' };

        mockCurrentFirebaseUser = {
            uid: 'uid_alice',
            email: 'alice@example.com',
            displayName: 'Alice',
            photoURL: null,
        };
        (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
            data: {
                idToken: 't-a',
                user: { id: 'g-a', email: 'alice@example.com', name: 'Alice' },
            },
        });
        (GoogleSignin.getTokens as jest.Mock).mockResolvedValueOnce({ idToken: 't-a', accessToken: 'a' });
        const alice = await signInWithGoogle();
        expect(alice?.upiId).toBe('alice@okaxis');

        // Switch to Bob
        mockCurrentFirebaseUser = {
            uid: 'uid_bob',
            email: 'bob@example.com',
            displayName: 'Bob',
            photoURL: null,
        };
        (GoogleSignin.revokeAccess as jest.Mock) = jest.fn(async () => {});
        (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
            data: {
                idToken: 't-b',
                user: { id: 'g-b', email: 'bob@example.com', name: 'Bob' },
            },
        });
        (GoogleSignin.getTokens as jest.Mock).mockResolvedValueOnce({ idToken: 't-b', accessToken: 'b' });

        const bob = await switchGoogleAccount();
        expect(bob?.uid).toBe('uid_bob');
        expect(bob?.upiId).toBe('bob@icici');
        expect(await AsyncStorage.getItem('@user_upi_id')).toBe('bob@icici');
    });
});
