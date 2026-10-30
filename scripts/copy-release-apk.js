const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const pkgPath = path.join(projectRoot, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const sourceApk = path.join(projectRoot, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const targetApk = path.join(projectRoot, `CleverCash.v${pkg.version}.apk`);
const prodRepoTarget = path.resolve(projectRoot, '..', 'clevercash.prod', `CleverCash.v${pkg.version}.apk`);

if (fs.existsSync(sourceApk)) {
  fs.copyFileSync(sourceApk, targetApk);
  const sizeMb = (fs.statSync(targetApk).size / (1024 * 1024)).toFixed(2);
  console.log(`\n======================================================`);
  console.log(`[1] Release APK ready: CleverCash.v${pkg.version}.apk (${sizeMb} MB)`);
  console.log(`    Location: ${targetApk}`);

  const prodRepoDir = path.dirname(prodRepoTarget);
  if (fs.existsSync(prodRepoDir)) {
    fs.copyFileSync(sourceApk, prodRepoTarget);
    console.log(`[2] Mirrored to release repository:`);
    console.log(`    Location: ${prodRepoTarget}`);
  }
  console.log(`======================================================\n`);
} else {
  console.warn(`\n[copy-release-apk] No APK found at ${sourceApk}`);
}
