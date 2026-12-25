import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { FoundComponent } from '../shared/messages';
import { button, el, named } from './dom';

export interface FindActions {
  search(letters: string): Promise<readonly FoundComponent[]>;
  show(id: string): void;
}

/** One row for each component, with the file it stands in. */
export const componentList = (found: readonly FoundComponent[], show: (id: string) => void): HTMLElement =>
  el('div', 'architecture-found', ...found.map(({ id, name, file }) => button('architecture-row', () => show(id), named('strong', '', name), named('span', 'architecture-path', file))));

/** *Find a component*: any component of the code, by letters of its name. */
export class Find {
  readonly element: HTMLElement;
  private readonly field = el('input', 'architecture-search');
  private readonly found = el('div', '');
  private asked = 0;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly actions: FindActions,
  ) {
    const name = api.i18n.t('architecture.bar.search');
    this.field.type = 'search';
    this.field.placeholder = name;
    this.field.setAttribute('aria-label', name);
    this.field.addEventListener('input', () => void this.search());
    this.field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === 'ArrowDown') {
        event.preventDefault();
        this.found.querySelector('button')?.[event.key === 'Enter' ? 'click' : 'focus']();
      }
    });
    this.element = el('div', 'architecture-find', this.field, this.found);
  }

  /** Searching needs facts. */
  setReady(isReady: boolean): void {
    this.field.disabled = !isReady;
    this.field.title = isReady ? '' : this.api.i18n.t('architecture.bar.no_facts');
  }

  focus(): void {
    this.field.focus();
  }

  clear(): void {
    this.asked += 1;
    this.field.value = '';
    this.found.replaceChildren();
  }

  private async search(): Promise<void> {
    const asked = (this.asked += 1);
    const letters = this.field.value.trim();
    if (letters === '') {
      this.found.replaceChildren();
      return;
    }
    const found = await this.actions.search(letters);
    if (asked === this.asked) {
      const { t } = this.api.i18n;
      const head = found.length === 0 ? t('architecture.bar.search_none') : t('architecture.details.found', { n: found.length });
      this.found.replaceChildren(el('p', 'architecture-quiet', head), componentList(found, (id) => this.actions.show(id)));
    }
  }
}
