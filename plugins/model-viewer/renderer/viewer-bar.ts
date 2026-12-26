// i18n: catalog
/**
 * The bar of a model tab (req-637): the path, then the icon-only controls —
 * the four views as one segmented switch, Fit, and the Grid, Bounding box
 * and Details switches (`aria-pressed`). The controls show only while a
 * model is on screen.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { glyph, type GlyphName } from './glyphs';
import type { StringKey, Translate } from './i18n';
import type { ViewName } from './model-scene';

export interface ViewerBarHandlers {
  view(view: ViewName): void;
  grid(on: boolean): void;
  boundingBox(on: boolean): void;
  details(): void;
}

const VIEWS: readonly [ViewName, GlyphName, StringKey][] = [
  ['free', 'cube', 'model_viewer.view.free'],
  ['top', 'top', 'model_viewer.view.top'],
  ['front', 'front', 'model_viewer.view.front'],
  ['side', 'side', 'model_viewer.view.side'],
];

function iconButton(icon: Element, label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-btn';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(icon);
  button.addEventListener('click', onClick);
  return button;
}

function press(button: HTMLButtonElement, on: boolean): void {
  button.setAttribute('aria-pressed', String(on));
}

export class ViewerBar {
  readonly element = document.createElement('div');
  grid: boolean;
  boundingBox: boolean;
  detailsOpen = true;
  private readonly controls: HTMLElement[];
  private readonly viewButtons: HTMLButtonElement[];

  constructor(api: DreyPluginApi, t: Translate, path: string, initial: { grid: boolean; boundingBox: boolean }, handlers: ViewerBarHandlers) {
    this.grid = initial.grid;
    this.boundingBox = initial.boundingBox;
    this.element.className = 'mv-bar';
    const label = document.createElement('span');
    label.className = 'mv-path';
    label.textContent = path.split('/').join(' / ');
    const grow = document.createElement('span');
    grow.className = 'mv-grow';

    const seg = document.createElement('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', t('model_viewer.views'));
    this.viewButtons = VIEWS.map(([view, icon, key]) => iconButton(glyph(icon), t(key), () => this.pickView(view, handlers)));
    seg.append(...this.viewButtons);
    this.markView('free');
    const sep = document.createElement('span');
    sep.className = 'mv-sep';
    const fit = iconButton(glyph('fit'), t('model_viewer.fit'), () => this.pickView('free', handlers));
    const show = (button: HTMLButtonElement, on: boolean): void => {
      const label = button.getAttribute('aria-label') ?? '';
      press(button, on);
      button.title = on ? t('model_viewer.switch_on', { label }) : label;
    };
    const gridButton = iconButton(glyph('grid'), t('model_viewer.grid'), () => {
      this.grid = !this.grid;
      show(gridButton, this.grid);
      handlers.grid(this.grid);
    });
    const boxButton = iconButton(glyph('bbox'), t('model_viewer.bbox'), () => {
      this.boundingBox = !this.boundingBox;
      show(boxButton, this.boundingBox);
      handlers.boundingBox(this.boundingBox);
    });
    const detailsButton = iconButton(api.ui.icon('info'), t('model_viewer.details'), () => {
      this.detailsOpen = !this.detailsOpen;
      show(detailsButton, this.detailsOpen);
      handlers.details();
    });
    show(gridButton, this.grid);
    show(boxButton, this.boundingBox);
    show(detailsButton, this.detailsOpen);
    this.controls = [seg, sep, fit, gridButton, boxButton, detailsButton];
    this.element.append(label, grow, ...this.controls);
    this.setControlsShown(false);
  }

  setControlsShown(shown: boolean): void {
    for (const control of this.controls) {
      control.hidden = !shown;
    }
  }

  private pickView(view: ViewName, handlers: ViewerBarHandlers): void {
    this.markView(view);
    handlers.view(view);
  }

  private markView(view: ViewName): void {
    this.viewButtons.forEach((button, index) => press(button, VIEWS[index][0] === view));
  }
}
