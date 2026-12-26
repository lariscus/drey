// i18n: catalog
import type { DreyPluginApi, TerminalHandle, TerminalSearchResults } from '../../../shared/plugin-api/renderer';
import type { MessageKey } from '../../../shared/i18n';

/** A longer selection is no word to look for. */
const LONGEST_TERM = 200;

/**
 * The find bar of one pane, with the keys of the editor's: Enter and F3 go to the next hit, with Shift to the previous
 * one, Escape closes. It lies over the top right corner of the output, which never moves for it; the terminal scrolls
 * a hit out from under it. Typing starts at the newest hit, for that is where the owner looks.
 */
export class FindBar {
  readonly element: HTMLElement;
  private readonly field: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly previous: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly matchCase: HTMLButtonElement;
  private readonly regex: HTMLButtonElement;
  private readonly stop: () => void;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly terminal: TerminalHandle,
  ) {
    this.element = document.createElement('div');
    this.element.className = 'term-find';
    this.element.setAttribute('role', 'search');
    this.element.hidden = true;
    this.field = document.createElement('input');
    this.field.type = 'text';
    this.field.className = 'term-find-field';
    this.field.spellcheck = false;
    this.field.setAttribute('aria-label', api.i18n.t('terminal.action.find'));
    this.field.addEventListener('input', () => this.search('previous'));
    this.count = document.createElement('span');
    this.count.className = 'term-find-count';
    this.count.setAttribute('role', 'status');
    this.previous = this.button('terminal.find.previous', api.ui.icon('chevron-up'), () => this.search('previous'));
    this.next = this.button('terminal.find.next', api.ui.icon('chevron-down'), () => this.search('next'));
    this.matchCase = this.toggle('terminal.find.case', 'Aa');
    this.regex = this.toggle('terminal.find.regex', '.*');
    const close = this.button('terminal.find.close', api.ui.icon('x'), () => this.close());
    close.title = api.i18n.t('terminal.find.close_title');
    this.element.append(this.field, this.count, this.matchCase, this.regex, this.previous, this.next, close);
    this.element.addEventListener('keydown', (event) => this.onKey(event));
    this.stop = terminal.onSearchResults((results) => this.show(results));
    this.show({ count: 0, index: null, more: false });
  }

  /** Opens it, or goes back into its field; a selected word becomes what is looked for. */
  open(): void {
    const selected = this.terminal.selection();
    if (selected.trim() !== '' && selected.length <= LONGEST_TERM && !/[\r\n]/.test(selected) && this.regex.ariaPressed !== 'true') {
      this.field.value = selected;
    }
    this.element.hidden = false;
    this.field.focus();
    this.field.select();
    this.search('previous');
  }

  close(): void {
    this.element.hidden = true;
    this.terminal.clearSearch();
    this.terminal.focus();
  }

  dispose(): void {
    this.stop();
    this.element.remove();
  }

  private search(direction: 'next' | 'previous'): void {
    const options = { caseSensitive: this.matchCase.ariaPressed === 'true', regex: this.regex.ariaPressed === 'true' };
    if (direction === 'next') {
      this.terminal.searchNext(this.field.value, options);
    } else {
      this.terminal.searchPrevious(this.field.value, options);
    }
  }

  private show(results: TerminalSearchResults): void {
    const text = this.countText(results);
    this.count.textContent = text;
    const t = this.api.i18n.t.bind(this.api.i18n);
    for (const [button, title] of [[this.previous, 'terminal.find.previous_title'], [this.next, 'terminal.find.next_title']] as const) {
      button.disabled = results.count === 0;
      button.title = results.count === 0 ? text || t('terminal.find.type_first') : t(title);
    }
  }

  private countText({ count, index, more, problem }: TerminalSearchResults): string {
    const t = this.api.i18n.t.bind(this.api.i18n);
    if (this.field.value === '') {
      return '';
    }
    if (problem !== undefined) {
      return t(`terminal.find.${problem}`);
    }
    if (count === 0) {
      return t('terminal.find.none');
    }
    const total = more ? t('terminal.find.or_more', { count }) : t('terminal.find.total', { count });
    return index === null ? total : t('terminal.find.count', { index: index + 1, total });
  }

  private onKey(event: KeyboardEvent): void {
    const step = event.key === 'F3' || (event.ctrlKey && event.key.toLowerCase() === 'g') || (event.key === 'Enter' && event.target === this.field);
    if (step) {
      this.search(event.shiftKey ? 'previous' : 'next');
    } else if (event.key === 'Escape') {
      this.close();
    } else if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f') {
      this.field.focus();
      this.field.select();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  private button(key: MessageKey, content: Node, run: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn';
    button.title = this.api.i18n.t(key);
    button.setAttribute('aria-label', button.title);
    button.append(content);
    button.addEventListener('click', run);
    return button;
  }

  private toggle(key: MessageKey, glyph: string): HTMLButtonElement {
    const button = this.button(key, document.createTextNode(glyph), () => {
      const isOn = button.ariaPressed !== 'true';
      const label = this.api.i18n.t(key);
      button.ariaPressed = String(isOn);
      button.title = isOn ? this.api.i18n.t('terminal.find.switch_on', { label }) : label;
      this.search('previous');
    });
    button.classList.add('glyph');
    button.ariaPressed = 'false';
    return button;
  }
}
