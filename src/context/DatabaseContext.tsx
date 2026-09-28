// src/context/DatabaseContext.tsx
import React, { createContext, useContext, useEffect, useState } from 'react';
import { initializeDatabase } from '../database/db';
import { processScheduledPayments, setupDefaultCategories } from '../database/services'; // FIXED IMPORT
import { posthogLog } from '../config/posthogLogs';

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
                posthogLog.info('local_database_initialized', {
                    operation: 'database_initialization',
                    status: 'success',
                });
                setIsDbReady(true);
            } catch (e) {
                posthogLog.error('local_database_initialization_failed', {
                    operation: 'database_initialization',
                    status: 'failed',
                    error_type: e instanceof Error ? e.name : 'unknown',
                });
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