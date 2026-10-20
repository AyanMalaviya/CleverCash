// src/i18n/index.ts
// Central i18n barrel — exports translations + supported languages list

import en, { TranslationKeys } from './locales/en';

export type { TranslationKeys };
export type SupportedLanguage = 'en' | 'hi' | 'gu';

export interface LanguageOption {
  code: SupportedLanguage;
  name: string;        // English name
  nativeName: string;  // Self-name in script
  flag: string;        // Emoji flag for visual indicator
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en', name: 'English',  nativeName: 'English',  flag: '🇬🇧' },
  { code: 'hi', name: 'Hindi',    nativeName: 'हिन्दी',     flag: '🇮🇳' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી',   flag: '🇮🇳' },
];

// Lazy-load translations to avoid bundling all locales eagerly
const translationLoaders: Record<SupportedLanguage, () => Promise<TranslationKeys>> = {
  en: async () => en,
  hi: async () => (await import('./locales/hi')).default,
  gu: async () => (await import('./locales/gu')).default,
};

export async function loadTranslation(lang: SupportedLanguage): Promise<TranslationKeys> {
  const loader = translationLoaders[lang];
  if (!loader) return en;
  try {
    return await loader();
  } catch (e) {
    console.warn(`Failed to load ${lang} translations, falling back to English`, e);
    return en;
  }
}

export { en };
export default en;

