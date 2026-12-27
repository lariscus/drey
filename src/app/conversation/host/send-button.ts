/**
 * The composer's primary button (req-464, owner request 2026-11-22): Send, and Stop while a turn runs that can be
 * stopped and the input is empty -- one place to stop a turn, the same button. Text in the composer makes it Send
 * again (the message queues for the turn, `composer-send.ts`); clearing the text brings Stop back, and
 * so does a Stop that gave a waiting message back, until that text is edited. A conversation
 * that works and cannot be stopped rests the button, disabled, while there is nothing to send.
 */
import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { icon } from './dom';

export type SendButtonMode = 'send' | 'stop' | 'busy';

export interface SendButtonInput {
  /** The conversation works (`targets.busy()`). */
  readonly busy: boolean;
  /** What it does can be stopped (`targets.stoppable()`, req-878). */
  readonly stops: boolean;
  /** The composer holds text to send (whitespace and words a Stop just gave back do not count). */
  readonly hasText: boolean;
}

/** What the button is now. */
export function sendButtonMode({ busy, stops, hasText }: SendButtonInput): SendButtonMode {
  if (!busy || hasText) {
    return 'send';
  }
  return stops ? 'stop' : 'busy';
}

/** Draws `mode` on the button; redraws the glyph only when the mode changes. */
export function applySendButton(
  button: HTMLButtonElement,
  mode: SendButtonMode,
  onTarget: boolean,
  i18n: Pick<DreyPluginApi['i18n'], 't'>,
): void {
  const label =
    mode === 'stop'
      ? i18n.t('conversation.composer.stop')
      : i18n.t(onTarget ? 'conversation.composer.send_message' : 'conversation.composer.send_question');
  button.disabled = mode === 'busy';
  button.classList.toggle('stop', mode === 'stop');
  button.setAttribute('aria-label', label);
  button.title = label;
  const glyph = mode === 'stop' ? 'stop' : 'send';
  if (button.dataset['glyph'] !== glyph) {
    button.dataset['glyph'] = glyph;
    // Beside it stands the ring of a pause.
    button.querySelector(':scope > .send-glyph')?.remove();
    const node = icon(glyph);
    node.classList.add('send-glyph');
    button.prepend(node);
  }
}
