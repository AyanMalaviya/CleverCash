const { withAndroidManifest } = require('@expo/config-plugins');

const UPI_SCHEMES = [
  'upi',
  'tez',
  'gpay',
  'phonepe',
  'paytmmp',
  'payzapp',
  'bhim',
  'whatsapp',
];

const UPI_PACKAGES = [
  'com.google.android.apps.nbu.paisa.user', // Google Pay (Tez)
  'com.hdfcbank.payzapp',                   // HDFC PayZapp
  'com.enstage.wibmo.hdfc',                 // HDFC PayZapp (Legacy / Wibmo)
  'com.phonepe.app',                        // PhonePe
  'net.one97.paytm',                        // Paytm
  'in.org.npci.upiapp',                     // BHIM UPI
  'in.amazon.mShop.android.shopping',       // Amazon Pay
  'com.whatsapp',                           // WhatsApp & WhatsApp Pay
  'com.dreamplug.androidapp',               // CRED
  'com.csam.icici.bank.imobile',            // ICICI iMobile Pay
  'com.sbi.lotusintouch',                   // SBI YONO
  'com.axis.mobile',                        // Axis Mobile
];

/**
 * Expo Config Plugin to declare UPI deep-link schemes and UPI app packages
 * inside AndroidManifest.xml <queries> so Android 11+ (API 30+) allows
 * Linking.canOpenURL / IntentLauncher to resolve Google Pay, PayZapp, PhonePe, etc.
 */
const withUpiQueries = (config) => {
  return withAndroidManifest(config, (manifestConfig) => {
    const manifest = manifestConfig.modResults.manifest;

    if (!Array.isArray(manifest.queries) || manifest.queries.length === 0) {
      manifest.queries = [{}];
    }

    const queriesBlock = manifest.queries[0];

    if (!Array.isArray(queriesBlock.intent)) {
      queriesBlock.intent = [];
    }

    for (const scheme of UPI_SCHEMES) {
      const exists = queriesBlock.intent.some((item) =>
        item?.data?.some((d) => d?.$?.['android:scheme'] === scheme)
      );
      if (!exists) {
        queriesBlock.intent.push({
          action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
          data: [{ $: { 'android:scheme': scheme } }],
        });
      }
    }

    if (!Array.isArray(queriesBlock.package)) {
      queriesBlock.package = [];
    }

    for (const pkg of UPI_PACKAGES) {
      const exists = queriesBlock.package.some((p) => p?.$?.['android:name'] === pkg);
      if (!exists) {
        queriesBlock.package.push({
          $: { 'android:name': pkg },
        });
      }
    }

    return manifestConfig;
  });
};

module.exports = withUpiQueries;
