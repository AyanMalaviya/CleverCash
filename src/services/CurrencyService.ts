// src/services/CurrencyService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';

export type NumberFormatSystem = 'INDIAN' | 'INTERNATIONAL';
export type DecimalFormat = 'TWO_DECIMALS' | 'AUTO' | 'NO_DECIMALS';
export type SymbolPlacement = 'PREFIX' | 'PREFIX_SPACE' | 'SUFFIX';

export interface CurrencyInfo {
    code: string;
    symbol: string;
    name: string;
    nativeName?: string;
    defaultPlacement: SymbolPlacement;
    defaultNumberFormat: NumberFormatSystem;
    flag: string; // Emoji flag or country representation
}

export interface CurrencyConfig {
    currencyCode: string;
    numberFormat: NumberFormatSystem;
    decimalFormat: DecimalFormat;
    symbolPlacement: SymbolPlacement;
}

export const SUPPORTED_CURRENCIES: CurrencyInfo[] = [
    { code: 'INR', symbol: '₹', name: 'Indian Rupee', nativeName: 'भारतीय रुपया', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INDIAN', flag: '🇮🇳' },
    { code: 'USD', symbol: '$', name: 'US Dollar', nativeName: 'US Dollar', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇺🇸' },
    { code: 'EUR', symbol: '€', name: 'Euro', nativeName: 'Euro', defaultPlacement: 'SUFFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇪🇺' },
    { code: 'GBP', symbol: '£', name: 'British Pound', nativeName: 'Pound Sterling', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇬🇧' },
    { code: 'JPY', symbol: '¥', name: 'Japanese Yen', nativeName: '日本円', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇯🇵' },
    { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', nativeName: 'Canadian Dollar', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇨🇦' },
    { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', nativeName: 'Australian Dollar', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇦🇺' },
    { code: 'AED', symbol: 'د.إ', name: 'UAE Dirham', nativeName: 'درهم إماراتي', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇦🇪' },
    { code: 'SAR', symbol: '﷼', name: 'Saudi Riyal', nativeName: 'ريال سعودي', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇸🇦' },
    { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', nativeName: 'Singapore Dollar', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇸🇬' },
    { code: 'CNY', symbol: '¥', name: 'Chinese Yuan', nativeName: '人民币', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇨🇳' },
    { code: 'CHF', symbol: 'CHF', name: 'Swiss Franc', nativeName: 'Schweizer Franken', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇨🇭' },
    { code: 'BRL', symbol: 'R$', name: 'Brazilian Real', nativeName: 'Real brasileiro', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇧🇷' },
    { code: 'RUB', symbol: '₽', name: 'Russian Ruble', nativeName: 'Российский рубль', defaultPlacement: 'SUFFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇷🇺' },
    { code: 'KRW', symbol: '₩', name: 'South Korean Won', nativeName: '대한민국 원', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇰🇷' },
    { code: 'IDR', symbol: 'Rp', name: 'Indonesian Rupiah', nativeName: 'Rupiah Indonesia', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇮🇩' },
    { code: 'MYR', symbol: 'RM', name: 'Malaysian Ringgit', nativeName: 'Ringgit Malaysia', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇲🇾' },
    { code: 'PHP', symbol: '₱', name: 'Philippine Peso', nativeName: 'Piso ng Pilipinas', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇵🇭' },
    { code: 'THB', symbol: '฿', name: 'Thai Baht', nativeName: 'บาทไทย', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇹🇭' },
    { code: 'ZAR', symbol: 'R', name: 'South African Rand', nativeName: 'Rand', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇿🇦' },
    { code: 'BDT', symbol: '৳', name: 'Bangladeshi Taka', nativeName: 'বাংলাদেশী টাকা', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INDIAN', flag: '🇧🇩' },
    { code: 'PKR', symbol: '₨', name: 'Pakistani Rupee', nativeName: 'پاکستانی روپیہ', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INDIAN', flag: '🇵🇰' },
    { code: 'NPR', symbol: 'रू', name: 'Nepalese Rupee', nativeName: 'नेपाली रुपैयाँ', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INDIAN', flag: '🇳🇵' },
    { code: 'LKR', symbol: 'Rs', name: 'Sri Lankan Rupee', nativeName: 'ශ්‍රී ලංකා රුපියල්', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INDIAN', flag: '🇱🇰' },
    { code: 'KWD', symbol: 'KD', name: 'Kuwaiti Dinar', nativeName: 'دينار كويتي', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇰🇼' },
    { code: 'QAR', symbol: 'QR', name: 'Qatari Riyal', nativeName: 'ريال قطري', defaultPlacement: 'PREFIX_SPACE', defaultNumberFormat: 'INTERNATIONAL', flag: '🇶🇦' },
    { code: 'NZD', symbol: 'NZ$', name: 'New Zealand Dollar', nativeName: 'New Zealand Dollar', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇳🇿' },
    { code: 'TRY', symbol: '₺', name: 'Turkish Lira', nativeName: 'Türk Lirası', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇹🇷' },
    { code: 'MXN', symbol: 'Mex$', name: 'Mexican Peso', nativeName: 'Peso Mexicano', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇲🇽' },
    { code: 'NGN', symbol: '₦', name: 'Nigerian Naira', nativeName: 'Nigerian Naira', defaultPlacement: 'PREFIX', defaultNumberFormat: 'INTERNATIONAL', flag: '🇳🇬' },
];

export const STORAGE_KEYS = {
    CURRENCY_CODE: '@app_currency_code',
    NUMBER_FORMAT: '@app_number_format',
    DECIMAL_FORMAT: '@app_decimal_format',
    SYMBOL_PLACEMENT: '@app_symbol_placement',
};

export const DEFAULT_CURRENCY_CONFIG: CurrencyConfig = {
    currencyCode: 'INR',
    numberFormat: 'INDIAN',
    decimalFormat: 'AUTO',
    symbolPlacement: 'PREFIX',
};

// Global in-memory cache for synchronous access across the app
let cachedConfig: CurrencyConfig = { ...DEFAULT_CURRENCY_CONFIG };

export const getCurrencyInfo = (code: string): CurrencyInfo => {
    const found = SUPPORTED_CURRENCIES.find(c => c.code.toUpperCase() === code?.toUpperCase());
    return found || SUPPORTED_CURRENCIES[0];
};

export const getActiveCurrencyConfig = (): CurrencyConfig => ({ ...cachedConfig });

export const setCachedCurrencyConfig = (config: Partial<CurrencyConfig>) => {
    cachedConfig = {
        ...cachedConfig,
        ...config,
    };
};

export const loadStoredCurrencyConfig = async (): Promise<CurrencyConfig> => {
    try {
        const [code, numFormat, decFormat, symPlacement] = await Promise.all([
            AsyncStorage.getItem(STORAGE_KEYS.CURRENCY_CODE),
            AsyncStorage.getItem(STORAGE_KEYS.NUMBER_FORMAT),
            AsyncStorage.getItem(STORAGE_KEYS.DECIMAL_FORMAT),
            AsyncStorage.getItem(STORAGE_KEYS.SYMBOL_PLACEMENT),
        ]);

        const curInfo = getCurrencyInfo(code || 'INR');
        const config: CurrencyConfig = {
            currencyCode: curInfo.code,
            numberFormat: (numFormat as NumberFormatSystem) || curInfo.defaultNumberFormat,
            decimalFormat: (decFormat as DecimalFormat) || 'AUTO',
            symbolPlacement: (symPlacement as SymbolPlacement) || curInfo.defaultPlacement,
        };

        cachedConfig = config;
        return config;
    } catch (e) {
        console.warn('Failed to load currency config:', e);
        return { ...DEFAULT_CURRENCY_CONFIG };
    }
};

export const saveCurrencyConfig = async (config: CurrencyConfig): Promise<void> => {
    try {
        cachedConfig = { ...config };
        await Promise.all([
            AsyncStorage.setItem(STORAGE_KEYS.CURRENCY_CODE, config.currencyCode),
            AsyncStorage.setItem(STORAGE_KEYS.NUMBER_FORMAT, config.numberFormat),
            AsyncStorage.setItem(STORAGE_KEYS.DECIMAL_FORMAT, config.decimalFormat),
            AsyncStorage.setItem(STORAGE_KEYS.SYMBOL_PLACEMENT, config.symbolPlacement),
        ]);
    } catch (e) {
        console.error('Failed to save currency config:', e);
    }
};

export interface FormatOptions {
    hideSymbol?: boolean;
    forcedDecimals?: number;
    currencyCode?: string;
    numberFormat?: NumberFormatSystem;
    decimalFormat?: DecimalFormat;
    symbolPlacement?: SymbolPlacement;
    prefixSign?: boolean; // if true, prepends + for positive numbers
}

/**
 * Format the numerical part of the amount using specified numbering and decimal system.
 */
export function formatNumberPart(
    amount: number,
    numberFormat: NumberFormatSystem = cachedConfig.numberFormat,
    decimalFormat: DecimalFormat = cachedConfig.decimalFormat,
    forcedDecimals?: number
): string {
    const safeAmount = isNaN(amount) ? 0 : amount;
    const abs = Math.abs(safeAmount);

    let numDecimals = 0;
    if (typeof forcedDecimals === 'number') {
        numDecimals = forcedDecimals;
    } else if (decimalFormat === 'TWO_DECIMALS') {
        numDecimals = 2;
    } else if (decimalFormat === 'AUTO') {
        numDecimals = abs % 1 !== 0 ? 2 : 0;
    } else {
        numDecimals = 0;
    }

    const fixedStr = abs.toFixed(numDecimals);
    const [intPart, decPart] = fixedStr.split('.');

    let formattedInt = '';
    if (numberFormat === 'INDIAN') {
        if (intPart.length <= 3) {
            formattedInt = intPart;
        } else {
            const last3 = intPart.substring(intPart.length - 3);
            const remaining = intPart.substring(0, intPart.length - 3);
            const grouped = remaining.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
            formattedInt = `${grouped},${last3}`;
        }
    } else {
        formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    return decPart !== undefined && numDecimals > 0 ? `${formattedInt}.${decPart}` : formattedInt;
}

/**
 * Format a full currency string with appropriate symbol, sign, and placement.
 */
export function formatCurrencyAmount(amount: number, options?: FormatOptions): string {
    const safeAmount = isNaN(amount) ? 0 : amount;
    const isNegative = safeAmount < 0;

    const code = options?.currencyCode || cachedConfig.currencyCode;
    const info = getCurrencyInfo(code);
    const symbol = info.symbol;

    const numFormat = options?.numberFormat || cachedConfig.numberFormat;
    const decFormat = options?.decimalFormat || cachedConfig.decimalFormat;
    const placement = options?.symbolPlacement || cachedConfig.symbolPlacement;

    const numPart = formatNumberPart(safeAmount, numFormat, decFormat, options?.forcedDecimals);

    if (options?.hideSymbol) {
        const sign = isNegative ? '-' : options?.prefixSign && safeAmount > 0 ? '+' : '';
        return `${sign}${numPart}`;
    }

    const sign = isNegative ? '-' : options?.prefixSign && safeAmount > 0 ? '+' : '';

    if (placement === 'SUFFIX') {
        return `${sign}${numPart} ${symbol}`;
    } else if (placement === 'PREFIX_SPACE') {
        return `${sign}${symbol} ${numPart}`;
    } else {
        // PREFIX (default)
        return `${sign}${symbol}${numPart}`;
    }
}

/**
 * Compact formatting for charts or small badges (e.g. 1.2k, 5.4L, 2.1M).
 */
export function formatCompactCurrency(amount: number, options?: FormatOptions): string {
    const safeAmount = isNaN(amount) ? 0 : amount;
    const abs = Math.abs(safeAmount);
    const isNegative = safeAmount < 0;

    const code = options?.currencyCode || cachedConfig.currencyCode;
    const info = getCurrencyInfo(code);
    const symbol = options?.hideSymbol ? '' : info.symbol;
    const numFormat = options?.numberFormat || cachedConfig.numberFormat;
    const sign = isNegative ? '-' : '';

    let formatted = '';
    if (numFormat === 'INDIAN') {
        if (abs >= 10000000) {
            formatted = `${(abs / 10000000).toFixed(1)}Cr`;
        } else if (abs >= 100000) {
            formatted = `${(abs / 100000).toFixed(1)}L`;
        } else if (abs >= 1000) {
            formatted = `${(abs / 1000).toFixed(1)}k`;
        } else {
            formatted = abs.toFixed(0);
        }
    } else {
        if (abs >= 1000000000) {
            formatted = `${(abs / 1000000000).toFixed(1)}B`;
        } else if (abs >= 1000000) {
            formatted = `${(abs / 1000000).toFixed(1)}M`;
        } else if (abs >= 1000) {
            formatted = `${(abs / 1000).toFixed(1)}k`;
        } else {
            formatted = abs.toFixed(0);
        }
    }

    if (!symbol) return `${sign}${formatted}`;

    const placement = options?.symbolPlacement || cachedConfig.symbolPlacement;
    if (placement === 'SUFFIX') {
        return `${sign}${formatted} ${symbol}`;
    } else if (placement === 'PREFIX_SPACE') {
        return `${sign}${symbol} ${formatted}`;
    } else {
        return `${sign}${symbol}${formatted}`;
    }
}

