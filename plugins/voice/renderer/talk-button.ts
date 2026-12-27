// i18n: catalog
/** The button of a conversation by voice, between the loudspeaker and the microphone, and the command that presses it. */
import type { ConversationStrip, DreyPluginApi, ScreenTalk } from '../../../shared/plugin-api/renderer';
import { Conversation } from './conversation.js';
import type { Voice } from './voice.js';
import { openVoiceSettings } from './voice-button.js';

type TalkApi = Pick<DreyPluginApi, 'i18n' | 'ui' | 'commands'>;

/** The panel of the chat, and how long the command waits for it. */
const CHAT = 'assistant';
const REVEAL_MS = 2_000;

export function conversationOf({ i18n: { t }, backend }: Pick<DreyPluginApi, 'i18n' | 'backend'>, voice: Voice, hand: () => number): Conversation {
  return new Conversation({
    voice,
    hand,
    begins: () => void backend.invoke('converse').catch(() => undefined),
    words: { works: t('voice.talk.works'), speaks: t('voice.talk.speaks'), decide: t('voice.talk.decide'), answer: t('voice.talk.answer'), goOn: t('voice.talk.go_on') },
  });
}

export class TalkButtons {
  private readonly screens: ScreenTalk[] = [];
  /** Until when a chat that opens begins the conversation the command asked for. */
  private wanted = 0;

  constructor(
    private readonly api: TalkApi,
    private readonly voice: Voice,
    private readonly conversation: Conversation,
  ) {}

  /** What has to be installed first, as a sentence. */
  private missing(): string | null {
    const { t } = this.api.i18n;
    const { setup } = this.voice;
    if (setup === null) {
      return null;
    }
    return setup.listening.state !== 'installed' ? t('voice.listening.fault.none') : setup.fault !== null ? t(`voice.fault.${setup.fault}`) : null;
  }

  private press(screen: ScreenTalk): void {
    if (this.missing() !== null) {
      openVoiceSettings(this.api);
    } else {
      this.conversation.press(screen);
    }
  }

  /** From anywhere in the window. */
  command(): void {
    const screen = this.screens.at(-1);
    this.api.ui.revealWidget(CHAT);
    if (screen === undefined) {
      this.wanted = Date.now() + REVEAL_MS;
    } else {
      this.press(screen);
    }
  }

  readonly strip: ConversationStrip = (host, screen) => {
    const { talk } = screen;
    if (talk === undefined) {
      return () => undefined;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn talk-button';
    button.append(this.api.ui.icon('audio-lines'));
    button.addEventListener('click', () => this.press(talk));
    host.append(button);
    const draw = (): void => this.draw(button, talk);
    const offs = [
      this.voice.subscribe(draw),
      this.conversation.subscribe(draw),
      screen.onChange(() => {
        if (this.conversation.on(talk)) {
          this.conversation.follow();
        }
        draw();
      }),
    ];
    draw();
    this.screens.push(talk);
    if (Date.now() < this.wanted) {
      this.wanted = 0;
      setTimeout(() => this.press(talk)); // the field is built after its buttons
    }
    return () => {
      offs.forEach((off) => off());
      this.screens.splice(this.screens.indexOf(talk), 1);
      button.remove();
    };
  };

  private draw(button: HTMLButtonElement, talk: ScreenTalk): void {
    const { t } = this.api.i18n;
    const on = this.conversation.on(talk);
    const missing = this.missing();
    const refused = on ? null : talk.refused();
    button.dataset['talk'] = on ? 'on' : missing !== null || refused !== null ? 'missing' : 'off';
    button.title = on ? t('voice.talk.stop') : missing !== null ? t('voice.talk.missing', { reason: missing }) : refused !== null ? t('voice.talk.refused', { reason: refused }) : t('voice.talk');
    // Pressed says on and off, so its name stays.
    button.setAttribute('aria-label', on ? t('voice.talk') : button.title);
    button.setAttribute('aria-pressed', String(on));
  }
}
