// src/context/CurrencyContext.tsx
import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode, useCallback } from 'react';
import {
    CurrencyConfig,
    CurrencyInfo,
    NumberFormatSystem,
    DecimalFormat,
    SymbolPlacement,
    FormatOptions,
    DEFAULT_CURRENCY_CONFIG,
    SUPPORTED_CURRENCIES,
    getCurrencyInfo,
    loadStoredCurrencyConfig,
    saveCurrencyConfig,
    formatCurrencyAmount,
    formatCompactCurrency,
    formatNumberPart,
    setCachedCurrencyConfig,
} from '../services/CurrencyService';

interface CurrencyContextType {
    currency: CurrencyInfo;
    currencyCode: string;
    currencySymbol: string;
    numberFormat: NumberFormatSystem;
    decimalFormat: DecimalFormat;
    symbolPlacement: SymbolPlacement;
    config: CurrencyConfig;
    supportedCurrencies: CurrencyInfo[];
    formatAmount: (amount: number, options?: FormatOptions) => string;
    formatCurrency: (amount: number, options?: FormatOptions) => string;
    formatCompact: (amount: number, options?: FormatOptions) => string;
    formatNumber: (amount: number, forcedDecimals?: number) => string;
    setCurrencyCode: (code: string) => Promise<void>;
    setNumberFormat: (format: NumberFormatSystem) => Promise<void>;
    setDecimalFormat: (format: DecimalFormat) => Promise<void>;
    setSymbolPlacement: (placement: SymbolPlacement) => Promise<void>;
    updateConfig: (partial: Partial<CurrencyConfig>) => Promise<void>;
}

const CurrencyContext = createContext<CurrencyContextType>({
    currency: SUPPORTED_CURRENCIES[0],
    currencyCode: DEFAULT_CURRENCY_CONFIG.currencyCode,
    currencySymbol: SUPPORTED_CURRENCIES[0].symbol,
    numberFormat: DEFAULT_CURRENCY_CONFIG.numberFormat,
    decimalFormat: DEFAULT_CURRENCY_CONFIG.decimalFormat,
    symbolPlacement: DEFAULT_CURRENCY_CONFIG.symbolPlacement,
    config: DEFAULT_CURRENCY_CONFIG,
    supportedCurrencies: SUPPORTED_CURRENCIES,
    formatAmount: (amount) => formatCurrencyAmount(amount),
    formatCurrency: (amount) => formatCurrencyAmount(amount),
    formatCompact: (amount) => formatCompactCurrency(amount),
    formatNumber: (amount) => formatNumberPart(amount, 'INDIAN', 'AUTO'),
    setCurrencyCode: async () => {},
    setNumberFormat: async () => {},
    setDecimalFormat: async () => {},
    setSymbolPlacement: async () => {},
    updateConfig: async () => {},
});

export const CurrencyProvider = ({ children }: { children: ReactNode }) => {
    const [config, setConfig] = useState<CurrencyConfig>(DEFAULT_CURRENCY_CONFIG);
    const [isLoaded, setIsLoaded] = useState(false);

    useEffect(() => {
        loadStoredCurrencyConfig().then((loaded) => {
            setConfig(loaded);
            setIsLoaded(true);
        });
    }, []);

    const currency = useMemo(() => getCurrencyInfo(config.currencyCode), [config.currencyCode]);

    const updateConfig = useCallback(async (partial: Partial<CurrencyConfig>) => {
        setConfig((prev) => {
            const next = { ...prev, ...partial };
            setCachedCurrencyConfig(next);
            saveCurrencyConfig(next);
            return next;
        });
    }, []);

    const setCurrencyCode = useCallback(async (code: string) => {
        const info = getCurrencyInfo(code);
        // Automatically adopt the currency's default format and placement if changing currency
        await updateConfig({
            currencyCode: info.code,
            numberFormat: info.defaultNumberFormat,
            symbolPlacement: info.defaultPlacement,
        });
    }, [updateConfig]);

    const setNumberFormat = useCallback(async (format: NumberFormatSystem) => {
        await updateConfig({ numberFormat: format });
    }, [updateConfig]);

    const setDecimalFormat = useCallback(async (format: DecimalFormat) => {
        await updateConfig({ decimalFormat: format });
    }, [updateConfig]);

    const setSymbolPlacement = useCallback(async (placement: SymbolPlacement) => {
        await updateConfig({ symbolPlacement: placement });
    }, [updateConfig]);

    const formatAmount = useCallback((amount: number, options?: FormatOptions) => {
        return formatCurrencyAmount(amount, {
            currencyCode: config.currencyCode,
            numberFormat: config.numberFormat,
            decimalFormat: config.decimalFormat,
            symbolPlacement: config.symbolPlacement,
            ...options,
        });
    }, [config]);

    const formatCompact = useCallback((amount: number, options?: FormatOptions) => {
        return formatCompactCurrency(amount, {
            currencyCode: config.currencyCode,
            numberFormat: config.numberFormat,
            decimalFormat: config.decimalFormat,
            symbolPlacement: config.symbolPlacement,
            ...options,
        });
    }, [config]);

    const formatNumber = useCallback((amount: number, forcedDecimals?: number) => {
        return formatNumberPart(amount, config.numberFormat, config.decimalFormat, forcedDecimals);
    }, [config.numberFormat, config.decimalFormat]);

    const value = useMemo<CurrencyContextType>(() => ({
        currency,
        currencyCode: config.currencyCode,
        currencySymbol: currency.symbol,
        numberFormat: config.numberFormat,
        decimalFormat: config.decimalFormat,
        symbolPlacement: config.symbolPlacement,
        config,
        supportedCurrencies: SUPPORTED_CURRENCIES,
        formatAmount,
        formatCurrency: formatAmount,
        formatCompact,
        formatNumber,
        setCurrencyCode,
        setNumberFormat,
        setDecimalFormat,
        setSymbolPlacement,
        updateConfig,
    }), [
        currency,
        config,
        formatAmount,
        formatCompact,
        formatNumber,
        setCurrencyCode,
        setNumberFormat,
        setDecimalFormat,
        setSymbolPlacement,
        updateConfig,
    ]);

    return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
};

export const useCurrency = () => useContext(CurrencyContext);

