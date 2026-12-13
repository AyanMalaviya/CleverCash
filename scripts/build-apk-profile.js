const { execSync } = require('node:child_process');
const path = require('node:path');

const profiles = {
  dev: 'development',
  preview: 'preview',
};

const selectedProfile = process.argv[2];
const appEnv = profiles[selectedProfile];

if (!appEnv) {
  console.error('Usage: npm run build:apk:dev | npm run build:apk:preview');
  process.exit(1);
}

execSync('npm run build:apk', {
  cwd: path.resolve(__dirname, '..'),
  env: {
    ...process.env,
    APP_ENV: appEnv,
    EXPO_PUBLIC_APP_ENV: appEnv,
  },
  stdio: 'inherit',
});
