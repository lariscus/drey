// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { button, el } from './dom';
import type { SearchSession } from './search-session';

/** The row under the switches while Replace is open: what comes in the place of a match, and *Replace all*. */
export class ReplaceRow {
  readonly element = el('div', 'find-replace');
  private readonly input = el('input', 'find-input');
  private readonly all: HTMLButtonElement;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly session: SearchSession,
    replaceAll: () => void,
    onType: () => void,
  ) {
    const t = api.i18n.t;
    const field = el('div', 'find-field');
    const icon = el('span', 'find-field-icon');
    icon.appendChild(api.ui.icon('replace'));
    this.input.type = 'text';
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    this.input.setAttribute('aria-label', t('search.replace_with'));
    this.input.addEventListener('input', () => {
      session.state.replacement = this.input.value;
      onType();
    });
    field.append(icon, this.input);
    this.all = button('btn', t('search.replace_all'), replaceAll);
    this.element.append(field, this.all);
  }

  /** *Replace all* changes what the list shows, so it waits until the list answers the field and the index holds every note. */
  show(): void {
    const { session, api } = this;
    const { state, prefs } = session;
    this.element.hidden = !prefs.replaceOpen;
    if (this.input.value !== state.replacement) {
      this.input.value = state.replacement;
    }
    const reason =
      state.queryText.trim() === ''
        ? api.i18n.t('search.replace_empty')
        : !session.listIsCurrent()
          ? api.i18n.t('search.replace_waits')
          : state.indexing
            ? api.i18n.t('search.replace_indexing')
            : state.hits.length === 0
              ? api.i18n.t('search.replace_none')
              : '';
    this.all.disabled = reason !== '';
    this.all.title = reason;
  }
}
