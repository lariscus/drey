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

/**
 * Whether the programs of one shell may write to the clipboard: asked at the first write, and the answer holds until
 * the shell ends. The question stands in the pane and takes no focus: a program chooses the moment, so a key the owner
 * is just typing must not answer it.
 */
export class ClipboardAsk {
  private answer: Promise<boolean> | null = null;
  private refuse: () => void = () => undefined;
  private shell = 0;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly place: HTMLElement,
    private readonly profile: string,
  ) {}

  async allows(text: string): Promise<boolean> {
    const shell = this.shell;
    const choice = await programClipboard(this.api).catch(() => 'never' as const);
    if (choice !== 'ask' || shell !== this.shell) {
      return choice === 'allow' && shell === this.shell;
    }
    return (this.answer ??= this.ask(text));
  }

  /** The shell ended or another starts: an open question is refused, and the next shell is asked about anew. */
  reset(): void {
    this.shell += 1;
    this.refuse();
    this.answer = null;
  }

  private ask(text: string): Promise<boolean> {
    const t = this.api.i18n.t.bind(this.api.i18n);
    const card = document.createElement('div');
    card.className = 'term-ask';
    card.setAttribute('role', 'group');
    const question = document.createElement('div');
    question.textContent = t('terminal.clipboard.question', { profile: this.profile });
    card.setAttribute('aria-label', question.textContent);
    const shown = document.createElement('pre');
    shown.className = 'term-shown';
    shown.tabIndex = 0;
    shown.textContent = visibleText(text);
    const actions = document.createElement('div');
    actions.className = 'term-ask-actions';
    card.append(question, shown, actions);
    this.place.append(card);
    return new Promise((resolve) => {
      const settle = (allowed: boolean): void => {
        card.remove();
        this.refuse = () => undefined;
        resolve(allowed);
      };
      this.refuse = () => settle(false);
      for (const [key, allowed] of [['terminal.clipboard.refuse', false], ['terminal.clipboard.allow', true]] as const) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn';
        button.classList.toggle('quiet', !allowed);
        button.textContent = t(key);
        button.addEventListener('click', () => settle(allowed));
        actions.append(button);
      }
    });
  }
}
