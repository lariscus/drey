/** What the composer shows while a plugin writes down what is said: its microphone, the edge of the box, the bars, the words in the empty field. */
import type { ConversationPanelApi } from '../panel-api';
import { el } from './dom';

/** `closing`: the microphone is off, the last words are still to come. */
export type ListeningLook = 'off' | 'loading' | 'on' | 'closing' | 'refused';

/** How much each bar takes of the loudness, so that they look like a voice. */
const BARS = [0.35, 0.75, 1, 0.6, 0.3];

export interface SignParts {
  readonly box: HTMLElement;
  readonly button: HTMLButtonElement;
  readonly spacer: HTMLElement;
  readonly placeholder: HTMLElement;
  /** Whether there is a microphone without a plugin. */
  readonly system: boolean;
  /** Other words stand in the empty field: in a narrow panel they can take two lines. */
  written(): void;
}

export class ListeningSigns {
  private readonly bars = el('span', 'listen-level');
  /** The state in words, for who does not see it. */
  private readonly status = el('span', 'listen-status');
  private look: ListeningLook = 'off';
  /** The field's own words, which come back. */
  private own = '';
  private said: string | null = null;

  constructor(
    private readonly api: Pick<ConversationPanelApi, 'i18n'>,
    private readonly parts: SignParts,
  ) {
    this.status.setAttribute('role', 'status');
    this.bars.hidden = true;
    this.bars.setAttribute('aria-hidden', 'true');
    this.bars.append(
      ...BARS.map((share) => {
        const bar = el('i', '');
        bar.style.setProperty('--share', String(share));
        return bar;
      }),
    );
  }

  /** null: the microphone is the system's, as without a plugin. */
  show(state: { readonly look: ListeningLook; readonly refused: string | null } | null, placeholder: string | null): void {
    const { t } = this.api.i18n;
    const { box, button, spacer } = this.parts;
    const on = state?.look === 'on';
    const runs = on || state?.look === 'loading';
    const waits = state?.look === 'closing';
    box.classList.toggle('listens', on);
    spacer.classList.toggle('has-level', state !== null);
    this.bars.hidden = !on;
    if (state === null) {
      this.bars.remove();
      this.status.remove();
    } else {
      if (this.bars.parentElement === null) {
        spacer.append(this.bars, this.status);
      }
      this.tell(state, placeholder);
    }
    button.hidden = state === null && !this.parts.system;
    button.classList.toggle('on', on);
    button.classList.toggle('missing', state?.look === 'refused' || waits);
    button.title = state === null ? t('conversation.composer.dictate_title') : waits ? t('conversation.composer.listen_closing') : runs ? t('conversation.composer.listen_stop') : state.refused === null ? t('conversation.composer.dictate') : t('conversation.composer.listen_refused', { reason: state.refused });
    button.setAttribute('aria-label', state?.look === 'refused' || waits ? button.title : t('conversation.composer.dictate'));
    if (state === null) {
      button.removeAttribute('aria-pressed');
    } else {
      button.setAttribute('aria-pressed', String(on));
    }
    this.said = placeholder;
    this.write();
  }

  private tell({ look, refused }: { readonly look: ListeningLook; readonly refused: string | null }, words: string | null): void {
    const { t } = this.api.i18n;
    const ended = this.look !== 'off' && look === 'off' ? t('conversation.composer.listen_ended') : null;
    const text = words ?? refused ?? (look === 'closing' ? t('conversation.composer.listen_closing') : ended);
    this.look = look;
    if (text !== null && this.status.textContent !== text) {
      this.status.textContent = text;
    }
  }

  /** What stands in the empty field while nobody dictates. */
  placeholder(text: string): void {
    this.own = text;
    this.write();
  }

  /** From 0 to 1. */
  level(level: number): void {
    this.bars.style.setProperty('--level', String(Math.max(0, Math.min(1, level))));
  }

  private write(): void {
    const text = this.said ?? this.own;
    if (this.parts.placeholder.textContent !== text) {
      this.parts.placeholder.textContent = text;
      this.parts.written();
    }
  }
}
