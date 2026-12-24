// i18n: catalog
import type { FindScope, PluginI18nApi } from '../../../shared/plugin-api/renderer';

const SCOPES: readonly FindScope[] = ['file', 'vault', 'all'];

/** The scope as three words, one of them chosen: a radio group, one Tab stop, arrow keys inside. */
export class LookInRow {
  readonly element = document.createElement('div');
  private readonly buttons: ReadonlyMap<FindScope, HTMLButtonElement>;

  constructor(
    private readonly t: PluginI18nApi['t'],
    private readonly onPick: (scope: FindScope) => void,
  ) {
    this.element.className = 'find-scope';
    this.element.setAttribute('role', 'radiogroup');
    this.element.setAttribute('aria-label', t('search.menu.look_in'));
    this.buttons = new Map(SCOPES.map((scope) => [scope, this.button(scope)]));
    this.element.append(...this.buttons.values());
    this.element.addEventListener('keydown', (event) => this.onKey(event));
  }

  show(scope: FindScope, withNotes: boolean): void {
    for (const [id, button] of this.buttons) {
      const chosen = id === scope;
      button.setAttribute('aria-checked', String(chosen));
      button.tabIndex = chosen ? 0 : -1;
    }
    this.name('vault', this.t(withNotes ? 'search.scope.vault_notes' : 'search.scope.vault'));
  }

  private button(scope: FindScope): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'find-scope-word';
    button.setAttribute('role', 'radio');
    button.dataset['scope'] = scope;
    if (scope === 'all') {
      // The long word gives way to the short one in a narrow dock (find-header.css).
      button.append(word('find-scope-long', this.t('search.scope.word.all')), word('find-scope-short', this.t('search.scope.word.all_short')));
    } else {
      button.textContent = this.t(scope === 'file' ? 'search.scope.word.file' : 'search.scope.word.vault');
    }
    const title = this.t(scope === 'all' ? 'search.scope.all' : scope === 'file' ? 'search.scope.file' : 'search.scope.vault');
    button.title = title;
    button.setAttribute('aria-label', title);
    button.addEventListener('click', () => this.onPick(scope));
    return button;
  }

  private name(scope: FindScope, title: string): void {
    const button = this.buttons.get(scope)!;
    button.title = title;
    button.setAttribute('aria-label', title);
  }

  private onKey(event: KeyboardEvent): void {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const at = [...this.buttons.values()].indexOf(event.target as HTMLButtonElement);
    if (step === undefined || at === -1) {
      return;
    }
    event.preventDefault();
    const next = SCOPES[(at + step + SCOPES.length) % SCOPES.length]!;
    this.onPick(next);
    this.buttons.get(next)!.focus();
  }
}

function word(className: string, text: string): HTMLElement {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}
