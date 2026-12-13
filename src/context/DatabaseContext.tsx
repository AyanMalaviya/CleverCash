import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from 'react';
import { initializeDatabase } from '../database/db';
import { processScheduledPayments, setupDefaultCategories } from '../database/services';

interface DatabaseContextProps {
    isDbReady: boolean;
    error: Error | null;
    initProgress: number;
    initStageText: string;
    retryInit: () => void;
}

const DatabaseContext = createContext<DatabaseContextProps>({
    isDbReady: false,
    error: null,
    initProgress: 0.2,
    initStageText: 'Securing your offline vault...',
    retryInit: () => {},
});

export const DatabaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [isDbReady, setIsDbReady] = useState(false);
    const [error, setError] = useState<Error | null>(null);
    const [initProgress, setInitProgress] = useState(0.2);
    const [initStageText, setInitStageText] = useState('Securing your offline vault...');
    const [attempt, setAttempt] = useState(0);

    const retryInit = useCallback(() => {
        setError(null);
        setIsDbReady(false);
        setInitProgress(0.2);
        setInitStageText('Securing your offline vault...');
        setAttempt((a) => a + 1);
    }, []);

    useEffect(() => {
        let isActive = true;
        const setupDatabase = async () => {
            try {
                if (isActive) {
                    setInitProgress(0.25);
                    setInitStageText('Securing your offline vault...');
                }
                await initializeDatabase();
                if (!isActive) return;

                setInitProgress(0.55);
                setInitStageText('Preparing your smart ledger...');
                await setupDefaultCategories();
                if (!isActive) return;

                setInitProgress(0.8);
                setInitStageText('Syncing accounts & schedules...');
                await processScheduledPayments();
                if (!isActive) return;

                setInitProgress(0.92);
                setInitStageText('Finalizing interface...');
                setIsDbReady(true);
            } catch (e) {
                if (!isActive) return;
                setError(e instanceof Error ? e : new Error('Failed to initialize local database'));
            }
        };
        setupDatabase();
        return () => {
            isActive = false;
        };
    }, [attempt]);

    const contextValue = useMemo(
        () => ({ isDbReady, error, initProgress, initStageText, retryInit }),
        [isDbReady, error, initProgress, initStageText, retryInit]
    );

    return (
        <DatabaseContext.Provider value={contextValue}>
            {children}
        </DatabaseContext.Provider>
    );
};

export const useDatabase = () => useContext(DatabaseContext);
