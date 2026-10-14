module.exports = ({ config }) => {
  const isProduction =
    process.env.APP_ENV === 'production' ||
    process.env.EAS_BUILD_PROFILE === 'production' ||
    process.env.EAS_BUILD_PROFILE === 'production-apk';

  const isPreview =
    process.env.APP_ENV === 'preview' ||
    process.env.EAS_BUILD_PROFILE === 'preview';

  const packageName = isProduction
    ? 'com.ayanmalaviya.CleverCash.prod'
    : 'com.ayanmalaviya.CleverCash';

  return {
    ...config,
    version: '1.1.1',
    android: {
      ...config.android,
      package: packageName,
      googleServicesFile: './google-services.json',
    },
    extra: {
      ...config.extra,
      isProduction,
      isPreview,
      appEnv: isProduction ? 'production' : (isPreview ? 'preview' : 'development'),
      easBuildProfile: process.env.EAS_BUILD_PROFILE || (isProduction ? 'production' : 'preview'),
      posthogProjectToken: process.env.POSTHOG_PROJECT_TOKEN,
      posthogHost: process.env.POSTHOG_HOST,
    },
  };
};
