import type { ChangedPageHandle, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Place, PlaceRequest, Sought } from '../shared/messages';
import { button, el } from './dom';

export type AskPlace = (request: Omit<PlaceRequest, 'root'>) => Promise<Place | null>;

/** While a change is on screen: the architecture page that speaks of what was clicked, at that place, with the words of the change in it. */
export class PagePanel {
  readonly element = el('div', 'architecture-page');
  /** The steps between the changes and the switch *Changes | Final*, for the row above. */
  readonly tools = el('div', 'architecture-page-tools');
  private readonly head = el('div', 'architecture-page-head');
  private readonly why = el('p', 'architecture-why');
  private readonly body = el('div', 'architecture-page-body');
  private shown: { readonly words: string; readonly handle: ChangedPageHandle } | null = null;
  /** The reader's choice between *Changes* and *Final* goes with him from page to page. */
  private isFinal = false;
  private isOn = true;
  private asked = 0;
  /** What was gone to last: the same place is not gone to again, so that a reader stays where he has scrolled. */
  private gone = '';

  constructor(
    private readonly api: DreyPluginApi,
    private readonly ask: AskPlace,
  ) {
    this.why.setAttribute('role', 'status');
    this.element.append(this.why, this.head, this.body);
    this.say('');
  }

  /** `change` is the text of the change. Where no page speaks of what is sought, the page on screen stays, and a line says so. */
  async show(sought: Sought, change: string, page: string | null = null): Promise<void> {
    const asked = (this.asked += 1);
    const place = await this.ask({ ...sought, change, page }).catch((error: unknown) => {
      console.error('[architecture]', error);
      return null;
    });
    if (asked !== this.asked) {
      return;
    }
    const choose = (path: string): void => void this.show(sought, change, path);
    if (place !== null && place.notCompared !== null) {
      this.drawLost(place.pages, place.notCompared, choose);
      return;
    }
    if (place === null || place.page === null) {
      this.say(this.whyNone(place, sought));
      return;
    }
    this.say('');
    this.draw(place, place.page, choose);
    const goal = JSON.stringify([sought, change, place.page.path]);
    if (goal !== this.gone && this.shown?.handle.goTo(sought.names) === false) {
      this.body.scrollTop = 0;
    }
    this.gone = goal;
  }

  /** While something else stands in its place, its tools rest. */
  setOn(isOn: boolean): void {
    this.isOn = isOn;
    this.element.hidden = !isOn;
    this.tools.title = isOn ? '' : this.api.i18n.t('architecture.beside.tools_off');
    [...this.tools.children].forEach((node) => ((node as HTMLElement).inert = !isOn));
  }

  /** There is no change any more, or another one. */
  clear(): void {
    this.asked += 1;
    this.body.replaceChildren();
    this.shown?.handle.dispose();
    [this.shown, this.gone, this.isFinal] = [null, '', false];
    this.head.replaceChildren();
    this.tools.replaceChildren();
    this.say('');
  }

  private say(why: string): void {
    this.why.textContent = why;
    this.why.hidden = why === '';
    this.head.hidden = this.head.childElementCount === 0;
  }

  /** Its text of today would pass for the planned one, so the reason stands in its place. */
  private drawLost(pages: Place['pages'], { path, why }: NonNullable<Place['notCompared']>, choose: (path: string) => void): void {
    const title = pages.find((one) => one.path === path)?.title ?? path;
    this.shown?.handle.dispose();
    [this.shown, this.gone, this.isFinal] = [null, '', this.shown?.handle.isFinal ?? this.isFinal];
    this.tools.replaceChildren();
    this.body.replaceChildren(el('ul', 'architecture-page-lost', ...why.map((one) => el('li', '', one))));
    this.drawHead(pages, { path, title }, choose);
    this.say(this.api.i18n.t('architecture.page.not_compared', { name: title }));
  }

  private draw({ pages }: Place, page: NonNullable<Place['page']>, choose: (path: string) => void): void {
    this.drawHead(pages, page, choose);
    const words = JSON.stringify(page);
    if (words === this.shown?.words) {
      return;
    }
    this.isFinal = this.shown?.handle.isFinal ?? this.isFinal;
    this.shown?.handle.dispose();
    const handle = this.api.ui.createChangedPage({ page, isPlanned: true, isFinal: this.isFinal });
    this.tools.replaceChildren(handle.takeTools());
    this.body.replaceChildren(handle.element);
    this.setOn(this.isOn);
    [this.shown, this.gone] = [{ words, handle }, ''];
  }

  /** The name of the page stands there only where there is a choice; else the page begins with it. */
  private drawHead(pages: Place['pages'], page: Place['pages'][number], choose: (path: string) => void): void {
    const open = button('btn', () => {
      this.api.ui.openPanelMenu(open, pages.map((one) => ({ kind: 'check', label: one.title, checked: one.path === page.path, run: () => choose(one.path) })));
    }, el('span', 'architecture-page-title', page.title), this.api.ui.icon('chevron-down', 14));
    open.classList.add('quiet');
    open.title = `${this.api.i18n.t('architecture.page.choose', { n: pages.length })}\n${page.path}`;
    this.head.replaceChildren(...(pages.length > 1 ? [open] : []));
    this.head.hidden = pages.length < 2;
  }

  private whyNone(place: Place | null, { about, names }: Sought): string {
    const { t } = this.api.i18n;
    if (place === null) {
      return t('architecture.page.failed');
    }
    if (names.length === 0) {
      return t('architecture.page.none_change');
    }
    return place.hasPages ? t('architecture.page.none', { name: about[0] ?? '' }) : t('architecture.page.no_pages');
  }
}
