// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { el } from './dom';
import type { SearchPrefs } from './search-prefs';

type SwitchKey = 'matchCase' | 'wholeWord' | 'regex' | 'replaceOpen';

/** The four switches at the right of the scope row: `Aa`, `ab`, `.*` and Replace. */
export class SearchSwitches {
  private readonly buttons: ReadonlyMap<SwitchKey, HTMLButtonElement>;

  constructor(
    private readonly api: DreyPluginApi,
    onToggle: (key: SwitchKey) => void,
  ) {
    const t = api.i18n.t;
    const make = (key: SwitchKey, label: string, face: Node): [SwitchKey, HTMLButtonElement] => {
      const button = el('button', 'icon-btn');
      button.type = 'button';
      button.title = label;
      button.setAttribute('aria-label', label);
      button.appendChild(face);
      button.addEventListener('click', () => onToggle(key));
      return [key, button];
    };
    this.buttons = new Map([
      make('matchCase', t('search.menu.match_case'), el('span', 'find-glyph', 'Aa')), // i18n-ignore: a sign
      make('wholeWord', t('search.menu.whole_word'), el('span', 'find-glyph word', 'ab')), // i18n-ignore: a sign
      make('regex', t('search.menu.regex'), el('span', 'find-glyph', '.*')), // i18n-ignore: a sign
      make('replaceOpen', t('search.replace'), api.ui.icon('replace')),
    ]);
  }

  elements(): HTMLElement[] {
    return [...this.buttons.values()];
  }

  /** Replace needs something to find; while it is open it can always be closed. */
  show(prefs: SearchPrefs, hasQuery: boolean): void {
    for (const [key, button] of this.buttons) {
      button.setAttribute('aria-pressed', String(prefs[key]));
      button.title = this.tip(button.ariaLabel ?? '', prefs[key]);
    }
    const replace = this.buttons.get('replaceOpen')!;
    replace.disabled = !hasQuery && !prefs.replaceOpen;
    if (replace.disabled) {
      replace.title = this.api.i18n.t('search.replace_empty');
    }
  }

  /** The colour of its lines is all that shows a switch is on, so its tooltip says it too. */
  private tip(label: string, isOn: boolean): string {
    return isOn ? this.api.i18n.t('search.switch_on', { label }) : label;
  }
}
