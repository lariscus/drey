import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ComponentLook, Sought } from '../shared/messages';
import { Canvas, type Chosen } from './canvas';
import type { Details } from './details';
import { el } from './dom';

/** Around the picture, for the padding and a scrollbar. */
const EDGE = 44;

/** The picture of some components with what lies next to them, and beside it what was clicked. */
export class ComponentView {
  private canvas: Canvas | null = null;
  private drawn: { readonly look: ComponentLook; readonly room: number } | null = null;
  private chosen: Chosen | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly stage: HTMLElement,
    private readonly details: Details,
    private readonly onChoose: () => void,
  ) {}

  clear(): void {
    [this.canvas, this.drawn, this.chosen] = [null, null, null];
  }

  draw(look: ComponentLook, width: number): void {
    const room = Math.max(0, (this.stage.clientWidth || width) - EDGE);
    if (this.drawn !== null && this.drawn.look === look && this.drawn.room === room) {
      return;
    }
    const { picture } = look;
    const isSame = this.drawn?.look.picture.middle[0]?.id === picture.middle[0]?.id && this.drawn?.look.title === look.title;
    this.drawn = { look, room };
    this.canvas = new Canvas(this.api, picture, room, (chosen) => {
      this.choose(chosen);
      this.onChoose();
    });
    const { scrollLeft, scrollTop } = this.stage;
    this.stage.replaceChildren(this.canvas.element, ...this.notes(look));
    this.stage.scrollTo?.(isSame ? { left: scrollLeft, top: scrollTop } : { left: 0, top: 0 });
    const only = picture.middle.length === 1 && look.change === null ? ({ kind: 'component', id: picture.middle[0]!.id } as const) : null;
    this.choose(isSame && isIn(this.chosen, look) ? this.chosen : only);
    if (!isSame) {
      this.canvas.reveal(picture.middle[0]?.id ?? '');
    }
  }

  /** Picks a component by its name; false = the picture does not have it. */
  pick(name: string): boolean {
    const found = this.drawn === null ? undefined : all(this.drawn.look).find((one) => one.name === name);
    if (found !== undefined) {
      this.choose({ kind: 'component', id: found.id });
      this.canvas?.reveal(found.id);
    }
    return found !== undefined;
  }

  /** What the pages are searched for. Of a connection the member comes before its two ends; a list of names has no page. */
  get sought(): Sought | null {
    const { chosen, drawn } = this;
    if (chosen === null || drawn === null || chosen.kind === 'rest') {
      return null;
    }
    const nameOf = (id: string): string => all(drawn.look).find((one) => one.id === id)?.name ?? '';
    if (chosen.kind === 'component') {
      return { names: [nameOf(chosen.id)], about: [nameOf(chosen.id)] };
    }
    const ways = drawn.look.picture.links.find(({ from, to }) => from === chosen.from && to === chosen.to)?.ways ?? [];
    const ends = [nameOf(chosen.to), nameOf(chosen.from)];
    return { names: [...ways.map(({ name }) => name).filter((name) => name !== '').slice(0, 2), ...ends], about: ends };
  }

  private choose(chosen: Chosen | null): void {
    this.chosen = chosen;
    this.canvas?.mark(chosen);
    if (this.drawn !== null) {
      this.details.show(chosen, this.drawn.look.picture);
    }
  }

  private notes({ picture: { middle, links, rest, noRoom } }: ComponentLook): readonly HTMLElement[] {
    const { t } = this.api.i18n;
    const isKnown = middle.some(({ standing }) => standing === 'code');
    return [
      ...(middle.some(({ standing }) => standing === 'unread') ? [el('p', 'architecture-note', t('architecture.picture.unread_note'))] : []),
      ...(isKnown && links.length === 0 && rest.length === 0 ? [el('p', 'architecture-note', t('architecture.picture.nobody'))] : []),
      ...(noRoom.length === 0 ? [] : [el('p', 'architecture-note', t('architecture.picture.no_room', { names: noRoom.join(', ') }))]),
    ];
  }
}

const all = ({ picture: { middle, left, right } }: ComponentLook): ComponentLook['picture']['middle'] => [...middle, ...left, ...right];

function isIn(chosen: Chosen | null, look: ComponentLook): boolean {
  if (chosen?.kind === 'component') {
    return all(look).some(({ id }) => id === chosen.id);
  }
  return chosen?.kind === 'link' && look.picture.links.some(({ from, to }) => from === chosen.from && to === chosen.to);
}
