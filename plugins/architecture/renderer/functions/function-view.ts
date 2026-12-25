import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import type { FunctionPicture } from '../../shared/functions/function-picture';
import { drawChosen } from './chosen-panel';
import { atFirst, type Shown } from '../../shared/functions/shown';
import { drawFunction } from './function-canvas';
import { drawInside, insideBlock } from './inside-canvas';
import { drawLegend } from './legend';
import type { Acts } from './shown';
import { drawWay } from './way-panel';

/** The room at both sides of the picture inside the stage. */
const PADDING = 32;

export interface FunctionActs extends Pick<Acts, 'open' | 'closed' | 'isEdited' | 'showComponent'> {
  /** Something else is picked or switched. */
  onChange(): void;
}

/** The picture of a function on the stage, and the way or what is picked in the panel beside it. */
export class FunctionView {
  shown: Shown | null = null;
  private readonly acts: Acts;
  /** How far the list of the steps is scrolled: one comes back to the same place. */
  private listTop = 0;
  private hasList = false;

  constructor(
    api: DreyPluginApi,
    private readonly stage: HTMLElement,
    private readonly panel: HTMLElement,
    private readonly given: FunctionActs,
  ) {
    this.acts = { ...given, api, show: (change) => this.change(change) };
  }

  /** Another reading of the same function keeps what is open; another function begins anew. */
  turnTo(picture: FunctionPicture): void {
    const before = this.shown;
    if (before?.picture === picture) {
      return;
    }
    const isSame = before?.picture.id === picture.id;
    this.shown = isSame ? { ...before!, picture } : atFirst(picture, before);
    if (!isSame) {
      [this.listTop, this.hasList] = [0, false];
      this.stage.scrollTop = 0;
      this.stage.scrollLeft = 0;
    }
  }

  change(change: Partial<Omit<Shown, 'picture'>>): void {
    if (this.shown !== null) {
      this.shown = { ...this.shown, ...change };
      this.given.onChange();
    }
  }

  /** Goes into the component that is picked. */
  goInside(): void {
    const { shown } = this;
    if (shown?.chosen?.kind === 'block') {
      this.change({ inside: shown.chosen.name, chosen: null });
    }
  }

  /** Back to the picture of the function, with the component picked that was open. */
  goOut(): void {
    const { shown } = this;
    if (shown !== null && shown.inside !== null) {
      this.shown = { ...shown, inside: null, chosen: { kind: 'block', name: shown.inside } };
    }
    this.given.onChange();
  }

  draw(): void {
    const { shown, stage } = this;
    if (shown === null) {
      return;
    }
    this.drawPanel(shown);
    const { scrollLeft, scrollTop } = stage;
    const room = stage.clientWidth - PADDING;
    const block = insideBlock(shown);
    const drawn = block === undefined ? [drawFunction(this.acts, shown, room)] : drawInside(this.acts, shown, block, room);
    stage.replaceChildren(...drawn, drawLegend(this.acts, shown));
    stage.scrollTop = scrollTop;
    stage.scrollLeft = scrollLeft;
    if (shown.chosen?.kind === 'step') {
      stage.querySelector('.function-label[aria-pressed="true"], .function-box.is-lit')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  private drawPanel(shown: Shown): void {
    const { panel } = this;
    this.listTop = this.hasList ? panel.scrollTop : this.listTop;
    const chosen = drawChosen(this.acts, shown);
    panel.replaceChildren(...(chosen ?? drawWay(this.acts, shown)));
    this.hasList = chosen === null;
    panel.scrollTop = this.hasList ? this.listTop : 0;
  }
}
