import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeUpiLaunchResult {
  launched: boolean;
  resultCode: number;
  status: 'SUCCESS' | 'FAILURE' | 'SUBMITTED' | 'CANCELLED' | 'OK' | 'APP_NOT_FOUND' | 'NO_ACTIVITY' | 'ERROR' | 'SUPERSEDED' | string;
  response?: string | null;
  error?: string;
}

interface CleverCashUpiLauncherInterface {
  isPackageInstalled(packageName: string): boolean;
  openApplication(packageName: string): boolean;
  launchUpiIntent(upiUrl: string, packageName?: string | null): Promise<NativeUpiLaunchResult>;
}

const NativeUpiLauncher =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<CleverCashUpiLauncherInterface>('CleverCashUpiLauncher')
    : null;

export const isNativeUpiLauncherAvailable = (): boolean => NativeUpiLauncher !== null;

export const isUpiPackageInstalled = (packageName: string): boolean => {
  if (!NativeUpiLauncher || !packageName) return false;
  try {
    return NativeUpiLauncher.isPackageInstalled(packageName);
  } catch {
    return false;
  }
};

export const openNativeApplication = (packageName: string): boolean => {
  if (!NativeUpiLauncher || !packageName) return false;
  try {
    return NativeUpiLauncher.openApplication(packageName);
  } catch {
    return false;
  }
};

export const launchNativeUpiIntent = async (
  upiUrl: string,
  packageName?: string | null
): Promise<NativeUpiLaunchResult | null> => {
  if (!NativeUpiLauncher) return null;
  try {
    return await NativeUpiLauncher.launchUpiIntent(upiUrl, packageName ?? null);
  } catch (e: any) {
    return {
      launched: false,
      resultCode: 0,
      status: 'ERROR',
      response: null,
      error: e?.message || 'Native UPI launch error',
    };
  }
};
