// i18n: catalog
/** Settings → Voice → Languages: the row of the voice for both languages, its buttons, and whose work it is. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { InstallEnd, VoiceSetup } from '../shared/voice-setup.js';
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

export async function actOnBoth(api: DreyPluginApi, voice: Voice, what: LanguageAct): Promise<void> {
  const { t } = api.i18n;
  if (what === 'remove') {
    const message = t('voice.both.remove.ask', { size: giga(voice.setup?.both?.takes ?? 0) });
    if (!(await api.ui.confirm({ message, confirmLabel: t('voice.languages.remove'), danger: true }))) {
      return;
    }
    voice.stop();
  }
  if (((await api.backend.invoke(`both-${what}`)) as InstallEnd | undefined) === 'busy') {
    api.ui.toast({ text: t('voice.languages.busy') });
  }
}
