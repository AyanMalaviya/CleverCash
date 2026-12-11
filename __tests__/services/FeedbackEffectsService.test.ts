import * as Haptics from 'expo-haptics';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { playMajorFeedback, releaseFeedbackSounds } from '../../src/services/FeedbackEffectsService';

describe('FeedbackEffectsService', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        releaseFeedbackSounds();
    });

    afterEach(() => {
        releaseFeedbackSounds();
    });

    it('triggers success haptic and reuses cached audio player per major event cue', async () => {
        const dateNowSpy = jest.spyOn(Date, 'now');
        dateNowSpy.mockReturnValue(1000);

        await playMajorFeedback('transaction');

        expect(Haptics.notificationAsync).toHaveBeenCalledWith(
            Haptics.NotificationFeedbackType.Success
        );
        expect(setAudioModeAsync).toHaveBeenCalledTimes(1);
        expect(setAudioModeAsync).toHaveBeenCalledWith({
            playsInSilentMode: false,
            interruptionMode: 'mixWithOthers',
            allowsRecording: false,
            shouldPlayInBackground: false,
        });
        expect(createAudioPlayer).toHaveBeenCalledTimes(1);
        const firstPlayer = (createAudioPlayer as jest.Mock).mock.results[0].value;
        expect(firstPlayer.volume).toBe(0.55);
        expect(firstPlayer.seekTo).not.toHaveBeenCalled();
        expect(firstPlayer.play).toHaveBeenCalledTimes(1);

        // Repeat past cooldown reuses cached player and rewinds to 0 before playing
        dateNowSpy.mockReturnValue(1500);
        await playMajorFeedback('transaction');

        expect(createAudioPlayer).toHaveBeenCalledTimes(1);
        expect(firstPlayer.seekTo).toHaveBeenCalledWith(0);
        expect(firstPlayer.play).toHaveBeenCalledTimes(2);

        // Account cue creates its own cached player instance
        dateNowSpy.mockReturnValue(2000);
        await playMajorFeedback('account');
        expect(createAudioPlayer).toHaveBeenCalledTimes(2);

        dateNowSpy.mockRestore();
    });

    it('releases cached players safely and degrades gracefully when native audio/haptics fail', async () => {
        const dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(3000);
        (Haptics.notificationAsync as jest.Mock).mockRejectedValueOnce(new Error('No vibrator'));
        (setAudioModeAsync as jest.Mock).mockRejectedValueOnce(new Error('Audio unavailable'));

        await expect(playMajorFeedback('account')).resolves.toBeUndefined();

        // After setAudioModeAsync failed, next call retries cleanly and remove() works
        dateNowSpy.mockReturnValue(3500);
        await playMajorFeedback('account');
        const createdPlayer = (createAudioPlayer as jest.Mock).mock.results[0].value;
        releaseFeedbackSounds();
        expect(createdPlayer.remove).toHaveBeenCalledTimes(1);

        dateNowSpy.mockRestore();
    });
});
