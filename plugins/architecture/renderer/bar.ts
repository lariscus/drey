import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ProjectState } from '../shared/messages';
import { button, el, iconButton, setClosed } from './dom';
import type { Session } from './session';

const GAPS_NAMED = 12;
const WHEN = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** The row above the picture: where one is, what the picture was read from, and reading again. Every control keeps its place. */
export class Bar {
  readonly element: HTMLElement;
  private readonly back: HTMLButtonElement;
  private readonly project = el('span', '');
  private readonly projects: HTMLButtonElement;
  private readonly title = el('strong', 'architecture-title');
  private readonly close: HTMLButtonElement;
  private readonly status = el('span', 'architecture-status');
  private readonly refresh: HTMLButtonElement;
  private readonly stop: HTMLButtonElement;
  private clock: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly session: Session,
    onClose: () => void,
  ) {
    const { t } = api.i18n;
    const { icon } = api.ui;
    this.back = iconButton(icon('arrow-left'), t('architecture.bar.back'), () => void session.back());
    this.projects = button('architecture-project', () => this.pickProject(), this.project, icon('chevron-down', 14));
    this.projects.classList.add('btn', 'quiet');
    this.close = iconButton(icon('x'), t('architecture.bar.close_change'), onClose);
    this.refresh = iconButton(icon('refresh-cw'), t('architecture.bar.refresh'), () => void session.refresh());
    this.stop = iconButton(icon('square'), t('architecture.bar.stop'), () => session.stop());
    this.element = el('div', 'architecture-bar', this.back, this.projects, this.title, this.close, el('span', 'architecture-space'), this.status, el('span', 'architecture-swap', this.refresh, this.stop));
  }

  draw(): void {
    const { t } = this.api.i18n;
    const { session } = this;
    const { reading, state, project, look, wanted } = session;
    setClosed(this.back, t('architecture.bar.back'), session.canGoBack ? null : t('architecture.bar.back_none'));
    this.project.textContent = project?.name ?? '';
    this.projects.hidden = (session.projects?.length ?? 0) < 2;
    setClosed(this.projects, t('architecture.bar.project'), reading === null ? null : t('architecture.bar.project_reading'));
    const title = look?.title ?? '';
    this.title.textContent = wanted?.kind !== 'change' ? title : title === '' ? t('architecture.bar.change_untitled') : t('architecture.bar.change', { title });
    this.title.title = this.title.textContent;
    this.close.hidden = wanted?.kind !== 'change';
    this.refresh.hidden = reading !== null;
    this.stop.hidden = reading === null;
    setClosed(this.refresh, t('architecture.bar.refresh'), state?.hasCode === true ? null : t('architecture.bar.refresh_none'));
    this.tick(reading !== null);
    this.drawStatus();
  }

  dispose(): void {
    this.tick(false);
  }

  private tick(isRunning: boolean): void {
    if (isRunning && this.clock === null) {
      this.clock = setInterval(() => this.drawStatus(), 1000);
    } else if (!isRunning && this.clock !== null) {
      clearInterval(this.clock);
      this.clock = null;
    }
  }

  private drawStatus(): void {
    const { t } = this.api.i18n;
    const { reading, state, unread } = this.session;
    this.status.classList.toggle('is-warning', reading === null && (unread !== null || (state?.read != null && state.read.commit !== state.head)));
    this.status.title = '';
    if (reading !== null) {
      const seconds = Math.floor((Date.now() - reading.since) / 1000);
      const { files, took } = reading;
      this.status.textContent = took === null ? t('architecture.bar.reading', { files, seconds }) : t('architecture.bar.reading_of', { files, seconds, took: Math.round(took / 1000) });
    } else if (unread !== null) {
      this.status.textContent = t('architecture.bar.not_read', { why: t(`architecture.unread.${unread}`) });
    } else {
      this.drawRead(state);
    }
  }

  private drawRead(state: ProjectState | null): void {
    const { t } = this.api.i18n;
    const read = state?.read ?? null;
    if (state === null || read === null) {
      this.status.textContent = '';
      return;
    }
    const { gaps, at } = read;
    const commit = read.commit.slice(0, 7);
    const isOld = read.commit !== state.head;
    const parts = [isOld ? t('architecture.bar.read_older', { commit }) : t('architecture.bar.read', { commit, time: WHEN.format(new Date(at)) })];
    const names = gaps.slice(0, GAPS_NAMED).join(', ');
    this.status.textContent = [...parts, ...(gaps.length === 0 ? [] : [t('architecture.bar.gaps', { n: gaps.length })])].join(' · ');
    const more = gaps.length > GAPS_NAMED ? t('architecture.bar.gaps_more', { names, n: gaps.length - GAPS_NAMED }) : names;
    this.status.title = [t('architecture.bar.read_hint'), ...(gaps.length === 0 ? [] : [t('architecture.bar.gaps_hint', { names: more })])].join('\n');
  }

  private pickProject(): void {
    const { projects, project } = this.session;
    this.api.ui.openPanelMenu(this.projects, (projects ?? []).map((one) => ({ kind: 'check', label: one.name, checked: one === project, run: () => void this.session.choose(one) })));
  }
}
