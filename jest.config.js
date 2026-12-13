// jest.config.js
const expoPreset = require('jest-expo/jest-preset');

module.exports = {
  ...expoPreset,
  resolver: 'react-native-worklets/jest/resolver',
  testTimeout: 15000,
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: ['**/__tests__/**/*.(test|spec).(ts|tsx|js)'],
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/', '/.expo/'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native/js-polyfills)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|expo-router|expo-linking|expo-symbols|expo-glass-effect|@expo/ui|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|react-native-paper|react-native-vector-icons|react-native-gesture-handler|react-native-reanimated|react-native-worklets|react-native-screens|react-native-safe-area-context|react-native-draggable-flatlist|react-native-keyboard-controller|react-native-is-edge-to-edge|react-native-gifted-charts|react-native-gifted-charts-core|@react-native-firebase/.*|@react-native-google-signin/.*|posthog-react-native)',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  collectCoverageFrom: [
    'src/utils/**/*.{ts,tsx}',
    'src/events/**/*.ts',
    'src/database/security.ts',
    'src/database/repositories/**/*.ts',
    'src/services/SecurityLockService.ts',
    'src/services/LocalSplitService.ts',
    'src/services/GroupService.ts',
    'src/components/AppLockOverlay.tsx',
    'src/screens/ActivityScreen.tsx',
    '!src/**/*.d.ts',
  ],
};
