// src/services/ThemedAlertService.ts
import { Alert } from 'react-native';

export type ThemedAlertButtonStyle = 'default' | 'cancel' | 'destructive';

export interface ThemedAlertButton {
  text?: string;
  onPress?: () => void | Promise<void>;
  style?: ThemedAlertButtonStyle;
  isPreferred?: boolean;
}

export interface ThemedAlertOptions {
  cancelable?: boolean;
  onDismiss?: () => void;
}

export interface ThemedAlertData {
  id: string;
  title: string;
  message?: string;
  buttons?: ThemedAlertButton[];
  options?: ThemedAlertOptions;
}

type AlertListener = (data: ThemedAlertData | null) => void;

export type AlertInterceptor = (
  title: string,
  message?: string,
  buttons?: ThemedAlertButton[],
  options?: ThemedAlertOptions
) => boolean;

let currentAlert: ThemedAlertData | null = null;
const listeners: Set<AlertListener> = new Set();
let isInitialized = false;
let nativeAlertRef: typeof Alert.alert | null = null;
let alertInterceptor: AlertInterceptor | null = null;

export const setAlertInterceptor = (interceptor: AlertInterceptor | null) => {
  alertInterceptor = interceptor;
};

export const showThemedAlert = (
  title: string,
  message?: string,
  buttons?: ThemedAlertButton[],
  options?: ThemedAlertOptions
) => {
  const alertData: ThemedAlertData = {
    id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    title,
    message,
    buttons: buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }],
    options,
  };

  currentAlert = alertData;

  // If no UI listeners are active (e.g. before initial render), fallback to native alert
  if (listeners.size === 0 && nativeAlertRef) {
    nativeAlertRef(title, message, buttons as any, options);
    return;
  }

  listeners.forEach((listener) => listener(alertData));
};

export const hideThemedAlert = () => {
  currentAlert = null;
  listeners.forEach((listener) => listener(null));
};

export const subscribeToThemedAlerts = (listener: AlertListener) => {
  listeners.add(listener);
  if (currentAlert) {
    listener(currentAlert);
  }
  return () => {
    listeners.delete(listener);
  };
};

/**
 * Intercepts react-native's Alert.alert to render our custom themed modal
 * across every screen, component, and service automatically.
 * Automatically catches raw dev/native errors and formats them into
 * user-friendly modals with direct "Report Bug" functionality.
 */
export const setupThemedAlert = () => {
  if (isInitialized) return () => {};

  nativeAlertRef = Alert.alert.bind(Alert);

  (Alert as any).alert = (
    title: string,
    message?: string,
    buttons?: ThemedAlertButton[],
    options?: ThemedAlertOptions
  ) => {
    // If an external interceptor handles this alert (e.g. ErrorReporterService for dev errors), return early
    if (alertInterceptor && alertInterceptor(title, message, buttons, options)) {
      return;
    }

    showThemedAlert(title, message, buttons, options);
  };

  isInitialized = true;

  return () => {
    if (nativeAlertRef) {
      (Alert as any).alert = nativeAlertRef;
      isInitialized = false;
    }
  };
};
