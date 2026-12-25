import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Sought } from '../shared/messages';
import { button, el } from './dom';
import type { PagePanel } from './page-panel';
import type { ShownChange } from './session';

type Tab = 'page' | 'details';

/** Beside the picture while a change is on screen: the page with its new text, or the way and the details of what is picked. */
export class Beside {
  readonly head = el('div', 'architecture-beside-head');
  private tab: Tab = 'page';
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private change: ShownChange | null = null;
  /** What the page was asked for last, and in which state of the code. */
  private asked = '';
  private last: Sought | null = null;

  constructor(
    api: DreyPluginApi,
    private readonly page: PagePanel,
    private readonly onTurn: () => void,
  ) {
    const { t } = api.i18n;
    const group = el('div', 'seg', this.tabOf('page', t('architecture.beside.page')), this.tabOf('details', t('architecture.beside.details')));
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('architecture.beside.label'));
    this.head.append(group, page.tools);
  }

  get isPage(): boolean {
    return this.change !== null && this.tab === 'page';
  }

  turnTo(tab: Tab): void {
    this.tab = tab;
    this.onTurn();
  }

  /** `hasPages`: the change has new texts for pages; without one its details come first. */
  draw(change: ShownChange | null, hasPages: boolean): void {
    if (change !== this.change) {
      this.page.clear();
      [this.change, this.asked, this.last, this.tab] = [change, '', null, hasPages ? 'page' : 'details'];
    }
    this.head.hidden = change === null;
    this.page.setOn(this.isPage);
    this.tabs.forEach((node, tab) => node.setAttribute('aria-pressed', String(tab === this.tab)));
  }

  /** Brings the page to what is picked; at first to the first place that changes. The same thing in the same state of the code is not asked for twice. */
  find(picked: Sought | null, state: string): void {
    const sought = picked ?? this.last ?? { names: [], about: [] };
    const asked = JSON.stringify([sought, state]);
    if (this.change !== null && asked !== this.asked) {
      [this.asked, this.last] = [asked, sought];
      void this.page.show(sought, this.change.text);
    }
  }

  private tabOf(tab: Tab, name: string): HTMLElement {
    const node = button('architecture-switch', () => this.turnTo(tab), name);
    node.dataset['architectureKey'] = `beside|${tab}`;
    this.tabs.set(tab, node);
    return node;
  }
}
