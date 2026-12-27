// i18n: catalog
/** Settings → Voice → Languages: a row for each language, with what it needs, how far it is and what can be done. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { SpokenLanguage } from '../shared/spoken-words.js';
import { LANGUAGES, type VoiceSetup } from '../shared/voice-setup.js';
import { bothRow } from './both-row.js';
import { creditLine, installRow } from './install-row.js';
import { languageLine, type LanguageAct } from './language-line.js';

export interface LanguagesCard {
  readonly element: HTMLElement;
  /** Changes what is there and keeps every control in its place: it comes several times a second. */
  show(setup: VoiceSetup): void;
}

type Act = (act: LanguageAct, language: SpokenLanguage) => void;

/** Where the names in the credit line lead. */
const CREDITS: Readonly<Record<string, string>> = {
  'program': 'https://github.com/kyutai-labs/pocket-tts',
  'program-licence': 'https://github.com/kyutai-labs/pocket-tts/blob/main/LICENSE',
  'models': 'https://huggingface.co/kyutai/pocket-tts-without-voice-cloning',
  'vctk': 'https://datashare.ed.ac.uk/handle/10283/3443',
  'cc-by': 'https://creativecommons.org/licenses/by/4.0/',
};

export function languagesCard(api: DreyPluginApi, act: Act, actOnBoth: (act: LanguageAct) => void): LanguagesCard {
  const card = api.ui.settings.card({ title: api.i18n.t('voice.languages') });
  const rows = LANGUAGES.map((language) => {
    const row = installRow(api, card, { label: api.i18n.t(`voice.language.${language}`), key: `voice.${language}` }, (what) => act(what, language));
    return (setup: VoiceSetup): void => row.show(languageLine(api.i18n, setup, language));
  });
  const both = bothRow(api, card, actOnBoth);
  const credits = document.createElement('div');
  credits.className = 'voice-credit-lines';
  credits.append(creditLine(api, api.i18n.t('voice.languages.credits'), CREDITS), both.credits);
  card.block(credits);
  return { element: card.element, show: (setup) => [...rows, both.show].forEach((show) => show(setup)) };
}
