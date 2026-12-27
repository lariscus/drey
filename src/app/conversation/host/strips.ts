/**
 * The plugins' strips above the conversation on screen (SDK 1.174, `conversations.registerStrip`): the Assistant's door
 * to the open document's chats. Each gets an element of its own; the panel takes them away while the chat list is open.
 * Those of the place `composer` (SDK 1.234) stand in the composer's tool row and stay.
 */
import type { ConversationScreen, ConversationStrip, ConversationStripPlace } from '../../../../shared/plugin-api/renderer';
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ComposerTalk } from './composer-talk';
import { el } from './dom';
import type { ScreenAnswers } from './screen-answer';
import type { TargetController } from './targets';
import { MODEL_TARGET } from './targets-model';

export class Strips {
  readonly node: HTMLElement;
  private readonly drawn = new Map<ConversationStrip, { readonly node: HTMLElement; readonly stop: () => void }>();
  private readonly off: () => void;
  private readonly screen: ConversationScreen;

  constructor(
    private readonly parts: ConversationHostParts,
    targets: TargetController,
    answers: ScreenAnswers,
    private readonly place: ConversationStripPlace = 'thread',
    talk: ComposerTalk | null = null,
  ) {
    this.node = place === 'thread' ? el('div', 'conversation-strips') : el('span', 'composer-strips');
    this.screen = {
      targetId: () => (targets.activeId() === MODEL_TARGET ? null : targets.activeId()),
      onChange: (listener) => {
        const offs = [targets.subscribe(listener), answers.onLeave(listener), ...(talk === null ? [] : [talk.onChange(listener)])];
        return () => offs.forEach((off) => off());
      },
      answer: () => answers.answer(),
      ...(talk === null ? {} : { talk }),
    };
    this.off = parts.onChange(() => this.follow());
    this.follow();
  }

  show(on: boolean): void {
    this.node.hidden = !on;
  }

  destroy(): void {
    this.off();
    this.drawn.forEach(({ stop }) => stop());
    this.drawn.clear();
    this.node.replaceChildren();
  }

  private follow(): void {
    const strips = this.parts.strips(this.place);
    for (const [strip, one] of [...this.drawn]) {
      if (!strips.includes(strip)) {
        one.stop();
        one.node.remove();
        this.drawn.delete(strip);
      }
    }
    for (const strip of strips) {
      if (!this.drawn.has(strip)) {
        this.draw(strip);
      }
    }
  }

  private draw(strip: ConversationStrip): void {
    const node = this.place === 'thread' ? el('div', 'conversation-strip') : el('span', 'composer-strip');
    this.node.appendChild(node);
    try {
      this.drawn.set(strip, { node, stop: strip(node, this.screen) });
    } catch (error) {
      node.remove();
      console.warn('a conversation strip failed:', error);
    }
  }
}
