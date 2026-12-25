import type { SystemPicture } from '../../shared/functions/system-picture';
import { el } from '../dom';
import { legendLine } from '../functions/legend';
import { countText, drawSystem, type ChosenPart, type ShownSystem } from './system-canvas';
import { drawSystemPanel, type SystemActs } from './system-panel';

/** The room at both sides of the picture inside the stage. */
const PADDING = 32;

/** The picture of the whole project on the stage, and what is picked in the panel beside it. */
export class SystemView {
  private shown: ShownSystem | null = null;
  private readonly acts: SystemActs;

  constructor(
    private readonly stage: HTMLElement,
    private readonly panel: HTMLElement,
    given: Omit<SystemActs, 'choose'>,
    private readonly onChange: () => void,
  ) {
    this.acts = { ...given, choose: (chosen) => this.choose(chosen) };
  }

  turnTo(picture: SystemPicture): void {
    this.shown = { picture, chosen: this.shown?.chosen ?? null };
  }

  draw(): void {
    const { shown, stage, panel, acts } = this;
    if (shown !== null) {
      stage.replaceChildren(drawSystem(acts.api, shown, stage.clientWidth - PADDING, acts.choose), this.legend(shown.picture));
      panel.replaceChildren(...drawSystemPanel(acts, shown));
      panel.scrollTop = 0;
    }
  }

  private choose(chosen: ChosenPart): void {
    if (this.shown !== null) {
      this.shown = { ...this.shown, chosen };
      this.onChange();
    }
  }

  /** What the numbers count, and what the picture leaves out. */
  private legend({ links, rest }: SystemPicture): HTMLElement {
    const { api } = this.acts;
    const { t } = api.i18n;
    const quiet = links.filter(({ isQuiet }) => isQuiet).map((link) => t('architecture.system.quiet', { from: link.from, to: link.to, count: countText(api, link) }));
    const line = (key: 'files_line' | 'sdk_line' | 'quiet_line' | 'rest_line', text: string): HTMLElement => legendLine(t(`architecture.system.${key}`), text);
    return el(
      'dl',
      'function-legend',
      line('files_line', t('architecture.system.files_said')),
      links.some(({ kind }) => kind === 'sdk') ? line('sdk_line', t('architecture.system.sdk_said')) : null,
      quiet.length === 0 ? null : line('quiet_line', `${quiet.join('; ')}.`),
      rest.length === 0 ? null : line('rest_line', `${rest.map(({ folder, files }) => `${folder} (${files})`).join(', ')}.`),
    );
  }
}
