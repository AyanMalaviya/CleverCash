import * as Haptics from 'expo-haptics';
import {
    createAudioPlayer,
    setAudioModeAsync,
    type AudioPlayer,
    type AudioSource,
} from 'expo-audio';
import transactionSuccessSound from '../../assets/sounds/transaction_success.wav';
import accountCreatedSound from '../../assets/sounds/account_created.wav';

export type MajorFeedbackEvent = 'transaction' | 'account';

const SOUND_SOURCES: Record<MajorFeedbackEvent, AudioSource> = {
    transaction: transactionSuccessSound,
    account: accountCreatedSound,
};

const FEEDBACK_VOLUME = 0.55;
const CUE_COOLDOWN_MS = 120;

const playerCache = new Map<MajorFeedbackEvent, AudioPlayer>();
const playedCues = new Set<MajorFeedbackEvent>();
let audioModePromise: Promise<void> | null = null;
let lastSoundAt = 0;

async function ensureAudioConfigured(): Promise<void> {
    if (!audioModePromise) {
        audioModePromise = setAudioModeAsync({
            playsInSilentMode: false,
            interruptionMode: 'mixWithOthers',
            allowsRecording: false,
            shouldPlayInBackground: false,
        }).catch((err) => {
            audioModePromise = null;
            throw err;
        });
    }
    return audioModePromise;
}

function getOrCreatePlayer(event: MajorFeedbackEvent): AudioPlayer {
    const existing = playerCache.get(event);
    if (existing) return existing;

    const player = createAudioPlayer(SOUND_SOURCES[event], {
        keepAudioSessionActive: false,
    });
    player.volume = FEEDBACK_VOLUME;
    playerCache.set(event, player);
    return player;
}

async function triggerSuccessHaptic(): Promise<void> {
    try {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
        // Ignore on unsupported devices/platforms
    }
}

async function triggerSoundCue(event: MajorFeedbackEvent): Promise<void> {
    const now = Date.now();
    if (now - lastSoundAt < CUE_COOLDOWN_MS) return;
    lastSoundAt = now;

    try {
        await ensureAudioConfigured();
        const player = getOrCreatePlayer(event);
        if (playedCues.has(event) || player.currentTime > 0) {
            await player.seekTo(0).catch(() => {});
        }
        playedCues.add(event);
        player.play();
    } catch {
        // Ignore playback errors cleanly so transaction/account saves are never blocked
    }
}

/**
 * Triggers tasteful haptic + subtle chime sound feedback for major user milestones
 * (creating a transaction/transfer or adding a new account). Safe to call fire-and-forget.
 */
export async function playMajorFeedback(event: MajorFeedbackEvent): Promise<void> {
    await Promise.allSettled([triggerSuccessHaptic(), triggerSoundCue(event)]);
}

/**
 * Releases cached native AudioPlayer instances cleanly.
 */
export function releaseFeedbackSounds(): void {
    for (const player of playerCache.values()) {
        try {
            player.remove();
        } catch {
            // Ignore cleanup errors
        }
    }
    playerCache.clear();
    playedCues.clear();
    audioModePromise = null;
    lastSoundAt = 0;
}
