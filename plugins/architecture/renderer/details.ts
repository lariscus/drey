import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Doubts } from '../shared/messages';
import type { Component, Link, Picture } from '../shared/picture';
import type { Chosen } from './canvas';
import { button, el, named, setClosed } from './dom';
import { componentList } from './find';
import { folderName, subOf, wayName, wayNote } from './words';

export interface DetailsActions {
  /** A picture of its own for a component. */
  show(id: string): void;
  doubts(id: string): Promise<Doubts | null>;
}

/** Beside the picture of some components: what there is to say about what was clicked. */
export class Details {
  constructor(
    private readonly api: DreyPluginApi,
    private readonly body: HTMLElement,
    private readonly actions: DetailsActions,
  ) {}

  private hint(): void {
    this.body.replaceChildren(el('p', 'architecture-quiet', this.api.i18n.t('architecture.details.hint')));
  }

  show(chosen: Chosen | null, picture: Picture): void {
    if (chosen === null) {
      this.hint();
    } else if (chosen.kind === 'rest') {
      const { side, folder, names } = chosen.rest;
      const { t } = this.api.i18n;
      const place = { folder: folderName(this.api, folder) };
      this.body.replaceChildren(el('h3', '', side === 'left' ? t('architecture.details.rest_left', place) : t('architecture.details.rest_right', place)), componentList(names, (id) => this.actions.show(id)));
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
    const { id, name, label, file, standing, decides, doesNotDecide } = component;
    const own = button('btn', () => this.actions.show(id), t('architecture.details.own'));
    const isOwn = picture.middle.length === 1 && picture.middle[0]!.id === id;
    setClosed(own, '', standing !== 'code' ? t('architecture.details.own_none') : isOwn ? t('architecture.details.own_now') : null);
    const sub = subOf(this.api, component);
    const doubts = el('div', '');
    const said = (title: string, text: string): readonly Node[] => (text === '' ? [] : [el('h4', '', title), el('p', '', text)]);
    this.body.replaceChildren(
      named('strong', 'architecture-details-title', label),
      ...(label === name ? [] : [named('code', 'architecture-path', name)]),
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
}

const nameIn = ({ middle, left, right }: Picture, id: string): string => [...middle, ...left, ...right].find((one) => one.id === id)?.label ?? id;
