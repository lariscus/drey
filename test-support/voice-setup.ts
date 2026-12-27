/** What the main side tells, for the specs of the window. */
import type { SpokenLanguage } from '../plugins/voice/shared/spoken-words';
import type { ListeningSetup } from '../plugins/voice/shared/listening';
import type { LanguageSetup, VoiceSetup } from '../plugins/voice/shared/voice-setup';

const PROGRAM = 7_914_990;
const FILES = 226_895_570;

const MISSING: Omit<ListeningSetup, 'language' | 'pause'> = { state: 'none', fault: null, have: 0, total: 484_592_897, takes: 706_744_764 };
/** The speech recognition, not installed. */
export const noRecognition = { state: () => Promise.resolve(MISSING) };

export const missingLanguage = (over: Partial<LanguageSetup> = {}): LanguageSetup => ({
  state: 'none', fault: null, have: 0, total: PROGRAM + FILES, program: PROGRAM, voices: 1, choices: [], voice: null, ...over,
});

export const installedLanguage = (over: Partial<LanguageSetup> = {}): LanguageSetup => ({
  ...missingLanguage(), state: 'installed', total: 0, program: 0, choices: [{ id: 'anna', label: 'Anna' }], voice: 'anna', ...over,
});

export function voiceSetup(languages: Partial<Record<SpokenLanguage, LanguageSetup>> = {}, over: Partial<VoiceSetup> = {}): VoiceSetup {
  const all = { de: missingLanguage(), en: missingLanguage(), ...languages };
  return {
    installable: true,
    languages: all,
    program: null,
    model: null,
    own: 'none',
    ownFault: null,
    takes: { de: FILES, en: FILES, program: 22_080_000 },
    speed: 1,
    listening: { ...MISSING, language: 'auto', pause: 2 },
    both: null,
    fault: Object.values(all).some(({ voice }) => voice !== null) ? null : 'no_voice',
    ...over,
  };
}
