// i18n: catalog
/** Settings → Voice → Reading aloud: the voice of each language, a sample of it, and the speed. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { SpokenLanguage } from '../shared/spoken-words.js';
import { NORMAL_SPEED, SPEEDS, type VoiceFault } from '../shared/voice.js';
import { LANGUAGES, programFaultOf, readsOwn, type VoiceSetup } from '../shared/voice-setup.js';
import type { Voice } from './voice.js';

export type Ask = (method: string, payload?: unknown) => void;

export function readingCard(api: DreyPluginApi, voice: Voice, setup: VoiceSetup, ask: Ask): { readonly element: HTMLElement; follow(): void } {
  const t = api.i18n.t.bind(api.i18n);
  const card = api.ui.settings.card({ title: t('voice.reading') });
  /** A voice for both languages that failed is given another try with it. */
  const tryIt = (language: SpokenLanguage): void => {
    void api.backend.invoke('both-try').catch(() => undefined); // a word to the main side, no question: every window is told what changed
    voice.tryIt(language);
  };
  const tries = LANGUAGES.map((language) => {
    const { choices, voice: speaks } = setup.languages[language];
    const row = card.row({ label: t(`voice.reading.${language}`), key: `voice.voice.${language}` });
    const off = speaks === null;
    const fault = off ? faultIn(setup, language) : null;
    const select = row.select({
      value: speaks ?? '',
      options: off ? [{ value: '', label: t(fault === null ? 'voice.reading.none' : 'voice.reading.refused') }] : choices.map(({ id, label, both }) => ({ value: id, label: both ? t('voice.reading.both', { voice: label }) : label })),
      disabled: off,
      onChange: (name) => ask('choose-voice', { language, voice: name }),
    });
    const button = row.button({ label: t('voice.settings.try'), disabled: off, onClick: () => (voice.trying === language ? voice.stop() : tryIt(language)) });
    button.classList.add('voice-try');
    select.title = button.title = off ? t(fault === null ? 'voice.reading.first' : `voice.fault.${fault}`, { language: t(`voice.language.${language}`) }) : '';
    return { language, button };
  });
  card.row({ label: t('voice.settings.speed'), key: 'voice.speed' }).select({
    value: String(setup.speed),
    options: SPEEDS.map((speed) => ({ value: String(speed), label: t(speed === NORMAL_SPEED ? 'voice.settings.speed.normal' : 'voice.settings.speed.times', { speed }) })),
    onChange: (speed) => ask('choose-speed', Number(speed)),
  });
  const follow = (): void => tries.forEach(({ language, button }) => void (button.textContent = t(voice.trying === language ? 'voice.settings.try.stop' : 'voice.settings.try')));
  follow();
  return { element: card.element, follow };
}

/** What is wrong with what reads this language; null when nothing is there. */
const faultIn = (setup: VoiceSetup, language: SpokenLanguage): VoiceFault | null => (readsOwn(setup.own, language) ? setup.ownFault : programFaultOf(setup.languages[language]));
