import Constants from 'expo-constants';
import { LogBox } from 'react-native';
import PostHog from 'posthog-react-native';

// Suppress transient offline / network flush errors from PostHog in LogBox
LogBox.ignoreLogs([
  'Error while flushing PostHog',
  'PostHogFetchNetworkError',
]);

// Intercept console.error to filter out PostHog background flush network failures.
// PostHog automatically queues events locally and will flush when connectivity returns;
// logging this as an unhandled console.error triggers loud redboxes/Metro ERROR messages.
if (typeof console !== 'undefined' && console.error) {
  const originalConsoleError = console.error.bind(console);
  console.error = (...args: any[]) => {
    const firstArg = args[0];
    const isPostHogFlushError =
      (typeof firstArg === 'string' && (
        firstArg.includes('Error while flushing PostHog') ||
        firstArg.includes('PostHogFetchNetworkError')
      )) ||
      args.some(
        arg =>
          arg?.name === 'PostHogFetchNetworkError' ||
          (typeof arg?.message === 'string' && arg.message.includes('Network error while fetching PostHog')) ||
          String(arg).includes('PostHogFetchNetworkError')
      );

    if (isPostHogFlushError) {
      // Offline / network failure during background telemetry flush is expected in offline-first apps.
      // Events stay safely cached in local storage until online.
      return;
    }
    originalConsoleError(...args);
  };
}

const extra = Constants.expoConfig?.extra;
const projectToken = extra?.posthogProjectToken as string | undefined;
const host = extra?.posthogHost as string | undefined;
const isPostHogConfigured = Boolean(projectToken && host);

if (!isPostHogConfigured && __DEV__) {
  if (!projectToken) {
    console.warn(
      '[PostHog] POSTHOG_PROJECT_TOKEN is not configured; analytics events will be queued locally.',
    );
  }

  if (!host) {
    console.warn(
      '[PostHog] POSTHOG_HOST is not configured; analytics events will be queued locally.',
    );
  }
}

export const posthog: PostHog | undefined = (projectToken && host)
  ? new PostHog(projectToken, {
      host,
      captureAppLifecycleEvents: true, // Automatically captures 'Application Installed' and 'Application Opened'
      enableSessionReplay: false,
      flushInterval: 30000, // 30s flush interval to reduce network polling
      flushAt: 20,
      fetchRetryCount: 1, // Single retry to prevent repetitive network spam when offline
    })
  : undefined;

/**
 * Identifies a unique signed-in user on PostHog and attaches person properties.
 * Distinct ID will be user's unique Firebase / Google UID.
 */
export const identifyPostHogUser = (user: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
}) => {
  if (!posthog || !user?.uid) return;

  try {
    const userProperties: Record<string, string | number | boolean> = {
      auth_provider: 'google',
      app_version: Constants.expoConfig?.version || 'unknown',
    };

    if (user.email) {
      userProperties.$email = user.email;
      userProperties.email = user.email;
    }
    if (user.displayName) {
      userProperties.$name = user.displayName;
      userProperties.name = user.displayName;
    }
    if (user.photoURL) {
      userProperties.has_photo = true;
    }

    posthog.identify(user.uid, userProperties);
  } catch (err) {
    console.warn('[PostHog] Failed to identify user:', err);
  }
};

/**
 * Resets PostHog distinct ID when a user signs out, preventing merged sessions.
 */
export const resetPostHogUser = () => {
  if (!posthog) return;
  try {
    posthog.reset();
  } catch (err) {
    console.warn('[PostHog] Failed to reset user:', err);
  }
};
