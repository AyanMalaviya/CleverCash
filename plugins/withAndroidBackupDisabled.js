const { withAndroidManifest, AndroidConfig } = require('@expo/config-plugins');

const withAndroidBackupDisabled = (config) => {
  return withAndroidManifest(config, (manifestConfig) => {
    const mainApplication = AndroidConfig.Manifest.getMainApplicationOrThrow(
      manifestConfig.modResults
    );
    mainApplication.$['android:allowBackup'] = 'false';
    return manifestConfig;
  });
};

module.exports = withAndroidBackupDisabled;
