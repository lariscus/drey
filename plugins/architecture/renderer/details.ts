import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Doubts, FoundComponent } from '../shared/messages';
import type { Component, Link, Picture } from '../shared/picture';
import type { Chosen } from './canvas';
import { button, el, named, setClosed } from './dom';
import { folderName, subOf, wayName, wayNote } from './words';

export interface DetailsActions {
  /** A picture of its own for a component. */
  show(id: string): void;
  search(letters: string): Promise<readonly FoundComponent[]>;
  doubts(id: string): Promise<Doubts | null>;
}

/** Beside the picture: the search for a component, and what there is to say about what was clicked. */
export class Details {
  readonly element: HTMLElement;
  private readonly field = el('input', 'architecture-search');
  private readonly body = el('div', 'architecture-details-body');
  private asked = 0;
  private last: () => void = () => this.body.replaceChildren();

  constructor(
    private readonly api: DreyPluginApi,
    private readonly actions: DetailsActions,
  ) {
    const name = api.i18n.t('architecture.bar.search');
    this.field.type = 'search';
    this.field.placeholder = name;
    this.field.setAttribute('aria-label', name);
    this.field.addEventListener('input', () => void this.search());
    this.field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === 'ArrowDown') {
        event.preventDefault();
        this.body.querySelector('button')?.[event.key === 'Enter' ? 'click' : 'focus']();
      }
    });
    this.element = el('aside', 'architecture-details', this.field, this.body);
  }

  /** Searching needs facts. */
  setReady(isReady: boolean): void {
    this.field.disabled = !isReady;
    this.field.title = isReady ? '' : this.api.i18n.t('architecture.bar.no_facts');
  }

  show(chosen: Chosen | null, picture: Picture): void {
    this.field.value = '';
    this.asked += 1;
    this.last = () => this.draw(chosen, picture);
    this.last();
  }

  /** There is no picture. What is being searched stays. */
  clear(): void {
    this.last = () => this.body.replaceChildren();
    if (this.field.value === '') {
      this.last();
    }
  }

  private hint(): void {
    this.body.replaceChildren(el('p', 'architecture-quiet', this.api.i18n.t('architecture.details.hint')));
  }

  private async search(): Promise<void> {
    const asked = (this.asked += 1);
    const letters = this.field.value.trim();
    if (letters === '') {
      this.last();
      return;
    }
    const found = await this.actions.search(letters);
    if (asked === this.asked) {
      const { t } = this.api.i18n;
      const head = found.length === 0 ? t('architecture.bar.search_none') : t('architecture.details.found', { n: found.length });
      this.body.replaceChildren(el('p', 'architecture-quiet', head), this.list(found));
    }
  }

  private draw(chosen: Chosen | null, picture: Picture): void {
    if (chosen === null) {
      this.hint();
    } else if (chosen.kind === 'rest') {
      const { side, folder, names } = chosen.rest;
      const { t } = this.api.i18n;
      const place = { folder: folderName(this.api, folder) };
      this.body.replaceChildren(el('h3', '', side === 'left' ? t('architecture.details.rest_left', place) : t('architecture.details.rest_right', place)), this.list(names));
    } else if (chosen.kind === 'link') {
      const link = picture.links.find(({ from, to }) => from === chosen.from && to === chosen.to)!;
      const names = { from: nameIn(picture, link.from), to: nameIn(picture, link.to) };
      const title = this.api.i18n.t(link.planned ? 'architecture.details.link_planned' : 'architecture.details.link', names);
      this.body.replaceChildren(named('strong', 'architecture-details-title', title), this.ways(link));
    } else {
      this.component([...picture.middle, ...picture.left, ...picture.right].find(({ id }) => id === chosen.id)!, picture);
    }
  }

  private component(component: Component, picture: Picture): void {
    const { t } = this.api.i18n;
    const { id, name, file, standing, decides, doesNotDecide } = component;
    const own = button('btn', () => this.actions.show(id), t('architecture.details.own'));
    const isOwn = picture.middle.length === 1 && picture.middle[0]!.id === id;
    setClosed(own, '', standing !== 'code' ? t('architecture.details.own_none') : isOwn ? t('architecture.details.own_now') : null);
    const sub = subOf(this.api, component);
    const doubts = el('div', '');
    const said = (label: string, text: string): readonly Node[] => (text === '' ? [] : [el('h4', '', label), el('p', '', text)]);
    this.body.replaceChildren(
      named('strong', 'architecture-details-title', name),
      ...(sub.isFile ? [] : [el('p', 'architecture-quiet', sub.text)]),
      ...(file === null ? [] : [named('code', 'architecture-path', file)]),
      own,
      ...said(t('architecture.details.decides'), decides),
      ...said(t('architecture.details.not_decides'), doesNotDecide),
      ...this.partners(t('architecture.details.uses'), picture, picture.links.filter(({ from }) => from === id), ({ to }) => to),
      ...this.partners(t('architecture.details.used'), picture, picture.links.filter(({ to }) => to === id), ({ from }) => from),
      doubts,
    );
    if (standing === 'code') {
      void this.actions.doubts(id).then((found) => doubts.replaceChildren(...this.doubtsOf(found)));
    }
  }

  private partners(label: string, picture: Picture, links: readonly Link[], other: (link: Link) => string): readonly Node[] {
    return links.length === 0 ? [] : [el('h4', '', label), ...links.map((link) => el('div', 'architecture-partner', named('span', '', nameIn(picture, other(link))), this.ways(link)))];
  }

  private ways({ ways, planned }: Link): HTMLElement {
    const rows = ways.map((way) => {
      const note = wayNote(this.api, way, planned);
      return el('li', way.mark === null ? '' : `is-${way.mark}`, named(way.name === '' ? 'span' : 'code', '', wayName(this.api, way)), note === null ? null : el('span', 'architecture-quiet', ` ${note}`));
    });
    return el('ul', 'architecture-ways', ...rows);
  }

  private doubtsOf(doubts: Doubts | null): readonly Node[] {
    const { t } = this.api.i18n;
    return [
      ...(doubts === null || doubts.calls === 0 ? [] : [el('p', 'architecture-quiet', t('architecture.details.doubt_calls', { n: doubts.calls }))]),
      ...(doubts?.template === true ? [el('p', 'architecture-quiet', t('architecture.details.doubt_template'))] : []),
    ];
  }

  private list(found: readonly FoundComponent[]): HTMLElement {
    return el('div', 'architecture-found', ...found.map(({ id, name, file }) => button('architecture-row', () => this.actions.show(id), named('strong', '', name), named('span', 'architecture-path', file))));
  }
}

const nameIn = ({ middle, left, right }: Picture, id: string): string => [...middle, ...left, ...right].find((one) => one.id === id)?.name ?? id;
