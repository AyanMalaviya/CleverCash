// src/database/defaultCategories.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { openDatabase } from './db';
import { Category } from '../types/database';

export const DEFAULT_CATEGORIES = [
    { name: 'Income & Allowance', icon: 'cash-multiple', color: '#4caf50' },
    { name: 'Investments', icon: 'trending-up', color: '#037507' },
    { name: 'Food', icon: 'silverware-fork-knife', color: '#ff5722' },
    { name: 'Groceries', icon: 'cart-outline', color: '#ff9800' },
    { name: 'Transport', icon: 'train-car', color: '#2196f3' },
    { name: 'Utilities', icon: 'lightning-bolt', color: '#9c27b0' },
    { name: 'Shopping', icon: 'shopping-outline', color: '#e91e63' },
    { name: 'Personal Care & Lifestyle', icon: 'spa', color: '#ec4899' },
    { name: 'Education & Learning', icon: 'school', color: '#0284c7' },
    { name: 'Fitness & Wellness', icon: 'dumbbell', color: '#059669' },
    { name: 'Home & Rent', icon: 'home-outline', color: '#6366f1' },
    { name: 'Gifts & Donations', icon: 'gift-outline', color: '#8b5cf6' },
    { name: 'Entertainment', icon: 'movie-open-outline', color: '#673ab7' },
    { name: 'Health', icon: 'medical-bag', color: '#d32f2f' },
    { name: 'Miscellaneous', icon: 'dots-horizontal-circle-outline', color: '#9e9e9e' }
];

export const setupDefaultCategories = async (): Promise<void> => {
    try {
        const db = await openDatabase();
        const existing = await db.getAllAsync<Category>('SELECT * FROM categories ORDER BY name ASC');
        const existingNames = new Set(existing.map(c => c.name.toLowerCase()));

        if (existing.length === 0) {
            for (const cat of DEFAULT_CATEGORIES) {
                await db.runAsync(
                    'INSERT INTO categories (name, icon, color) VALUES (?, ?, ?)',
                    [cat.name, cat.icon, cat.color]
                );
            }
            await AsyncStorage.setItem('@predefined_categories_v2_initialized', 'true');
        } else {
            const hasV2Seeded = await AsyncStorage.getItem('@predefined_categories_v2_initialized');
            if (!hasV2Seeded) {
                const newCategories = [
                    { name: 'Personal Care & Lifestyle', icon: 'spa', color: '#ec4899' },
                    { name: 'Education & Learning', icon: 'school', color: '#0284c7' },
                    { name: 'Fitness & Wellness', icon: 'dumbbell', color: '#059669' },
                    { name: 'Home & Rent', icon: 'home-outline', color: '#6366f1' },
                    { name: 'Gifts & Donations', icon: 'gift-outline', color: '#8b5cf6' }
                ];
                for (const cat of newCategories) {
                    if (!existingNames.has(cat.name.toLowerCase())) {
                        try {
                            await db.runAsync(
                                'INSERT INTO categories (name, icon, color) VALUES (?, ?, ?)',
                                [cat.name, cat.icon, cat.color]
                            );
                        } catch {
                            // Ignore if unique constraint
                        }
                    }
                }
                await AsyncStorage.setItem('@predefined_categories_v2_initialized', 'true');
            }
        }
    } catch (err) {
        console.warn('Error setting up default categories:', err);
    }
};

