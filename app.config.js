module.exports = ({ config }) => {
  const isDevelopment =
    process.env.APP_ENV === 'development' ||
    process.env.EAS_BUILD_PROFILE === 'development' ||
    process.argv.some(arg => arg.toLowerCase().includes('development'));

  const isProduction =
    process.env.APP_ENV === 'production' ||
    process.env.EAS_BUILD_PROFILE === 'production' ||
    process.env.EAS_BUILD_PROFILE === 'production-apk';

  const isPreview =
    process.env.APP_ENV === 'preview' ||
    process.env.EAS_BUILD_PROFILE === 'preview';

  // Respect app.json ("package": "com.ayanmalaviya.CleverCash.prod") as the source of truth.
  // Only use development package name if explicitly building a development profile.
  const packageName = isDevelopment
    ? 'com.ayanmalaviya.CleverCash'
    : (config.android?.package || 'com.ayanmalaviya.CleverCash.prod');

  return {
    ...config,
    version: config.version || '1.1.5',
    android: {
      ...config.android,
      package: packageName,
      googleServicesFile: './google-services.json',
    },
    extra: {
      ...config.extra,
      isProduction,
      isPreview,
      isDevelopment,
      appEnv: isProduction ? 'production' : (isPreview ? 'preview' : (isDevelopment ? 'development' : 'production')),
      easBuildProfile: process.env.EAS_BUILD_PROFILE || (isProduction ? 'production' : (isPreview ? 'preview' : 'production')),
      posthogProjectToken: process.env.POSTHOG_PROJECT_TOKEN,
      posthogHost: process.env.POSTHOG_HOST,
    },
  };
};
