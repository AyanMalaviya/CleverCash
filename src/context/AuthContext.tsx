// src/context/AuthContext.tsx
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import {
    UserProfile,
    signInWithGoogle,
    signOutUser,
    switchGoogleAccount,
    subscribeToAuthState,
    getSavedUserProfile,
} from '../services/AuthService';
import { identifyPostHogUser, resetPostHogUser } from '../config/posthog';

interface AuthContextType {
    user: UserProfile | null;
    isLoading: boolean;
    isSigningIn: boolean;
    lastSignInTime: number | null;
    signIn: () => Promise<UserProfile | null>;
    signOut: () => Promise<void>;
    switchAccount: () => Promise<UserProfile | null>;
    refreshAuth: () => Promise<void>;
    clearLastSignIn: () => void;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    isLoading: true,
    isSigningIn: false,
    lastSignInTime: null,
    signIn: async () => null,
    signOut: async () => {},
    switchAccount: async () => null,
    refreshAuth: async () => {},
    clearLastSignIn: () => {},
});

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const [user, setUser] = useState<UserProfile | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSigningIn, setIsSigningIn] = useState(false);
    const [lastSignInTime, setLastSignInTime] = useState<number | null>(null);

    useEffect(() => {
        let isActive = true;
        let hasAuthStateEmitted = false;

        // Initial quick load from storage
        getSavedUserProfile()
            .then((profile) => {
                if (isActive && !hasAuthStateEmitted && profile) {
                    setUser(profile);
                }
            })
            .finally(() => {
                if (isActive && !hasAuthStateEmitted) {
                    setIsLoading(false);
                }
            });

        // Realtime subscription to Firebase/Google state
        const unsubscribe = subscribeToAuthState((profile) => {
            hasAuthStateEmitted = true;
            if (!isActive) return;
            setUser(profile);
            setIsLoading(false);
        });

        return () => {
            isActive = false;
            unsubscribe();
        };
    }, []);

    useEffect(() => {
        if (user?.uid) {
            identifyPostHogUser(user);
        }
    }, [user]);

    const clearLastSignIn = useCallback(() => {
        setLastSignInTime(null);
    }, []);

    const signIn = useCallback(async (): Promise<UserProfile | null> => {
        setIsSigningIn(true);
        try {
            const profile = await signInWithGoogle();
            if (profile) {
                setUser(profile);
                setLastSignInTime(Date.now());
            }
            return profile;
        } finally {
            setIsSigningIn(false);
        }
    }, []);

    const signOut = useCallback(async (): Promise<void> => {
        setIsLoading(true);
        try {
            await signOutUser();
            setUser(null);
            setLastSignInTime(null);
            resetPostHogUser();
        } finally {
            setIsLoading(false);
        }
    }, []);

    const switchAccount = useCallback(async (): Promise<UserProfile | null> => {
        setIsSigningIn(true);
        try {
            const profile = await switchGoogleAccount();
            if (profile) {
                setUser(profile);
                setLastSignInTime(Date.now());
            } else {
                setUser(null);
                setLastSignInTime(null);
            }
            return profile;
        } finally {
            setIsSigningIn(false);
        }
    }, []);

    const refreshAuth = useCallback(async () => {
        const cached = await getSavedUserProfile();
        setUser(cached);
    }, []);

    const value = useMemo<AuthContextType>(
        () => ({
            user,
            isLoading,
            isSigningIn,
            lastSignInTime,
            signIn,
            signOut,
            switchAccount,
            refreshAuth,
            clearLastSignIn,
        }),
        [user, isLoading, isSigningIn, lastSignInTime, signIn, signOut, switchAccount, refreshAuth, clearLastSignIn]
    );

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);

