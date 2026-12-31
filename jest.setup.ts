// jest.setup.ts

// 1. Stateful in-memory AsyncStorage mock
jest.mock('@react-native-async-storage/async-storage', () =>
    require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// 2. Stateful in-memory SecureStore mock (resets via deleteItemAsync or __clearMockStore)
jest.mock('expo-secure-store', () => {
    const store = new Map<string, string>();
    return {
        getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
        setItemAsync: jest.fn(async (key: string, value: string) => {
            store.set(key, String(value));
        }),
        deleteItemAsync: jest.fn(async (key: string) => {
            store.delete(key);
        }),
        __clearMockStore: () => store.clear(),
    };
});

// 3. Real Node crypto backing react-native-aes-crypto for end-to-end cryptographic verification
jest.mock('react-native-aes-crypto', () => {
    const nodeCrypto = require('crypto');
    const normalizeDigest = (alg: string) => {
        const lower = (alg || 'sha256').toLowerCase();
        if (lower === 'sha1' || lower === 'sha-1') return 'sha1';
        if (lower === 'sha512' || lower === 'sha-512') return 'sha512';
        return 'sha256';
    };

    const resolveCipher = (alg: string) => {
        const lower = (alg || 'aes-256-cbc').toLowerCase();
        return lower.includes('ctr') ? 'aes-256-ctr' : 'aes-256-cbc';
    };

    return {
        __esModule: true,
        default: {
            randomKey: async (length: number) => nodeCrypto.randomBytes(length).toString('hex'),
            randomUuid: async () => nodeCrypto.randomUUID(),
            pbkdf2: async (pwd: string, salt: string, cost: number, lengthBits: number, algorithm = 'sha256') =>
                nodeCrypto
                    .pbkdf2Sync(Buffer.from(pwd, 'utf8'), Buffer.from(salt, 'utf8'), cost, lengthBits / 8, normalizeDigest(algorithm))
                    .toString('hex'),
            pbkdf2Sync: (pwd: string, salt: string, cost: number, lengthBits: number, algorithm = 'sha256') =>
                nodeCrypto
                    .pbkdf2Sync(Buffer.from(pwd, 'utf8'), Buffer.from(salt, 'utf8'), cost, lengthBits / 8, normalizeDigest(algorithm))
                    .toString('hex'),
            hmac256: async (text: string, keyHex: string) =>
                nodeCrypto.createHmac('sha256', Buffer.from(keyHex, 'hex')).update(Buffer.from(text, 'utf8')).digest('hex'),
            hmac512: async (text: string, keyHex: string) =>
                nodeCrypto.createHmac('sha512', Buffer.from(keyHex, 'hex')).update(Buffer.from(text, 'utf8')).digest('hex'),
            sha1: async (text: string) => nodeCrypto.createHash('sha1').update(Buffer.from(text, 'utf8')).digest('hex'),
            sha256: async (text: string) => nodeCrypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'),
            sha512: async (text: string) => nodeCrypto.createHash('sha512').update(Buffer.from(text, 'utf8')).digest('hex'),
            encrypt: async (text: string, keyHex: string, ivHex: string, algorithm = 'aes-256-cbc') => {
                const keyBuf = Buffer.from(keyHex, 'hex');
                const ivBuf = ivHex ? Buffer.from(ivHex, 'hex') : Buffer.alloc(16, 0);
                const cipher = nodeCrypto.createCipheriv(resolveCipher(algorithm), keyBuf, ivBuf);
                const encrypted = Buffer.concat([cipher.update(Buffer.from(text, 'utf8')), cipher.final()]);
                return encrypted.toString('base64');
            },
            decrypt: async (ciphertextBase64: string, keyHex: string, ivHex: string, algorithm = 'aes-256-cbc') => {
                const keyBuf = Buffer.from(keyHex, 'hex');
                const ivBuf = ivHex ? Buffer.from(ivHex, 'hex') : Buffer.alloc(16, 0);
                const decipher = nodeCrypto.createDecipheriv(resolveCipher(algorithm), keyBuf, ivBuf);
                const decrypted = Buffer.concat([
                    decipher.update(Buffer.from(ciphertextBase64, 'base64')),
                    decipher.final(),
                ]);
                return decrypted.toString('utf8');
            },
        },
    };
});

// 4. Safe defaults for Expo native modules
jest.mock('expo-screen-capture', () => ({
    preventScreenCaptureAsync: jest.fn(async () => {}),
    allowScreenCaptureAsync: jest.fn(async () => {}),
}));

jest.mock('expo-local-authentication', () => ({
    AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
    hasHardwareAsync: jest.fn(async () => false),
    isEnrolledAsync: jest.fn(async () => false),
    supportedAuthenticationTypesAsync: jest.fn(async () => []),
    authenticateAsync: jest.fn(async () => ({ success: false })),
}));

jest.mock('expo-application', () => ({
    nativeApplicationVersion: '1.2.1',
    nativeBuildVersion: '16',
    applicationId: 'com.ayanmalaviya.CleverCash',
}));

jest.mock('expo-task-manager', () => ({
    defineTask: jest.fn(),
    isTaskDefined: jest.fn(() => false),
    isAvailableAsync: jest.fn(async () => false),
    isTaskRegisteredAsync: jest.fn(async () => false),
    unregisterTaskAsync: jest.fn(async () => {}),
}));

jest.mock('expo-intent-launcher', () => ({
    ActivityAction: {
        APP_NOTIFICATION_SETTINGS: 'android.settings.APP_NOTIFICATION_SETTINGS',
        REQUEST_SCHEDULE_EXACT_ALARM: 'android.settings.REQUEST_SCHEDULE_EXACT_ALARM',
        IGNORE_BATTERY_OPTIMIZATION_SETTINGS: 'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS',
        APPLICATION_DETAILS_SETTINGS: 'android.settings.APPLICATION_DETAILS_SETTINGS',
    },
    startActivityAsync: jest.fn(async () => ({ resultCode: -1 })),
}));

jest.mock('expo-notifications', () => ({
    setNotificationHandler: jest.fn(),
    setNotificationCategoryAsync: jest.fn(async () => {}),
    setNotificationChannelAsync: jest.fn(async () => {}),
    scheduleNotificationAsync: jest.fn(async () => 'mock-notif-id'),
    cancelScheduledNotificationAsync: jest.fn(async () => {}),
    getAllScheduledNotificationsAsync: jest.fn(async () => []),
    dismissNotificationAsync: jest.fn(async () => {}),
    getPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
    requestPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    clearLastNotificationResponseAsync: jest.fn(async () => {}),
    addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
    addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
    registerTaskAsync: jest.fn(async () => null),
    unregisterTaskAsync: jest.fn(async () => null),
    BackgroundNotificationTaskResult: { NewData: 0, NoData: 1, Failed: 2 },
    AndroidImportance: { MIN: 1, LOW: 2, DEFAULT: 3, HIGH: 4, MAX: 5 },
    AndroidNotificationVisibility: { PUBLIC: 1, PRIVATE: 0, SECRET: -1 },
    SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval', CALENDAR: 'calendar' },
}));

jest.mock('expo-file-system/legacy', () => ({
    documentDirectory: 'file:///mock-docs/',
    cacheDirectory: 'file:///mock-cache/',
    EncodingType: { UTF8: 'utf8', Base64: 'base64' },
    getInfoAsync: jest.fn(async () => ({ exists: false, isDirectory: false })),
    readAsStringAsync: jest.fn(async () => ''),
    writeAsStringAsync: jest.fn(async () => {}),
    deleteAsync: jest.fn(async () => {}),
    makeDirectoryAsync: jest.fn(async () => {}),
    readDirectoryAsync: jest.fn(async () => []),
}));

jest.mock('expo-sqlite', () => {
    const createMockDb = () => ({
        execAsync: jest.fn(async () => {}),
        runAsync: jest.fn(async () => ({ changes: 0, lastInsertRowId: 1 })),
        getFirstAsync: jest.fn(async () => null),
        getAllAsync: jest.fn(async () => []),
        withTransactionAsync: jest.fn(async (cb: () => Promise<void>) => cb()),
        closeAsync: jest.fn(async () => {}),
    });
    return {
        defaultDatabaseDirectory: 'file:///mock-docs/SQLite/',
        openDatabaseAsync: jest.fn(async () => createMockDb()),
    };
});

jest.mock('expo-font', () => ({
    useFonts: jest.fn(() => [true, null]),
    isLoaded: jest.fn(() => true),
    loadAsync: jest.fn(async () => {}),
}));

jest.mock('@expo/vector-icons', () => {
    const React = require('react');
    const { Text } = require('react-native');
    const mciGlyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json');
    const ionGlyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
    const buildMockIcon = (glyphMap: Record<string, number>, fontKey: string) =>
        Object.assign(
            ({ name, testID }: { name?: string; testID?: string }) =>
                React.createElement(Text, { testID: testID || `icon-${name}` }, name || 'icon'),
            {
                glyphMap,
                font: { [fontKey]: 1 },
                getImageSource: jest.fn(async () => ({ uri: 'mock-icon' })),
            }
        );
    return {
        MaterialCommunityIcons: buildMockIcon(mciGlyphs, 'material-community'),
        Ionicons: buildMockIcon(ionGlyphs, 'ionicons'),
    };
});

jest.mock('expo-router', () => {
    const React = require('react');
    const router = {
        push: jest.fn(),
        replace: jest.fn(),
        back: jest.fn(),
        dismissTo: jest.fn(),
        navigate: jest.fn(),
        canGoBack: jest.fn(() => true),
    };
    return {
        __esModule: true,
        router,
        useRouter: () => router,
        useLocalSearchParams: () => ({}),
        usePathname: () => '/',
        useSegments: () => [],
        useFocusEffect: (cb: () => void | (() => void)) => {
            React.useEffect(() => cb(), [cb]);
        },
        useIsFocused: () => true,
        useNavigation: () => ({
            dispatch: jest.fn(),
            navigate: jest.fn(),
            goBack: jest.fn(),
            addListener: jest.fn(() => jest.fn()),
        }),
        Stack: Object.assign(({ children }: { children?: React.ReactNode }) => children ?? null, {
            Screen: () => null,
        }),
        Link: ({ children }: { children?: React.ReactNode }) => children ?? null,
        DefaultTheme: { dark: false, colors: {}, fonts: {} },
        DarkTheme: { dark: true, colors: {}, fonts: {} },
    };
});

jest.mock('@expo/ui', () => {
    const React = require('react');
    const { Switch, View } = require('react-native');
    return {
        Host: ({ children, style }: any) => React.createElement(View, { style }, children),
        Switch: ({ value, onValueChange, disabled, testID }: any) =>
            React.createElement(Switch, { value, onValueChange, disabled, testID }),
        BottomSheet: ({ isPresented, children }: any) =>
            isPresented ? React.createElement(View, null, children) : null,
        RNHostView: ({ children }: any) => React.createElement(View, null, children),
    };
});

jest.mock('@expo/ui/jetpack-compose', () => {
    const React = require('react');
    const { View, Text, TouchableOpacity } = require('react-native');
    const SegmentedButton = Object.assign(
        ({ children, onClick, enabled }: any) =>
            React.createElement(
                TouchableOpacity,
                { onPress: enabled === false ? undefined : onClick, disabled: enabled === false },
                children
            ),
        {
            Label: ({ children }: any) => React.createElement(React.Fragment, null, children),
        }
    );
    return {
        Host: ({ children, style }: any) => React.createElement(View, { style }, children),
        RadioButton: ({ selected, onClick, enabled }: any) =>
            React.createElement(TouchableOpacity, {
                onPress: enabled === false ? undefined : onClick,
                disabled: enabled === false,
                accessibilityState: { selected: !!selected },
            }),
        SingleChoiceSegmentedButtonRow: ({ children }: any) =>
            React.createElement(View, { style: { flexDirection: 'row' } }, children),
        SegmentedButton,
        Text: ({ children, style }: any) => React.createElement(Text, { style }, children),
    };
});

jest.mock('@expo/ui/jetpack-compose/modifiers', () => ({
    fillMaxWidth: () => ({}),
    testID: (id: string) => ({ testID: id }),
}));

jest.mock('@expo/ui/community/datetime-picker', () => {
    const React = require('react');
    const { View } = require('react-native');
    return {
        __esModule: true,
        default: ({ testID }: any) => React.createElement(View, { testID: testID || 'native-datetime-picker' }),
    };
});

jest.mock('@react-native-firebase/app', () => ({
    __esModule: true,
    default: () => ({}),
    getApps: () => [],
    getApp: () => ({}),
}));

jest.mock('@react-native-firebase/auth', () => ({
    __esModule: true,
    default: () => ({ currentUser: null }),
    GoogleAuthProvider: {
        credential: jest.fn(() => ({ providerId: 'google.com' })),
    },
    signInWithCredential: jest.fn(async () => ({ user: null })),
    signOut: jest.fn(async () => {}),
    onAuthStateChanged: jest.fn(() => jest.fn()),
}));

jest.mock('@react-native-firebase/firestore', () => ({
    collection: jest.fn(),
    doc: jest.fn(),
    addDoc: jest.fn(),
    getDoc: jest.fn(async () => ({ exists: () => false, data: () => ({}) })),
    setDoc: jest.fn(async () => {}),
    getDocs: jest.fn(),
    updateDoc: jest.fn(),
    deleteDoc: jest.fn(),
    writeBatch: jest.fn(),
    query: jest.fn(),
    where: jest.fn(),
    onSnapshot: jest.fn(() => jest.fn()),
    serverTimestamp: jest.fn(() => new Date().toISOString()),
    increment: jest.fn((n: number) => n),
    arrayUnion: jest.fn((v: unknown) => v),
    arrayRemove: jest.fn((v: unknown) => v),
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
    GoogleSignin: {
        configure: jest.fn(),
        hasPlayServices: jest.fn(async () => true),
        signIn: jest.fn(async () => ({ data: null })),
        getTokens: jest.fn(async () => ({ accessToken: '' })),
        signOut: jest.fn(async () => {}),
    },
}));

// Ensure React Native AppState.currentState has a realistic default in Jest tests
const { AppState } = require('react-native');
if (AppState && typeof AppState.currentState !== 'string') {
    AppState.currentState = 'active';
}

jest.mock('react-native-safe-area-context', () =>
    require('react-native-safe-area-context/jest/mock').default
);

jest.mock('posthog-react-native', () => ({
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({
        capture: jest.fn(),
        captureException: jest.fn(),
        identify: jest.fn(),
        reset: jest.fn(),
    })),
    PostHogProvider: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('expo-haptics', () => ({
    NotificationFeedbackType: {
        Success: 'success',
        Warning: 'warning',
        Error: 'error',
    },
    ImpactFeedbackStyle: {
        Light: 'light',
        Medium: 'medium',
        Heavy: 'heavy',
        Soft: 'soft',
        Rigid: 'rigid',
    },
    notificationAsync: jest.fn(async () => {}),
    impactAsync: jest.fn(async () => {}),
    selectionAsync: jest.fn(async () => {}),
    performAndroidHapticsAsync: jest.fn(async () => {}),
}));

jest.mock('expo-audio', () => ({
    setAudioModeAsync: jest.fn(async () => {}),
    setIsAudioActiveAsync: jest.fn(async () => {}),
    createAudioPlayer: jest.fn(() => ({
        id: 'mock-player',
        playing: false,
        muted: false,
        loop: false,
        paused: false,
        isLoaded: true,
        currentTime: 0,
        duration: 0.25,
        volume: 1,
        play: jest.fn(),
        pause: jest.fn(),
        seekTo: jest.fn(async () => {}),
        replace: jest.fn(),
        remove: jest.fn(),
    })),
}));

jest.mock('react-native-keyboard-controller', () =>
    require('react-native-keyboard-controller/jest')
);

const reanimated = require('react-native-reanimated');
if (typeof reanimated?.setUpTests === 'function') {
    reanimated.setUpTests();
}
