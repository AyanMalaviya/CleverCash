const { withAppBuildGradle, withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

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
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const proguardPath = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        let content = fs.readFileSync(proguardPath, 'utf8');
        if (!content.includes('com.rnllama')) {
          content += '\n\n# llama.rn Keep Rules\n-keep class com.rnllama.** { *; }\n-keepclassmembers class com.rnllama.** { *; }\n-dontwarn com.rnllama.**\n';
          fs.writeFileSync(proguardPath, content, 'utf8');
        }
      }
      return modConfig;
    },
  ]);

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
                v1SigningEnabled true
                v2SigningEnabled true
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
                v1SigningEnabled true
                v2SigningEnabled true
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
            signingConfig signingConfigs.release`;

      if (buildGradle.includes(targetReleaseSigning)) {
        buildGradle = buildGradle.replace(targetReleaseSigning, replacementReleaseSigning);
      }
    }

    modConfig.modResults.contents = buildGradle;
    return modConfig;
  });
};

module.exports = withReleaseSigning;
