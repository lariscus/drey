// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { visibleText } from '../../../shared/visible-text';
import { TERMINAL_SETTINGS } from '../shared/settings-keys';

/** What Settings → Terminal says about a program that writes to the clipboard. */
export const PROGRAM_CLIPBOARD = ['ask', 'allow', 'never'] as const;
export type ProgramClipboard = (typeof PROGRAM_CLIPBOARD)[number];

export async function programClipboard(api: DreyPluginApi): Promise<ProgramClipboard> {
  const saved = await api.settings.get<unknown>(TERMINAL_SETTINGS.programClipboard);
  return PROGRAM_CLIPBOARD.find((choice) => choice === saved) ?? 'ask';
}

/** So much of the text the card shows; how much follows is said below it. */
const SHOWN = 2000;

type Card = 'question' | 'missed';
const BUTTONS = {
  question: { no: 'terminal.clipboard.refuse', yes: 'terminal.clipboard.allow' },
  missed: { no: 'terminal.clipboard.dismiss', yes: 'terminal.clipboard.copy' },
} as const;

/**
 * Whether the programs of one shell may write to the clipboard: asked at the first write, and the answer holds until
 * the shell ends. The question stands in the pane and takes no focus: a program chooses the moment, so a key the owner
 * is just typing must not answer it. The system takes nothing from a window in the background; the pane says so then
 * and offers the text, for by now he may have copied something else.
 */
export class ClipboardAsk {
  /** Counts the shells; `open` while one runs. What an ended shell printed asks and writes nothing. */
  private shell = 0;
  private open = false;
  private answer: boolean | null = null;
  /** The newest write that waits for the owner; an older one is given up. */
  private waiting: { readonly settle: (allowed: boolean) => void } | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly place: HTMLElement,
    private readonly profile: string,
    /** The owner pressed a button of the card. */
    private readonly answered: () => void,
  ) {}

  /** A shell starts: it is asked about anew. */
  start(): void {
    this.stop();
    this.open = true;
  }

  stop(): void {
    this.shell += 1;
    this.open = false;
    this.answer = null;
    this.waiting?.settle(false);
  }

  async allows(text: string): Promise<boolean> {
    const { shell } = this;
    if (!this.open) {
      return false;
    }
    const choice = await programClipboard(this.api).catch(() => 'never' as const);
    if (shell !== this.shell || choice === 'never' || (choice === 'ask' && this.answer === false)) {
      return false;
    }
    if (choice === 'ask' && this.answer === null) {
      return this.ask('question', text);
    }
    return document.hasFocus() || this.ask('missed', text);
  }

  private ask(kind: Card, text: string): Promise<boolean> {
    this.waiting?.settle(false);
    return new Promise((resolve) => {
      const card = this.draw(kind, text, (allowed) => {
        if (kind === 'question') {
          this.answer = allowed;
        }
        settle(allowed);
        this.answered();
      });
      const settle = (allowed: boolean): void => {
        card.remove();
        this.waiting = null;
        resolve(allowed);
      };
      this.waiting = { settle };
      this.place.append(card);
    });
  }

  private draw(kind: Card, text: string, press: (allowed: boolean) => void): HTMLElement {
    const t = this.api.i18n.t.bind(this.api.i18n);
    const card = document.createElement('div');
    card.className = 'term-ask';
    card.setAttribute('role', 'group');
    const question = document.createElement('div');
    question.textContent = t(`terminal.clipboard.${kind}`, { profile: this.profile });
    card.setAttribute('aria-label', question.textContent);
    const shown = document.createElement('pre');
    shown.className = 'term-shown';
    shown.tabIndex = 0;
    shown.textContent = visibleText(text.slice(0, SHOWN));
    card.append(question, shown);
    if (text.length > SHOWN) {
      const rest = document.createElement('div');
      rest.textContent = t('terminal.clipboard.rest', { n: text.length - SHOWN });
      card.append(rest);
    }
    const actions = document.createElement('div');
    actions.className = 'term-ask-actions';
    for (const [key, allowed] of [[BUTTONS[kind].no, false], [BUTTONS[kind].yes, true]] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.classList.toggle('quiet', !allowed);
      button.textContent = t(key);
      button.addEventListener('click', () => press(allowed));
      actions.append(button);
    }
    card.append(actions);
    return card;
  }
}
