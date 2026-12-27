// i18n: catalog
/** Settings → Voice → Languages: a row for each language, with what it needs, how far it is and what can be done. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { SpokenLanguage } from '../shared/spoken-words.js';
import { LANGUAGES, type VoiceSetup } from '../shared/voice-setup.js';
import { languageLine, loads, type LanguageAct } from './language-line.js';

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

export function languagesCard(api: DreyPluginApi, act: Act): LanguagesCard {
  const card = api.ui.settings.card({ title: api.i18n.t('voice.languages') });
  const rows = LANGUAGES.map((language) => {
    const row = card.row({ label: api.i18n.t(`voice.language.${language}`), description: ' ', key: `voice.${language}` });
    return languageRow(api, language, row.element, (label) => row.button({ label, onClick: () => undefined }), act);
  });
  card.block(credits(api));
  return { element: card.element, show: (setup) => rows.forEach((show) => show(setup)) };
}

function languageRow(api: DreyPluginApi, language: SpokenLanguage, row: HTMLElement, button: (label: string) => HTMLButtonElement, act: Act): (setup: VoiceSetup) => void {
  row.classList.add('voice-language');
  const text = row.querySelector<HTMLElement>('.sc-desc')!;
  const bar = document.createElement('div');
  const fill = document.createElement('span');
  bar.className = 'voice-bar';
  bar.append(fill);
  text.after(bar);
  const buttons = [button(''), button('')];
  let acts: readonly LanguageAct[] = [];
  // From the right: the last act keeps its button, and with it the focus.
  const actOf = (index: number): LanguageAct | undefined => acts[acts.length - buttons.length + index];
  buttons.forEach((one, index) => one.addEventListener('click', () => act(actOf(index)!, language)));
  return (setup) => {
    const line = languageLine(api.i18n, setup, language);
    acts = line.acts;
    text.textContent = line.text;
    text.classList.toggle('status-error', line.error);
    bar.dataset['bar'] = line.bar === null ? 'none' : line.bar.stands ? 'stands' : 'moves';
    fill.style.width = `${line.bar?.percent ?? 0}%`;
    buttons.forEach((one, index) => {
      const mine = actOf(index);
      const off = mine !== undefined && loads(mine) && line.blocked !== null;
      one.hidden = mine === undefined;
      one.textContent = mine === undefined ? '' : api.i18n.t(`voice.languages.${mine}`);
      one.disabled = off;
      one.title = off ? line.blocked! : '';
    });
  };
}

/** The catalog's line, in which `[name](key)` is a link that opens in the browser. */
function credits(api: DreyPluginApi): HTMLElement {
  const line = document.createElement('span');
  line.className = 'voice-credits';
  for (const part of api.i18n.t('voice.languages.credits').split(/(\[[^\]]+\]\([\w-]+\))/)) {
    const [, name, key] = /^\[(.+)\]\((.+)\)$/.exec(part) ?? [];
    const address = key === undefined ? undefined : CREDITS[key];
    if (name === undefined || address === undefined) {
      line.append(part);
      continue;
    }
    const link = document.createElement('a');
    link.href = address;
    link.textContent = name;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      void api.links.openExternal(address);
    });
    line.append(link);
  }
  return line;
}
