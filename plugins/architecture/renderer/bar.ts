import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ProjectState, ReadCommit } from '../shared/messages';
import { gapsIn } from '../shared/not-read';
import { button, el, iconButton, setClosed } from './dom';
import type { Session } from './session';

const NAMED = 12;
const WHEN = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const TODAY = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' });

/** A time of today without its date. */
function whenOf(at: string): string {
  const date = new Date(at);
  return (date.toDateString() === new Date().toDateString() ? TODAY : WHEN).format(date);
}

export interface BarActions {
  closeChange(): void;
  /** The component whose inside is shown. */
  inside(): string | null;
  /** Opens the page that owns the picture. */
  openPage(file: string): void;
  /** Why a page cannot be opened; null = it can. */
  closed(file: string): string | null;
}

/** The row above everything: where one is, what the picture was read from, reading again, and the page. */
export class Bar {
  readonly element: HTMLElement;
  private readonly trail = el('div', 'architecture-trail');
  private readonly close: HTMLButtonElement;
  private readonly status = el('span', 'architecture-status');
  private readonly refresh: HTMLButtonElement;
  private readonly stop: HTMLButtonElement;
  private readonly page: HTMLButtonElement;
  private clock: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly session: Session,
    private readonly actions: BarActions,
  ) {
    const { t } = api.i18n;
    const { icon } = api.ui;
    this.close = iconButton(icon('x'), t('architecture.bar.close_change'), () => actions.closeChange());
    this.refresh = iconButton(icon('refresh-cw'), t('architecture.bar.refresh'), () => void session.refresh());
    this.stop = iconButton(icon('square'), t('architecture.bar.stop'), () => session.stop());
    this.page = button('btn', () => this.openPage(), icon('chevron-right', 16), t('architecture.bar.document'));
    this.status.setAttribute('role', 'status');
    this.element = el('div', 'architecture-bar', this.trail, this.close, el('span', 'architecture-space'), this.status, el('span', 'architecture-swap', this.refresh, this.stop), this.page);
  }

  draw(): void {
    const { t } = this.api.i18n;
    const { reading, state, wanted } = this.session;
    this.drawTrail();
    this.close.hidden = wanted?.kind !== 'change';
    this.refresh.hidden = reading !== null;
    this.stop.hidden = reading === null;
    setClosed(this.refresh, t('architecture.bar.refresh'), state?.hasCode === true ? null : t('architecture.bar.refresh_none'));
    this.drawPage();
    this.tick(reading !== null);
    this.drawStatus();
  }

  dispose(): void {
    this.tick(false);
  }

  private drawTrail(): void {
    const { t } = this.api.i18n;
    const { icon } = this.api.ui;
    const { project, projects, look, wanted, row, functions } = this.session;
    const title = look?.kind === 'components' ? look.title : '';
    const steps =
      wanted?.kind === 'function'
        ? [look?.kind === 'function' ? look.picture.group : '', row?.name ?? '', this.actions.inside() ?? '']
        : wanted?.kind === 'change'
          ? [t('architecture.bar.change'), title]
          : wanted?.kind === 'component'
            ? [t('architecture.bar.search'), title]
            : [];
    const name = functions?.system ?? project?.name ?? '';
    const first = (projects?.length ?? 0) < 2 ? el('span', '', name) : button('btn', () => this.pickProject(), name, icon('chevron-down', 14));
    first.classList.toggle('quiet', first.tagName === 'BUTTON');
    first.dataset['architectureKey'] = 'project';
    const rest = steps.filter((step) => step !== '');
    const nodes = rest.flatMap((step, at) => {
      const node = el(at === rest.length - 1 ? 'strong' : 'span', '', step);
      node.title = step;
      return [icon('chevron-right', 16), node];
    });
    first.classList.toggle('is-here', rest.length === 0);
    this.trail.replaceChildren(first, ...nodes);
  }

  private drawPage(): void {
    const { t } = this.api.i18n;
    const { look } = this.session;
    const hasPage = look?.kind === 'function' || look?.kind === 'system';
    this.page.hidden = !hasPage;
    if (hasPage) {
      const { page } = look.picture;
      setClosed(this.page, t('architecture.bar.document_tip', { page: page ?? '' }), page === null ? t('architecture.bar.document_none') : this.actions.closed(page));
    }
  }

  private openPage(): void {
    const { look } = this.session;
    if ((look?.kind === 'function' || look?.kind === 'system') && look.picture.page !== null) {
      this.actions.openPage(look.picture.page);
    }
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
    const read = state?.read ?? null;
    const isBehind = read !== null && (read.commit !== state?.head || read.edited.length > 0);
    this.status.classList.toggle('is-warning', reading === null && (unread !== null || isBehind));
    this.status.title = '';
    if (reading !== null) {
      const seconds = Math.floor((Date.now() - reading.since) / 1000);
      const { files, took } = reading;
      this.status.textContent = took === null ? t('architecture.bar.reading', { files, seconds }) : t('architecture.bar.reading_of', { files, seconds, took: Math.round(took / 1000) });
    } else if (unread !== null) {
      this.status.textContent = t('architecture.bar.not_read', { why: t(`architecture.unread.${unread}`) });
    } else if (state === null || read === null) {
      this.status.textContent = '';
    } else {
      this.drawRead(state, read, isBehind);
    }
  }

  private drawRead({ head }: ProjectState, { gaps, at, edited, commit: whole }: ReadCommit, isBehind: boolean): void {
    const { t } = this.api.i18n;
    const commit = whole.slice(0, 7);
    const named = (names: readonly string[]): string => {
      const some = names.slice(0, NAMED).join(', ');
      return names.length > NAMED ? t('architecture.bar.gaps_more', { names: some, n: names.length - NAMED }) : some;
    };
    const here = gapsIn(this.session.look, gaps);
    const parts = [
      whole !== head ? t('architecture.bar.read_older', { commit }) : t('architecture.bar.read', { commit, time: whenOf(at) }),
      ...(edited.length === 0 ? [] : [t('architecture.bar.edited', { n: edited.length })]),
      ...(here.length === 0 ? [] : [t('architecture.bar.gaps_here', { n: here.length })]),
    ];
    this.status.replaceChildren(this.api.ui.icon(isBehind || here.length > 0 ? 'circle-alert' : 'check', 16), ` ${parts.join(' · ')}`);
    this.status.classList.toggle('is-warning', isBehind || here.length > 0);
    this.status.title = [
      t('architecture.bar.read_hint'),
      ...(edited.length === 0 ? [] : [t('architecture.bar.edited_hint', { names: named(edited) })]),
      ...(here.length === 0 ? [] : [t('architecture.bar.gaps_here_hint', { names: named(here) })]),
      ...(gaps.length === 0 ? [] : [`${t('architecture.bar.gaps', { n: gaps.length })}. ${t('architecture.bar.gaps_hint', { names: named(gaps) })}`]),
    ].join('\n');
  }

  private pickProject(): void {
    const { projects, project } = this.session;
    const anchor = this.trail.querySelector('button');
    if (anchor !== null) {
      this.api.ui.openPanelMenu(anchor, (projects ?? []).map((one) => ({ kind: 'check', label: one.name, checked: one.root === project?.root, run: () => void this.session.choose(one) })));
    }
  }
}
