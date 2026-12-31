// i18n: catalog
/** The map itself: pictures of OpenStreetMap for the part that is seen, the numbered places over them, and what moves it. */
import {
  canZoom,
  CREDIT,
  CREDIT_ADDRESS,
  movedBy,
  placeAddress,
  pointOn,
  tilesOn,
  viewOfAll,
  zoomedBy,
  type MapSize,
  type MapView,
  type Place,
  type PlaceGroup,
  type Point,
} from '../../../../shared/place-map';
import { iconButton } from '../live-preview/widget-chrome';
import { element, numberMark, outsideLink, type PlaceMapHost } from './map-parts';

const PLUS = '<path d="M12 5v14M5 12h14"/>';
const MINUS = '<path d="M5 12h14"/>';
const ALL = '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>';
/** How far an arrow key moves the map. */
const KEY_STEP = 80;
/** How much of a turn of the wheel is one step closer: one notch of a mouse. A touchpad sends it in small parts. */
const WHEEL_STEP = 100;

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [KEY_STEP, 0],
  ArrowRight: [-KEY_STEP, 0],
  ArrowUp: [0, KEY_STEP],
  ArrowDown: [0, -KEY_STEP],
};

export function mapCanvas(source: string, groups: readonly PlaceGroup[], host: PlaceMapHost): HTMLElement {
  const canvas = new MapCanvas(source, groups, host);
  return canvas.root;
}

class MapCanvas {
  readonly root = element('div', 'map-canvas');
  private readonly pictures = element('div', 'map-tiles');
  private readonly marks: readonly { readonly place: Place; readonly node: HTMLElement }[];
  private readonly closer: HTMLButtonElement;
  private readonly further: HTMLButtonElement;
  private readonly failed = element('div', 'map-failed');
  private readonly loaded = new Map<string, HTMLImageElement>();
  private readonly places: readonly Place[];
  private size: MapSize = { width: 0, height: 0 };
  /** Null: all places, whatever the size. */
  private view: MapView | null;
  private turned = 0;

  constructor(
    private readonly source: string,
    groups: readonly PlaceGroup[],
    private readonly host: PlaceMapHost,
  ) {
    const { root } = this;
    this.places = groups.flatMap(({ places }) => places);
    this.view = host.movedTo(source);
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', host.t('map.label', { count: this.places.length }));
    this.marks = groups.flatMap((group) => group.places.map((place) => ({ place, node: this.markOf(place, group) })));
    this.closer = this.tool('map.zoom_in', PLUS, () => this.zoom(1));
    this.further = this.tool('map.zoom_out', MINUS, () => this.zoom(-1));
    const tools = element('div', 'map-tools');
    tools.append(this.closer, this.further, this.tool('map.all_places', ALL, () => this.look(null)));
    const credit = outsideLink(host, 'map-credit', CREDIT_ADDRESS);
    credit.textContent = CREDIT;
    this.fillFailed();
    root.append(this.pictures, ...this.marks.map(({ node }) => node), tools, credit, this.failed);
    this.listen();
    // The first size comes once the map stands in the page; nothing is loaded for a guess.
    new ResizeObserver(() => this.measure()).observe(root);
  }

  private markOf(place: Place, group: PlaceGroup): HTMLElement {
    const link = outsideLink(this.host, 'map-mark', placeAddress(place));
    link.title = place.name;
    link.setAttribute('aria-label', place.name);
    link.tabIndex = -1; // the list below has the same links
    link.append(numberMark(place, group));
    return link;
  }

