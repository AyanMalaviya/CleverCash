const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));

const version = pkg.version;
const apkFileName = `CleverCash.v${version}.apk`;
const apkPath = path.join(projectRoot, apkFileName);
const bucketName = process.env.R2_BUCKET || 'clevercash-apk';

console.log('==================================================');
console.log('   CleverCash Cloudflare R2 Uploader');
console.log('==================================================');

if (!fs.existsSync(apkPath)) {
  console.error(`\n[ERROR] APK file not found at: ${apkPath}`);
  console.error(`Make sure to build or place ${apkFileName} in the project root first.\n`);
  process.exit(1);
}

const stats = fs.statSync(apkPath);
const sizeMb = (stats.size / (1024 * 1024)).toFixed(2);
console.log(`\nFound APK: ${apkFileName} (${sizeMb} MB)`);
console.log(`Target Bucket: ${bucketName}\n`);

// 1. Try creating the bucket if it doesn't already exist
console.log(`[1/2] Checking / creating bucket "${bucketName}"...`);
try {
  execSync(`npx wrangler r2 bucket create ${bucketName}`, { stdio: 'inherit', cwd: projectRoot });
  console.log(` Bucket "${bucketName}" ready.`);
} catch (e) {
  // If bucket already exists, wrangler returns an error, which is fine
  console.log(` Bucket "${bucketName}" already exists or ready to use.`);
}

// 2. Upload APK with correct Content-Type
console.log(`\n[2/2] Uploading ${apkFileName} to R2...`);
try {
  const uploadCmd = `npx wrangler r2 object put ${bucketName}/${apkFileName} --file="${apkPath}" --content-type="application/vnd.android.package-archive" --remote`;
  execSync(uploadCmd, { stdio: 'inherit', cwd: projectRoot });
  console.log(`\n Upload completed successfully!`);
  console.log('==================================================');
  console.log(`\nNext Steps for Public Access:`);
  console.log(`1. Go to Cloudflare Dashboard -> R2 -> Overview -> Click "${bucketName}"`);
  console.log(`2. Click "Settings" tab -> Scroll to "Public Access"`);
  console.log(`3. Either:`);
  console.log(`   a) Click "Connect Domain" (e.g. download.clevercash.online) [Recommended]`);
  console.log(`      Public URL will be: https://download.clevercash.online/${apkFileName}`);
  console.log(`   b) OR enable "R2.dev subdomain"`);
  console.log(`      Public URL will be: https://pub-<your-r2-id>.r2.dev/${apkFileName}`);
  console.log('==================================================\n');
} catch (err) {
  console.error(`\n[ERROR] Failed to upload object to R2:`, err.message);
  process.exit(1);
}
