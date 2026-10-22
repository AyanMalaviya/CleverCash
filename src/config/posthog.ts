import Constants from 'expo-constants';
import PostHog from 'posthog-react-native';

const extra = Constants.expoConfig?.extra;
const projectToken = extra?.posthogProjectToken as string | undefined;
const host = extra?.posthogHost as string | undefined;
const isPostHogConfigured = Boolean(projectToken && host);

if (!isPostHogConfigured && __DEV__) {
  if (!projectToken) {
    console.error(
      'POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured',
    );
  }

  if (!host) {
    console.error(
      'POSTHOG_HOST variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_HOST is configured',
    );
  }
}

export const posthog: PostHog | undefined = (projectToken && host)
  ? new PostHog(projectToken, {
      host,
      captureAppLifecycleEvents: true, // Automatically captures 'Application Installed' and 'Application Opened'
      enableSessionReplay: false,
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