  private tool(key: 'map.zoom_in' | 'map.zoom_out' | 'map.all_places', paths: string, press: () => void): HTMLButtonElement {
    const label = this.host.t(key);
    const node = iconButton('map-tool', label, paths);
    node.setAttribute('aria-label', label);
    node.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      press();
    });
    return node;
  }

  private fillFailed(): void {
    const again = element('button', 'btn', this.host.t('map.retry'));
    again.type = 'button';
    again.addEventListener('click', () => this.retry());
    this.failed.hidden = true;
    this.failed.append(element('span', 'map-failed-text', this.host.t('map.failed')), again);
  }

  private measure(): void {
    const { clientWidth: width, clientHeight: height } = this.root;
    if (width > 0 && height > 0 && (width !== this.size.width || height !== this.size.height)) {
      this.size = { width, height };
      this.draw();
    }
  }

  private now(): MapView {
    return this.view ?? viewOfAll(this.places, this.size);
  }

  private look(view: MapView | null): void {
    this.view = view;
    this.draw();
  }

  private zoom(step: 1 | -1, at?: Point): void {
    this.look(zoomedBy(this.now(), step, at));
  }

  private draw(): void {
    if (this.size.width === 0) {
      return;
    }
    const view = this.now();
    this.drawTiles(view);
    for (const { place, node } of this.marks) {
      put(node, pointOn(view, this.size, place));
    }
    this.closer.disabled = !canZoom(view, 1);
    this.further.disabled = !canZoom(view, -1);
    const { lat, lon, zoom } = view;
    this.host.stands({ source: this.source, lat, lon, zoom, ...this.size }, this.view !== null);
  }

  private drawTiles(view: MapView): void {
    const gone = new Set(this.loaded.keys());
    for (const { address, left, top } of tilesOn(view, this.size)) {
      // In a view of the whole world the same picture stands there more than once.
      const key = `${address} ${Math.round((left - this.size.width / 2) / (256 * 2 ** view.zoom))}`;
      const image = this.loaded.get(key) ?? this.load(key, address);
      gone.delete(key);
      put(image, { x: left, y: top });
    }
    for (const key of gone) {
      this.loaded.get(key)?.remove();
      this.loaded.delete(key);
    }
    this.failed.hidden = !this.lacks();
  }

  /** Whether a picture of the part that is seen did not come. */
  private lacks(): boolean {
    return [...this.loaded.values()].some((image) => image.classList.contains('failed'));
  }

  private retry(): void {
    for (const [key, image] of this.loaded) {
      if (image.classList.contains('failed')) {
        image.remove();
        this.loaded.delete(key);
      }
    }
    this.draw();
  }

  private load(key: string, address: string): HTMLImageElement {
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.addEventListener('error', () => {
      // It stays among the loaded ones: moving the map does not ask for it again and again, Retry does.
      image.classList.add('failed');
      this.failed.hidden = !this.lacks();
    });
    image.src = address;
    this.loaded.set(key, image);
    this.pictures.append(image);
    return image;
  }

  private listen(): void {
    const { root } = this;
    let from: Point | null = null;
    root.addEventListener('pointerdown', (event) => {
      if (event.button === 0 && !(event.target as Element).closest('a, button')) {
        from = { x: event.clientX, y: event.clientY };
        root.setPointerCapture(event.pointerId);
        root.classList.add('dragged');
      }
    });
    root.addEventListener('pointermove', (event) => {
      if (from !== null) {
        this.look(movedBy(this.now(), event.clientX - from.x, event.clientY - from.y));
        from = { x: event.clientX, y: event.clientY };
      }
    });
    const letGo = (): void => {
      from = null;
      root.classList.remove('dragged');
    };
    root.addEventListener('pointerup', letGo);
    root.addEventListener('pointercancel', letGo);
    root.addEventListener('mousedown', (event) => {
      if (!(event.target as Element).closest('a, button')) {
        event.preventDefault(); // no text is selected by dragging
        root.focus({ preventScroll: true });
      }
    });
    root.addEventListener('wheel', (event) => this.wheel(event), { passive: false });
    root.addEventListener('keydown', (event) => this.key(event));
  }

  /** Only with Ctrl, which is also what two fingers on a touchpad send: without it the page scrolls on. */
  private wheel(event: WheelEvent): void {
    if (!event.ctrlKey) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.turned += event.deltaY;
    if (Math.abs(this.turned) >= WHEEL_STEP) {
      const { left, top } = this.root.getBoundingClientRect();
      this.zoom(this.turned < 0 ? 1 : -1, { x: event.clientX - left - this.size.width / 2, y: event.clientY - top - this.size.height / 2 });
      this.turned = 0;
    }
  }

  private key(event: KeyboardEvent): void {
    if (event.target !== this.root || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    const arrow = ARROWS[event.key];
    if (arrow !== undefined) {
      this.look(movedBy(this.now(), arrow[0], arrow[1]));
    } else if (event.key === '+' || event.key === '-') {
      this.zoom(event.key === '+' ? 1 : -1);
    } else if (event.key === '0') {
      this.look(null);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
}

function put(node: HTMLElement, { x, y }: Point): void {
  node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
