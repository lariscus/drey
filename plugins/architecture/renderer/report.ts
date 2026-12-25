import type { ChangeReportCallbacks, ChangeReportHandle, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ChangeOn, Unread } from '../shared/messages';
import { el, iconButton } from './dom';
import type { ShownChange } from './session';

export interface ReportActs extends Required<Pick<ChangeReportCallbacks, 'onShowPlace' | 'onOpenFile' | 'onShowFunction'>> {
  /** Opens the file of the change at a line of it. */
  onShowLine(line: number): void;
  close(): void;
}

/** The report of the change on screen, over picture and page. It can be folded to its first line. */
export class Report {
  readonly element: HTMLElement;
  private readonly card = el('div', 'architecture-report-card');
  private readonly fold: HTMLButtonElement;
  private handle: ChangeReportHandle | null = null;
  private drawn: { readonly change: ShownChange; readonly on: ChangeOn; readonly unread: Unread | null } | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly acts: ReportActs,
  ) {
    const { t } = api.i18n;
    this.fold = iconButton(api.ui.icon('chevron-down', 16), '', () => this.setFolded(!this.element.classList.contains('is-folded')));
    this.fold.dataset['architectureKey'] = 'report|fold';
    this.element = el('section', 'architecture-report', this.fold, this.card, iconButton(api.ui.icon('x', 16), t('architecture.bar.close_change'), () => acts.close()));
    this.element.setAttribute('aria-label', t('architecture.report.label'));
    this.setFolded(false);
  }

  /** `on` is null until the change was compared; `unread` says why the code of its project was not read. */
  draw(change: ShownChange | null, on: ChangeOn | null, unread: Unread | null): void {
    this.element.hidden = change === null;
    if (change === null || this.drawn?.change !== change) {
      this.handle?.dispose();
      [this.handle, this.drawn] = [null, null];
    }
    if (change === null || on === null || (this.drawn?.on === on && this.drawn.unread === unread)) {
      return;
    }
    this.drawn = { change, on, unread };
    const { t } = this.api.i18n;
    const { checked, notAffected, inPicture, alsoServes, otherUsers } = on;
    const codeUnread = checked.codeUnread === null ? null : unread === null ? t('architecture.report.not_yet') : t(`architecture.unread.${unread}`);
    const view = { key: change.text, change: { ...checked, codeUnread }, ...(notAffected === null ? {} : { notAffected }), ...(inPicture === null ? {} : { inPicture }), alsoServes, otherUsers };
    if (this.handle !== null) {
      this.handle.update(view);
      return;
    }
    const { onShowPlace, onOpenFile, onShowFunction, onShowLine } = this.acts;
    this.handle = this.api.ui.createChangeReport(view, { onShowPlace, onOpenFile, onShowFunction, ...(change.file === null ? {} : { onShowLine }) });
    this.card.replaceChildren(this.handle.element);
    this.card.scrollTop = 0;
  }

  private setFolded(isFolded: boolean): void {
    const name = this.api.i18n.t(isFolded ? 'architecture.report.unfold' : 'architecture.report.fold');
    this.element.classList.toggle('is-folded', isFolded);
    this.fold.title = name;
    this.fold.setAttribute('aria-label', name);
    this.fold.setAttribute('aria-expanded', String(!isFolded));
    this.card.inert = isFolded;
    this.card.scrollTop = 0;
  }
}
