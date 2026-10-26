const {
  withAndroidManifest,
  withStringsXml,
  withDangerousMod,
  AndroidConfig,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const withAndroidShortcuts = (config) => {
  // 1. Add string resources for shortcuts labels
  config = withStringsXml(config, (xmlConfig) => {
    xmlConfig.modResults = AndroidConfig.Strings.setStringItem(
      [
        { _: 'Ask AI', $: { name: 'shortcut_ai_chat' } },
        { _: 'Offline AI Assistant', $: { name: 'shortcut_ai_chat_long' } },
        { _: 'Scan UPI QR', $: { name: 'shortcut_scan_upi' } },
        { _: 'Scan Any UPI QR Code', $: { name: 'shortcut_scan_upi_long' } },
        { _: 'Add Expense', $: { name: 'shortcut_add_expense' } },
        { _: 'Log Daily Spending', $: { name: 'shortcut_add_expense_long' } },
        { _: 'Transfer', $: { name: 'shortcut_transfer' } },
        { _: 'Transfer Between Accounts', $: { name: 'shortcut_transfer_long' } },
      ],
      xmlConfig.modResults
    );
    return xmlConfig;
  });

  // 2. Add meta-data to AndroidManifest.xml inside MainActivity
  config = withAndroidManifest(config, (manifestConfig) => {
    const mainActivity = AndroidConfig.Manifest.getMainActivityOrThrow(manifestConfig.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      mainActivity,
      'android.app.shortcuts',
      '@xml/shortcuts',
      'resource'
    );
    return manifestConfig;
  });

  // 3. Write res/xml/shortcuts.xml and copy shortcut icon drawables
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const resDir = path.join(projectRoot, 'android', 'app', 'src', 'main', 'res');
      const xmlDir = path.join(resDir, 'xml');
      const drawableDir = path.join(resDir, 'drawable');

      if (!fs.existsSync(xmlDir)) {
        fs.mkdirSync(xmlDir, { recursive: true });
      }
      if (!fs.existsSync(drawableDir)) {
        fs.mkdirSync(drawableDir, { recursive: true });
      }

      // Copy UPI, Expense, and AI icons to drawable folder
      const upiSrc = path.join(projectRoot, 'assets', 'upi-icon.png');
      const expenseSrc = path.join(projectRoot, 'assets', 'add-expense-icon.png');
      const aiSrc = path.join(projectRoot, 'assets', 'ai-icon.png');

      if (fs.existsSync(upiSrc)) {
        fs.copyFileSync(upiSrc, path.join(drawableDir, 'ic_shortcut_upi.png'));
      }
      if (fs.existsSync(expenseSrc)) {
        fs.copyFileSync(expenseSrc, path.join(drawableDir, 'ic_shortcut_expense.png'));
      }
      if (fs.existsSync(aiSrc)) {
        fs.copyFileSync(aiSrc, path.join(drawableDir, 'ic_shortcut_ai.png'));
      }

      const packageName = modConfig.android?.package || 'com.ayanmalaviya.CleverCash';

      const shortcutsXmlContent = `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
    <shortcut
        android:shortcutId="ai_chat"
        android:enabled="true"
        android:icon="@drawable/ic_shortcut_ai"
        android:shortcutShortLabel="@string/shortcut_ai_chat"
        android:shortcutLongLabel="@string/shortcut_ai_chat_long">
        <intent
            android:action="android.intent.action.VIEW"
            android:targetPackage="${packageName}"
            android:targetClass="${packageName}.MainActivity"
            android:data="clevercash://ai-chat" />
    </shortcut>
    <shortcut
        android:shortcutId="scan_upi"
        android:enabled="true"
        android:icon="@drawable/ic_shortcut_upi"
        android:shortcutShortLabel="@string/shortcut_scan_upi"
        android:shortcutLongLabel="@string/shortcut_scan_upi_long">
        <intent
            android:action="android.intent.action.VIEW"
            android:targetPackage="${packageName}"
            android:targetClass="${packageName}.MainActivity"
            android:data="clevercash://scan" />
    </shortcut>
    <shortcut
        android:shortcutId="add_expense"
        android:enabled="true"
        android:icon="@drawable/ic_shortcut_expense"
        android:shortcutShortLabel="@string/shortcut_add_expense"
        android:shortcutLongLabel="@string/shortcut_add_expense_long">
        <intent
            android:action="android.intent.action.VIEW"
            android:targetPackage="${packageName}"
            android:targetClass="${packageName}.MainActivity"
            android:data="clevercash://add" />
    </shortcut>
    <shortcut
        android:shortcutId="add_transfer"
        android:enabled="true"
        android:icon="@drawable/ic_shortcut_expense"
        android:shortcutShortLabel="@string/shortcut_transfer"
        android:shortcutLongLabel="@string/shortcut_transfer_long">
        <intent
            android:action="android.intent.action.VIEW"
            android:targetPackage="${packageName}"
            android:targetClass="${packageName}.MainActivity"
            android:data="clevercash://transfer" />
    </shortcut>
</shortcuts>
`;

      fs.writeFileSync(path.join(xmlDir, 'shortcuts.xml'), shortcutsXmlContent, 'utf8');
      return modConfig;
    },
  ]);

  return config;
};

module.exports = withAndroidShortcuts;

