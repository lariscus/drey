import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import type { FunctionPicture } from '../../shared/functions/function-picture';
import { drawChosen } from './chosen-panel';
import type { ChangeOn, Sought } from '../../shared/messages';
import { atFirst, chosenStep, type Chosen, type Shown } from '../../shared/functions/shown';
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
  private on: Pick<ChangeOn, 'checked' | 'elsewhere'> | null = null;
  /** Whether the numbers of the steps are drawn, and whether they were before a change came. */
  private numbers = true;
  private numbersBefore = true;

  constructor(
    api: DreyPluginApi,
    private readonly stage: HTMLElement,
    private readonly panel: HTMLElement,
    private readonly given: FunctionActs,
  ) {
    this.acts = { ...given, api, show: (change) => this.change(change) };
  }

  /** Another reading of the same function keeps what is open; another function begins anew. `on`: the change that is shown with it. */
  turnTo(picture: FunctionPicture, on: Pick<ChangeOn, 'checked' | 'elsewhere'> | null): void {
    const before = this.shown;
    if (before?.picture === picture) {
      return;
    }
    const isSame = before?.picture.id === picture.id;
    if ((on === null) !== (this.on === null)) {
      this.turnNumbers(on !== null);
    }
    if (this.shown !== null && on?.checked.change.title !== this.on?.checked.change.title) {
      this.shown = { ...this.shown, chosen: null };
    }
    this.on = on;
    this.shown = isSame ? { ...this.shown!, picture } : atFirst(picture, this.numbers);
    if (!isSame) {
      [this.listTop, this.hasList] = [0, false];
      this.stage.scrollTop = 0;
      this.stage.scrollLeft = 0;
    }
  }

  /** The numbers of the steps would lie on what the change marks. When it goes, they are as they were. */
  private turnNumbers(hasChange: boolean): void {
    const before = this.numbers;
    this.numbers = !hasChange && this.numbersBefore;
    this.numbersBefore = before;
    this.shown = this.shown === null ? null : { ...this.shown, numbers: this.numbers };
  }

  change(change: Partial<Omit<Shown, 'picture'>>): void {
    if (this.shown !== null) {
      this.shown = { ...this.shown, ...change };
      this.numbers = this.shown.numbers;
      this.given.onChange();
    }
  }

  /** Picks a component by its name, or a connection by what stands on its line, `label`; without either nothing is picked. */
  pick(name: string, label: string): void {
    const { picture } = this.shown!;
    const connection = picture.connections.find((one) => one.label === label);
    const chosen: Chosen | null = picture.blocks.some((block) => block.name === name) ? { kind: 'block', name } : connection === undefined ? null : { kind: 'connection', id: connection.id };
    this.change({ inside: null, chosen });
  }

  /** What the pages are searched for; of a connection its name comes before its two ends. */
  get sought(): Sought | null {
    const { shown } = this;
    const chosen = shown?.chosen ?? null;
    const step = shown === null ? null : chosenStep(shown);
    const id = chosen?.kind === 'connection' ? chosen.id : (step?.connection ?? null);
    const connection = shown?.picture.connections.find((one) => one.id === id);
    if (connection !== undefined) {
      const { label, member, from, to } = connection;
      return { names: [label, member, to, from].filter((name) => name !== ''), about: [to, from] };
    }
    const name = chosen?.kind === 'block' ? chosen.name : (step?.from ?? shown?.inside ?? null);
    return name === null ? null : { names: [...(chosen?.kind === 'member' ? [chosen.name] : []), name], about: [name] };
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
    stage.replaceChildren(...drawn, drawLegend(this.acts, shown, this.on?.elsewhere ?? []));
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
