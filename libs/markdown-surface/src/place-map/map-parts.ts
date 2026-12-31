/** What the block and its map share: the app they stand in, and the pieces both are made of. */
import type { I18n } from '../../../../shared/i18n';
import type { Place, PlaceGroup, ShownMap } from '../../../../shared/place-map';

/** What the block asks of the app. */
export interface PlaceMapHost {
  /** What is released together: two hosts with the same key answer the same. */
  readonly key: string;
  readonly t: I18n['t'];
  /** Whether the map may load now. */
  isShown(): boolean;
  /** *Show map*. */
  show(): void;
  /** Why maps cannot always be shown here; null: they can. */
  alwaysRefusal(): string | null;
  /** *Always show maps*. */
  showAlways(): void;
  /** Calls `redraw` when one of the answers above may be another, for as long as `node` exists. */
  watch(node: HTMLElement, redraw: () => void): void;
  /** Where the owner left the map of this block; null: it shows all places. */
  movedTo(source: string): ShownMap | null;
  /** The map as it stands now; `moved`: by the owner's hand. */
  stands(map: ShownMap, moved: boolean): void;
  /** The map of this block is not shown. */
  hidden(source: string): void;
  /** Opens an address outside Drey. */
  open(address: string): void;
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/** A link that leaves Drey. */
export function outsideLink(host: Pick<PlaceMapHost, 'open'>, className: string, address: string): HTMLAnchorElement {
  const link = element('a', className);
  link.href = address;
  link.draggable = false;
  link.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    host.open(address);
  });
  return link;
}

export const numberMark = (place: Place, group: PlaceGroup): HTMLElement => element('span', `map-number map-colour-${group.colour + 1}`, String(place.number));
