module.exports = ({ config }) => {
  const buildEnv =
    process.env.APP_ENV ||
    process.env.EXPO_PUBLIC_APP_ENV ||
    process.env.EAS_BUILD_PROFILE;
  const isDevelopment =
    buildEnv === 'development' ||
    process.argv.some((arg) => arg.toLowerCase().includes('development'));
  const isPreview = buildEnv === 'preview';
  const isProduction = buildEnv === 'production' || buildEnv === 'production-apk';

  const androidPackage = isDevelopment
    ? 'com.ayanmalaviya.CleverCash'
    : config.android?.package || 'com.ayanmalaviya.CleverCash.prod';

  return {
    ...config,
    name: isDevelopment ? 'CleverCash Dev' : config.name || 'CleverCash',
    version: config.version || '1.2.0',
    android: {
      ...config.android,
      package: androidPackage,
      googleServicesFile: './google-services.json',
    },
    ios: {
      ...config.ios,
      bundleIdentifier: androidPackage,
    },
    extra: {
      ...config.extra,
      appEnv: isDevelopment ? 'development' : isPreview ? 'preview' : isProduction ? 'production' : 'production',
      isDevelopment,
      isPreview,
      isProduction,
      posthogProjectToken:
        process.env.POSTHOG_PROJECT_TOKEN || 'phc_tqoLBggS7ZiqEs7efq4dfeVTzFnMZCghXodeLKULkbzJ',
      posthogHost: process.env.POSTHOG_HOST || 'https://us.i.posthog.com',
      geminiProxyUrl: process.env.GEMINI_PROXY_URL || '',
      geminiApiKey: !isProduction ? (process.env.GEMINI_API_KEY || '') : '',
    },
  };
};
