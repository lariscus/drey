// i18n: catalog
/** Settings → Voice → Reading aloud: the voice of each language, a sample of it, and the speed. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { SpokenLanguage } from '../shared/spoken-words.js';
import { NORMAL_SPEED, SPEEDS } from '../shared/voice.js';
import { LANGUAGES, readsOwn, type VoiceSetup } from '../shared/voice-setup.js';
import type { Voice } from './voice.js';

export type Ask = (method: string, payload?: unknown) => void;

export function readingCard(api: DreyPluginApi, voice: Voice, setup: VoiceSetup, ask: Ask): { readonly element: HTMLElement; follow(): void } {
  const t = api.i18n.t.bind(api.i18n);
  const card = api.ui.settings.card({ title: t('voice.reading') });
  const tries = LANGUAGES.map((language) => {
    const { choices, voice: speaks } = setup.languages[language];
    const row = card.row({ label: t(`voice.reading.${language}`), key: `voice.voice.${language}` });
    const off = speaks === null;
    const select = row.select({
      value: speaks ?? '',
      options: off ? [{ value: '', label: t('voice.reading.none') }] : choices.map(({ id, label }) => ({ value: id, label })),
      disabled: off,
      onChange: (name) => ask('choose-voice', { language, voice: name }),
    });
    const button = row.button({ label: t('voice.settings.try'), disabled: off, onClick: () => (voice.trying === language ? voice.stop() : voice.tryIt(language)) });
    button.classList.add('voice-try');
    select.title = button.title = off ? whyNot(api, setup, language) : '';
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

function whyNot({ i18n }: DreyPluginApi, setup: VoiceSetup, language: SpokenLanguage): string {
  return readsOwn(setup.own, language) && setup.ownFault !== null
    ? i18n.t(`voice.fault.${setup.ownFault}`)
    : i18n.t('voice.reading.first', { language: i18n.t(`voice.language.${language}`) });
}
