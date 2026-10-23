import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { initializeDatabase } from '../database/db';
import { processScheduledPayments, setupDefaultCategories } from '../database/services'; // FIXED IMPORT

interface DatabaseContextProps {
    isDbReady: boolean;
    error: Error | null;
}

const DatabaseContext = createContext<DatabaseContextProps>({
    isDbReady: false,
    error: null,
});

export const DatabaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [isDbReady, setIsDbReady] = useState(false);
    const [error, setError] = useState<Error | null>(null);

    useEffect(() => {
        const setupDatabase = async () => {
            try {
                await initializeDatabase();
                await setupDefaultCategories(); 
                await processScheduledPayments(); // FIXED FUNCTION CALL
                setIsDbReady(true);
            } catch (e) {
                setError(e instanceof Error ? e : new Error('Failed to initialize local database'));
            }
        };
        setupDatabase();
    }, []);

    const contextValue = useMemo(() => ({ isDbReady, error }), [isDbReady, error]);

    return (
        <DatabaseContext.Provider value={contextValue}>
            {children}
        </DatabaseContext.Provider>
    );
};

export const useDatabase = () => useContext(DatabaseContext);
