const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * Expo Config Plugin to automatically configure signing with your EAS Keystore
 * for BOTH Debug (Dev Client) and Release builds when building locally.
 *
 * Reads keystore credentials from `keystore.properties` located in project root:
 *   storeFile=release.keystore
 *   storePassword=******
 *   keyAlias=******
 *   keyPassword=******
 */
const withReleaseSigning = (config) => {
  return withAppBuildGradle(config, (modConfig) => {
    let buildGradle = modConfig.modResults.contents;

    if (!buildGradle.includes('keystorePropertiesFile')) {
      const targetSigning = `    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }`;

      const replacementSigning = `    signingConfigs {
        debug {
            def keystorePropertiesFile = rootProject.file("../keystore.properties")
            if (keystorePropertiesFile.exists()) {
                def keystoreProperties = new Properties()
                keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
                def ksPath = keystoreProperties['storeFile']
                def ksFile = rootProject.file("../" + ksPath)
                if (!ksFile.exists()) {
                    ksFile = rootProject.file(ksPath)
                }
                storeFile ksFile
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            } else {
                storeFile file('debug.keystore')
                storePassword 'android'
                keyAlias 'androiddebugkey'
                keyPassword 'android'
            }
        }
        release {
            def keystorePropertiesFile = rootProject.file("../keystore.properties")
            if (keystorePropertiesFile.exists()) {
                def keystoreProperties = new Properties()
                keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
                def ksPath = keystoreProperties['storeFile']
                def ksFile = rootProject.file("../" + ksPath)
                if (!ksFile.exists()) {
                    ksFile = rootProject.file(ksPath)
                }
                storeFile ksFile
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            }
        }
    }`;

      const normalizedBuildGradle = buildGradle.replace(/\r\n/g, '\n');
      if (normalizedBuildGradle.includes(targetSigning)) {
        buildGradle = normalizedBuildGradle.replace(targetSigning, replacementSigning);
      }

      const targetReleaseSigning = `        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug`;

      const replacementReleaseSigning = `        release {
            def keystorePropertiesFile = rootProject.file("../keystore.properties")
            if (keystorePropertiesFile.exists()) {
                signingConfig signingConfigs.release
            } else {
                signingConfig signingConfigs.debug
            }`;

      if (buildGradle.includes(targetReleaseSigning)) {
        buildGradle = buildGradle.replace(targetReleaseSigning, replacementReleaseSigning);
      }
    }

    modConfig.modResults.contents = buildGradle;
    return modConfig;
  });
};

module.exports = withReleaseSigning;
