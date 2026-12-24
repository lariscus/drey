/**
 * The plugins' strips above the conversation on screen (SDK 1.174, `conversations.registerStrip`): the Assistant's door
 * to the open document's chats. Each gets an element of its own; the panel takes them away while the chat list is open.
 */
import type { ConversationScreen, ConversationStrip } from '../../../../shared/plugin-api/renderer';
import type { ConversationHostParts } from '../conversation-parts.service';
import { el } from './dom';
import type { TargetController } from './targets';
import { MODEL_TARGET } from './targets-model';

export class Strips {
  readonly node = el('div', 'conversation-strips');
  private readonly drawn = new Map<ConversationStrip, { readonly node: HTMLElement; readonly stop: () => void }>();
  private readonly off: () => void;
  private readonly screen: ConversationScreen;

  constructor(
    private readonly parts: ConversationHostParts,
    targets: TargetController,
  ) {
    this.screen = {
      targetId: () => (targets.activeId() === MODEL_TARGET ? null : targets.activeId()),
      onChange: (listener) => targets.subscribe(listener),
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
    const strips = this.parts.strips();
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
    const node = el('div', 'conversation-strip');
    this.node.appendChild(node);
    try {
      this.drawn.set(strip, { node, stop: strip(node, this.screen) });
    } catch (error) {
      node.remove();
      console.warn('a conversation strip failed:', error);
    }
  }
}
