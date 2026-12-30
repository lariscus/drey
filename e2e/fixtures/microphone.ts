import type { ElectronApplication } from './drey';

/**
 * What the system says when Drey asks whether it may use the microphone, for the rest of this app's life. Windows has a
 * switch for that in its privacy settings, which is off on some computers: a spec that listens says itself how it stands.
 */
export const microphoneIs = (app: ElectronApplication, status: 'granted' | 'denied'): Promise<void> =>
  app.evaluate(({ systemPreferences }, said) => {
    systemPreferences.getMediaAccessStatus = () => said;
  }, status);
