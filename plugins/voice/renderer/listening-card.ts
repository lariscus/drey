// i18n: catalog
/** Settings → Voice → Listening: the speech recognition with what it needs, the language it expects, and the pause that sends. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { LISTENING_LANGUAGES, SEND_PAUSES } from '../shared/listening.js';
import type { VoiceSetup } from '../shared/voice-setup.js';
import { creditLine, installRow } from './install-row.js';
import type { LanguageAct } from './language-line.js';
import { listeningLine } from './listening-line.js';
import type { Ask } from './reading-card.js';

export interface ListeningCard {
  readonly element: HTMLElement;
  /** Changes what is there and keeps every control in its place: it comes several times a second. */
  show(setup: VoiceSetup): void;
}

const CREDITS: Readonly<Record<string, string>> = {
  'program': 'https://github.com/k2-fsa/sherpa-onnx',
  'program-licence': 'https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE',
  'model': 'https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b',
  'model-licence': 'https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b',
};

export function listeningCard(api: DreyPluginApi, ask: Ask, act: (act: LanguageAct) => void): ListeningCard {
  const t = api.i18n.t.bind(api.i18n);
  const card = api.ui.settings.card({ title: t('voice.listening') });
  const install = installRow(api, card, { label: t('voice.listening.recognition'), key: 'voice.listening' }, act);
  const select = card.row({ label: t('voice.listening.language'), key: 'voice.listening.language' }).select({
    value: 'auto',
    options: LISTENING_LANGUAGES.map((language) => ({ value: language, label: t(language === 'auto' ? 'voice.listening.language.auto' : `voice.language.${language}`) })),
    disabled: true,
    onChange: (language) => ask('choose-listening', language),
  });
  const pause = card.row({ label: t('voice.listening.pause'), key: 'voice.listening.pause' }).select({
    value: '2',
    options: SEND_PAUSES.map((seconds) => ({ value: String(seconds), label: seconds === 0 ? t('voice.listening.pause.never') : t('voice.listening.pause.seconds', { seconds }) })),
    disabled: true,
    onChange: (seconds) => ask('choose-pause', Number(seconds)),
  });
  card.block(creditLine(api, t('voice.listening.credits'), CREDITS));
  return {
    element: card.element,
    show: (setup) => {
      install.show(listeningLine(api.i18n, setup));
      const off = setup.listening.state !== 'installed';
      for (const choice of [select, pause]) {
        choice.disabled = off;
        choice.title = off ? t('voice.listening.first_install') : '';
      }
      select.value = setup.listening.language;
      pause.value = String(setup.listening.pause);
    },
  };
}
