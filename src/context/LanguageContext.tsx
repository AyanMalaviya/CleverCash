// src/context/LanguageContext.tsx
// Provides app-wide i18n via React Context. Persists choice to AsyncStorage.
// Usage: const { t, currentLanguage, setLanguage, languageOptions } = useLanguage();

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import en, { TranslationKeys } from '../i18n/locales/en';
import { SupportedLanguage, SUPPORTED_LANGUAGES, LanguageOption, loadTranslation } from '../i18n';

const LANGUAGE_STORAGE_KEY = '@app_language';

// ── Nested key path helper ──────────────────────────────────────
// Flattens 'dashboard.title' style dot-paths into the correct value
type NestedKeyOf<T, Prefix extends string = ''> = T extends string
  ? Prefix
  : {
      [K in keyof T & string]: NestedKeyOf<T[K], Prefix extends '' ? K : `${Prefix}.${K}`>;
    }[keyof T & string];

export type TranslationKey = NestedKeyOf<TranslationKeys>;

function findNestedValue(obj: any, path: string): string | undefined {
  const parts = path.split('.');
  let current = obj;
  for (const part of parts) {
    if (current === undefined || current === null) return undefined;
    current = current[part];
  }
  return typeof current === 'string' ? current : undefined;
}

function getNestedValue(obj: any, path: string): string {
  return findNestedValue(obj, path) ?? findNestedValue(en, path) ?? path;
}

// ── Interpolation helper ────────────────────────────────────────
// Replaces {{key}} placeholders with provided values
function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = params[key];
    return value !== undefined ? String(value) : `{{${key}}}`;
  });
}

// ── Context Types ───────────────────────────────────────────────
interface LanguageContextType {
  /** Current language code */
  currentLanguage: SupportedLanguage;
  /** Translate a dot-path key, e.g. t('dashboard.title') */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** Switch language (persists to AsyncStorage) */
  setLanguage: (lang: SupportedLanguage) => Promise<void>;
  /** Available languages for the picker */
  languageOptions: LanguageOption[];
  /** Whether translations are still loading */
  isLoading: boolean;
}

const LanguageContext = createContext<LanguageContextType>({
  currentLanguage: 'en',
  t: (key) => key,
  setLanguage: async () => {},
  languageOptions: SUPPORTED_LANGUAGES,
  isLoading: false,
});

// ── Provider ────────────────────────────────────────────────────
export const LanguageProvider = ({ children }: { children: ReactNode }) => {
  const [currentLanguage, setCurrentLanguage] = useState<SupportedLanguage>('en');
  const [translations, setTranslations] = useState<TranslationKeys>(en);
  const [isLoading, setIsLoading] = useState(false);

  // Load persisted language on mount
  useEffect(() => {
    let isActive = true;
    const loadPersistedLanguage = async () => {
      try {
        const saved = await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY);
        if (!isActive) return;
        if (saved && (saved === 'en' || saved === 'hi' || saved === 'gu')) {
          setCurrentLanguage(saved);
          if (saved !== 'en') {
            setIsLoading(true);
            const loaded = await loadTranslation(saved);
            if (isActive) setTranslations(loaded);
          }
        }
      } catch (e) {
        console.error('Failed to load language preference', e);
      } finally {
        if (isActive) setIsLoading(false);
      }
    };
    loadPersistedLanguage();
    return () => {
      isActive = false;
    };
  }, []);

  const setLanguage = useCallback(async (lang: SupportedLanguage) => {
    try {
      setIsLoading(true);
      const loaded = await loadTranslation(lang);
      setTranslations(loaded);
      setCurrentLanguage(lang);
      await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch (e) {
      console.error('Failed to set language', e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>): string => {
      const raw = getNestedValue(translations, key);
      return interpolate(raw, params);
    },
    [translations]
  );

  const value = useMemo(
    () => ({
      currentLanguage,
      t,
      setLanguage,
      languageOptions: SUPPORTED_LANGUAGES,
      isLoading,
    }),
    [currentLanguage, t, setLanguage, isLoading]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export const useLanguage = () => useContext(LanguageContext);

