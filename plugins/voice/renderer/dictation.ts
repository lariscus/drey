// i18n: catalog
/** Puts the recognition behind the microphone of the message field, as long as it is installed. */
import type { DictationSource, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { HeardWord, ListenAnswer } from '../shared/listening.js';
import type { Conversation } from './conversation.js';
import { Listening, type ListeningWords } from './listening.js';
import { openMicrophone } from './microphone.js';
import type { Voice } from './voice.js';

const wordsOf = ({ i18n, ui }: DreyPluginApi): ListeningWords => ({
  fault: (fault) => i18n.t(`voice.listening.fault.${fault}`),
  noMicrophone: i18n.t('voice.listening.no_microphone'),
  notOpened: i18n.t('voice.listening.not_opened'),
  silence: () => void ui.toast({ text: i18n.t('voice.listening.silence'), icon: 'mic' }),
  broken: () => void ui.toast({ text: i18n.t('voice.listening.broken'), kind: 'error' }),
  failed: (reason) => void ui.toast({ text: reason, kind: 'error' }),
});

/** The returned function ends listening, and with it the microphone. */
export function offerDictation(api: DreyPluginApi, voice: Voice, conversation: Conversation): () => void {
  const send = (method: string, payload: unknown): void => void api.backend.invoke(method, payload).catch(() => undefined);
  const listening = new Listening({
    open: openMicrophone,
    listen: (run) => api.backend.invoke('listen', run) as Promise<ListenAnswer>,
    hear: (sound) => send('hear', sound),
    finish: (run) => send('listen-finish', run),
    visible: () => document.visibilityState === 'visible',
    words: wordsOf(api),
  });
  const ready = (): boolean => voice.setup?.listening.state === 'installed';
  const source: DictationSource = {
    ready,
    onChange: (listener) => {
      let before = ready();
      return voice.subscribe(() => {
        if (ready() !== before) {
          before = ready();
          listener();
        }
      });
    },
    start: (on) => {
      // The microphone would hear the voice.
      voice.hush(true);
      const talk = conversation.heard();
      return listening.start({
        ...on,
        words: (text) => (on.words(text), talk?.words(text)),
        pause: (seconds) => talk?.pause(seconds),
        ended: (end) => (voice.hush(listening.open), on.ended(end), talk?.ended(end)),
      });
    },
  };
  api.conversations.registerDictation(source);
  api.backend.on('heard', (word) => listening.heard(word as HeardWord));
  const away = (): void => {
    conversation.end();
    listening.finish();
  };
  api.backend.on('away', away);
  const hidden = (): void => {
    if (document.visibilityState === 'hidden') {
      away();
    }
  };
  document.addEventListener('visibilitychange', hidden);
  return () => {
    document.removeEventListener('visibilitychange', hidden);
    away();
  };
}
