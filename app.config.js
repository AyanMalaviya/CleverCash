module.exports = ({ config }) => {
  const isProduction =
    process.env.APP_ENV === 'production' ||
    process.env.EAS_BUILD_PROFILE === 'production' ||
    process.env.EAS_BUILD_PROFILE === 'production-apk';

  const packageName = isProduction
    ? 'com.ayanmalaviya.CleverCash.prod'
    : 'com.ayanmalaviya.CleverCash';

  return {
    ...config,
    android: {
      ...config.android,
      package: packageName,
      googleServicesFile: './google-services.json',
    },
    extra: {
      ...config.extra,
      posthogProjectToken: process.env.POSTHOG_PROJECT_TOKEN,
      posthogHost: process.env.POSTHOG_HOST,
    },
  };
};
