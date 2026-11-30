module.exports = ({ config }) => {
  return {
    ...config,
    version: config.version || '1.1.9',
    android: {
      ...config.android,
      package: config.android?.package || 'com.ayanmalaviya.CleverCash.prod',
      googleServicesFile: './google-services.json',
    },
    extra: {
      ...config.extra,
      posthogProjectToken: process.env.POSTHOG_PROJECT_TOKEN || 'phc_tqoLBggS7ZiqEs7efq4dfeVTzFnMZCghXodeLKULkbzJ',
      posthogHost: process.env.POSTHOG_HOST || 'https://us.i.posthog.com',
    },
  };
};
