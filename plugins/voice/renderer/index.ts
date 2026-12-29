// i18n: catalog
import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import type { SoundChunk, SpeakResult } from '../shared/voice.js';
import { SAMPLE_RATE } from '../shared/voice.js';
import type { VoiceSetup } from '../shared/voice-setup.js';
import { Awaited } from './awaited.js';
import { offerDictation } from './dictation.js';
import { Hand } from './hand.js';
import { registerVoiceSettings } from './settings-page.js';
import { SoundQueue } from './sound-queue.js';
import { Speaker } from './speaker.js';
import { whilePiaIsOn } from './pia-on.js';
import { conversationOf, TalkButtons } from './talk-button.js';
import { Voice } from './voice.js';
import { openVoiceSettings, voiceButton } from './voice-button.js';

/** Reads answers aloud and writes down what is said: the window's side has the sound; the programs belong to the main side. */

let voice: Voice | null = null;
let endDictation: (() => void) | null = null;

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    const here = new Voice({
      speaker: (on) => {
        const speaker = new Speaker({
          queue: new SoundQueue(() => new AudioContext({ sampleRate: SAMPLE_RATE })),
          speak: (request) => api.backend.invoke('speak', request) as Promise<SpeakResult>,
          halt: () => void api.backend.invoke('stop').catch(() => undefined),
          ...on,
        });
        api.backend.on('sound', (chunk) => speaker.sound(chunk as SoundChunk));
        return speaker;
      },
      setup: () => api.backend.invoke('setup') as Promise<VoiceSetup>,
      keep: (on) => void api.settings.set('readAnswers', on),
      tell: (words) => api.ui.toast({ text: words === '' ? api.i18n.t('voice.failed') : api.i18n.t('voice.failed_why', { words }), kind: 'error' }),
      silent: () => conversation.end(),
    });
    const hand = new Hand();
    const conversation = conversationOf(api, here, () => hand.last);
    const talk = new TalkButtons(api, here, conversation);
    voice = here;
    api.backend.on('setup', (setup) => here.know(setup as VoiceSetup));
    api.backend.on('both-passed', (why) => api.ui.toast({ text: api.i18n.t(`voice.both.${why as 'ended' | 'unsaid' | 'behind'}`), kind: 'error' }));
    api.backend.on('sleep', () => here.stop());
    const awaited = new Awaited(here, (begins) => void api.backend.invoke('prepare', begins).catch(() => undefined));
    api.conversations.registerStrip(voiceButton(api, here, awaited), 'composer');
    api.conversations.registerStrip(talk.strip, 'composer');
    const offered = offerDictation(api, here, conversation);
    endDictation = () => (offered(), hand.off());
    registerVoiceSettings(api, here);
    whilePiaIsOn(api, () => [
      api.commands.register({
        id: 'voice.readAnswers',
        label: api.i18n.t('voice.command'),
        run: () => (here.setup?.fault != null ? openVoiceSettings(api) : here.press()),
      }),
      api.commands.register({ id: 'voice.talk', label: api.i18n.t('voice.talk.command'), run: () => talk.command() }),
    ], () => {
      conversation.end();
      here.stop();
    });
    void api.settings
      .get<boolean>('readAnswers')
      .then((on) => here.start(on === true))
      .catch((error: unknown) => console.warn('the voice cannot be set up:', error));
  },
  deactivate() {
    endDictation?.();
    voice?.stop();
    voice = endDictation = null;
  },
};

export default plugin;
