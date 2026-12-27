// i18n: catalog
/** Settings → Voice → Languages: the row of the voice for both languages, its buttons, and whose work it is. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { LANGUAGES, type InstallEnd, type VoiceSetup } from '../shared/voice-setup.js';
import { bothLine, giga } from './both-line.js';
import { creditLine, installRow, type Card } from './install-row.js';
import type { LanguageAct } from './language-line.js';
import type { Voice } from './voice.js';

const CREDITS: Readonly<Record<string, string>> = {
  'program': 'https://github.com/ServeurpersoCom/qwentts.cpp',
  'program-licence': 'https://github.com/ServeurpersoCom/qwentts.cpp/blob/master/LICENSE',
  'model': 'https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base',
  'model-licence': 'https://www.apache.org/licenses/LICENSE-2.0',
};

/** Not in the card while Drey has no such voice to offer. */
export function bothRow(api: DreyPluginApi, card: Card, act: (act: LanguageAct) => void): { readonly credits: HTMLElement; show(setup: VoiceSetup): void } {
  const row = installRow(api, card, { label: api.i18n.t('voice.both'), key: 'voice.both' }, act);
  const credits = creditLine(api, api.i18n.t('voice.both.credits'), CREDITS);
  return {
    credits,
    show: (setup) => {
      const { both } = setup;
      row.element.hidden = credits.hidden = both === null;
      if (both !== null) {
        row.show(bothLine(api.i18n, setup, both));
      }
    },
  };
}

/** `looked`: whether the page is open. */
export async function actOnBoth(api: DreyPluginApi, voice: Voice, what: LanguageAct, looked: () => boolean): Promise<void> {
  const { t } = api.i18n;
  if (what === 'remove') {
    const message = t('voice.both.remove.ask', { size: giga(voice.setup?.both?.takes ?? 0) });
    if (!(await api.ui.confirm({ message, confirmLabel: t('voice.languages.remove'), danger: true }))) {
      return;
    }
    voice.stop();
  }
  const act = what === 'continue' || what === 'again' ? 'install' : what;
  const end = (await api.backend.invoke(`both-${act}`)) as InstallEnd | undefined;
  if (end === 'busy') {
    api.ui.toast({ text: t('voice.languages.busy') });
  } else if (end === 'installed') {
    await voice.look();
    speaks(api, voice, looked());
  }
}

/** A sentence of it where one looks at the page and nothing else is read, else a word. The row says it when the card is too slow. */
function speaks(api: DreyPluginApi, voice: Voice, looked: boolean): void {
  const { setup } = voice;
  if (setup?.both?.state !== 'installed' || setup.both.unfit !== null) {
    return;
  }
  const language = LANGUAGES.find((one) => setup.languages[one].choices.some(({ id, both }) => both && id === setup.languages[one].voice));
  if (looked && !voice.reading && language !== undefined) {
    voice.tryIt(language);
  } else {
    api.ui.toast({ text: api.i18n.t('voice.languages.done', { language: api.i18n.t('voice.both') }) });
  }
}
