// src/config/firebase.ts
import { getFirestore, Firestore } from '@react-native-firebase/firestore';
import { getAuth } from '@react-native-firebase/auth';

/**
 * Safely retrieve the Firestore instance.
 * Lazy-loaded to prevent top-level module initialization crashes if native modules are not ready.
 */
export const getDb = (): Firestore | null => {
    try {
        return getFirestore();
    } catch (error) {
        console.warn('[Firebase] Firestore native module not ready or not registered:', error);
        return null;
    }
};

/**
 * Safely retrieve the FirebaseAuth instance.
 */
export const getFirebaseAuth = () => {
    try {
        return getAuth();
    } catch (error) {
        console.warn('[Firebase] Auth native module not ready or not registered:', error);
        return null;
    }
};