import './src/bootstrap';
import { registerRootComponent } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';

// Keep the native splash screen visible while fonts, theme, and database initialize
SplashScreen.preventAutoHideAsync().catch(() => {});

// Ensure the native window/root background is black (#000000) immediately to eliminate white flash
SystemUI.setBackgroundColorAsync('#000000').catch(() => {});

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
