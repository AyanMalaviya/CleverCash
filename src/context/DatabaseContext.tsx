// src/context/DatabaseContext.tsx
import React, { createContext, useContext, useEffect, useState } from 'react';
import { initializeDatabase } from '../database/db';
import { processRecurringTransactions, setupDefaultCategories } from '../database/services';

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
                await setupDefaultCategories(); // Forces the default categories to inject if table is empty
                await processRecurringTransactions();
                setIsDbReady(true);
            } catch (e) {
                setError(e instanceof Error ? e : new Error('Failed to initialize local database'));
            }
        };
        setupDatabase();
    }, []);

    return (
        <DatabaseContext.Provider value={{ isDbReady, error }}>
            {children}
        </DatabaseContext.Provider>
    );
};

export const useDatabase = () => useContext(DatabaseContext);