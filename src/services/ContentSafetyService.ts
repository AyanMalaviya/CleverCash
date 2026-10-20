// src/services/ContentSafetyService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import filter from 'leo-profanity';

// Initialize leo-profanity with standard English dictionary
filter.loadDictionary('en');

// Extended list of common abusive / vulgar words (including common Hinglish/slang)
const CUSTOM_ABUSIVE_WORDS = [
    'chutiya', 'bhenchod', 'madarchod', 'gand', 'gaand', 'bhosdike',
    'choot', 'randi', 'harami', 'kutta', 'kaminey', 'saala', 'kamina',
    'lodu', 'lauda', 'lund', 'tatte', 'bhosdi', 'mc', 'bc', 'bkl',
    'bhosadike', 'chodu', 'chudai', 'gandu', 'jhaatu', 'jhat'
];

// Add custom abusive words to dictionary
try {
    filter.add(CUSTOM_ABUSIVE_WORDS);
} catch {
    // Ignore if already added
}

const STORAGE_REPORTED_IMAGES_KEY = '@clevercash_reported_images';

export type ReportReason = 
    | 'RESTRICTED_CONTENT'
    | 'OFFENSIVE_NSFW'
    | 'FRAUD_OR_SCAM'
    | 'PRIVACY_VIOLATION'
    | 'OTHER';

export interface ImageReport {
    id: string;
    imageUri: string;
    groupId?: string;
    expenseId?: string;
    reporterUid?: string;
    reporterName?: string;
    reason: ReportReason;
    notes?: string;
    timestamp: number;
}

// In-memory cache of flagged image URIs for instant UI lookups
let reportedImagesCache: Set<string> = new Set();
let isCacheLoaded = false;

/**
 * Clean text by replacing abusive and vulgar words with asterisks (e.g. '****').
 */
export const sanitizeText = (text: string | null | undefined): string => {
    if (!text || typeof text !== 'string') return '';
    try {
        return filter.clean(text);
    } catch {
        return text;
    }
};

/**
 * Check if the given text contains any abusive or vulgar words.
 */
export const containsProfanity = (text: string | null | undefined): boolean => {
    if (!text || typeof text !== 'string') return false;
    try {
        return filter.check(text);
    } catch {
        return false;
    }
};

/**
 * Load flagged images from AsyncStorage into memory cache.
 */
export const loadReportedImagesCache = async (): Promise<void> => {
    try {
        const stored = await AsyncStorage.getItem(STORAGE_REPORTED_IMAGES_KEY);
        if (stored) {
            const list: string[] = JSON.parse(stored);
            reportedImagesCache = new Set(list);
        }
        isCacheLoaded = true;
    } catch {
        reportedImagesCache = new Set();
    }
};

/**
 * Check if a specific image URI has been reported and blocked on this device.
 */
export const isImageReported = (imageUri: string | null | undefined): boolean => {
    if (!imageUri) return false;
    if (!isCacheLoaded) {
        // Trigger background load
        loadReportedImagesCache().catch(() => {});
    }
    return reportedImagesCache.has(imageUri);
};

/**
 * Report a restricted, offensive, or inappropriate image.
 * Flags the image locally (so it's blurred/hidden) and saves the report.
 */
export const reportRestrictedImage = async (report: Omit<ImageReport, 'id' | 'timestamp'>): Promise<void> => {
    const reportId = `rep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const fullReport: ImageReport = {
        ...report,
        id: reportId,
        timestamp: Date.now(),
    };

    // 1. Update local cache
    reportedImagesCache.add(report.imageUri);

    // 2. Persist locally to AsyncStorage
    try {
        const existing = await AsyncStorage.getItem(STORAGE_REPORTED_IMAGES_KEY);
        const list: string[] = existing ? JSON.parse(existing) : [];
        if (!list.includes(report.imageUri)) {
            list.push(report.imageUri);
            await AsyncStorage.setItem(STORAGE_REPORTED_IMAGES_KEY, JSON.stringify(list));
        }

        // Also save detailed report history
        const reportsKey = '@clevercash_image_reports_history';
        const existingReports = await AsyncStorage.getItem(reportsKey);
        const history: ImageReport[] = existingReports ? JSON.parse(existingReports) : [];
        history.unshift(fullReport);
        // Keep last 50 reports
        await AsyncStorage.setItem(reportsKey, JSON.stringify(history.slice(0, 50)));
    } catch (e) {
        console.warn('Failed to save image report locally:', e);
    }

    // 3. Best-effort cloud logging to Firebase Firestore if online
    try {
        // Dynamically import firestore to avoid native dependency issues if not configured
        const firestoreModule = require('@react-native-firebase/firestore');
        const db = firestoreModule.default ? firestoreModule.default() : firestoreModule();
        if (db && db.collection) {
            await db.collection('content_reports').doc(reportId).set({
                ...fullReport,
                status: 'PENDING_REVIEW',
                createdAt: firestoreModule.FieldValue ? firestoreModule.FieldValue.serverTimestamp() : new Date().toISOString(),
            });
        }
    } catch {
        // Firestore may not be available or network offline - safe fallback
    }
};

/**
 * Unblock an image if the user chooses to view it anyway.
 */
export const unflagImage = async (imageUri: string): Promise<void> => {
    reportedImagesCache.delete(imageUri);
    try {
        const existing = await AsyncStorage.getItem(STORAGE_REPORTED_IMAGES_KEY);
        if (existing) {
            const list: string[] = JSON.parse(existing);
            const filtered = list.filter(uri => uri !== imageUri);
            await AsyncStorage.setItem(STORAGE_REPORTED_IMAGES_KEY, JSON.stringify(filtered));
        }
    } catch {
        // Ignore
    }
};

// Initial load
loadReportedImagesCache().catch(() => {});

