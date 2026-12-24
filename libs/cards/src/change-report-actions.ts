// i18n: catalog
/**
 * The foot of the change report: what was decided, and the three actions. An action that cannot be used keeps its place,
 * greyed; its reason is its tooltip and, as a finger has none, stands in the line above when it is pressed.
 */
import type { ChangeReportAction, ChangeReportCallbacks, ChangeReportReply, ChangeReportView } from '../../../shared/cards';
import { confirmsHow, type ChangeReport } from '../../../shared/cards/change-report-model';
import { button, el, words, type ChangeReportDeps } from './change-report-dom';

let nextId = 0;

const dayAndTime = (iso: string): string => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at);
};

export class ChangeReportActions {
  readonly element = el('div', 'cr-foot');
  private readonly status = el('div', 'cr-status');
  private readonly buttons = el('div', 'cr-actions');
  private readonly form = el('div', 'cr-send');
  private readonly field = el('textarea', 'cr-field');
  private readonly send: HTMLButtonElement;
  private view: ChangeReportView | null = null;
  private report: ChangeReport | null = null;
  private isBusy = false;

  constructor(
    private readonly deps: ChangeReportDeps,
    private readonly callbacks: ChangeReportCallbacks,
  ) {
    const { t } = deps;
    this.status.setAttribute('role', 'status');
    this.form.id = `cr-send-${(nextId += 1)}`;
    this.form.hidden = true;
    this.field.id = `${this.form.id}-words`;
    this.field.rows = 3;
    const label = el('label', '', t('cards.change.action.what'));
    label.htmlFor = this.field.id;
    this.send = button('cr-button', () => this.sendWords(), t('cards.change.action.send'));
    this.form.append(label, this.field, el('div', 'cr-send-foot', this.send));
    this.field.addEventListener('input', () => this.paintSend());
    this.form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.openForm(false);
      }
    });
    this.element.append(this.status, this.buttons, this.form);
  }

  draw(view: ChangeReportView, report: ChangeReport): void {
    if (this.view?.key !== view.key) {
      this.field.value = '';
      this.form.hidden = true;
    }
    this.view = view;
    this.report = report;
    if (view.outcome !== undefined) {
      this.form.hidden = true;
    }
    this.paint();
    this.say(null);
  }

  private paint(): void {
    const { t } = this.deps;
    const focused = [...this.buttons.children].indexOf(document.activeElement as Element);
    const anyway = this.report !== null && confirmsHow(this.report) === 'anyway';
    const confirm = this.action('confirm', t(anyway ? 'cards.change.action.anyway' : 'cards.change.action.confirm'), () => this.run(() => this.callbacks.onConfirm?.(anyway)));
    // Against a contradiction it is his word, not the way the card proposes.
    confirm.classList.toggle('is-primary', !anyway);
    const back = this.action('sendBack', t('cards.change.action.send_back'), () => this.openForm(this.form.hidden === true));
    back.setAttribute('aria-expanded', String(!this.form.hidden));
    back.setAttribute('aria-controls', this.form.id);
    const picture = this.action('picture', t('cards.change.action.picture'), () => this.run(() => this.callbacks.onShowPicture?.()));
    this.buttons.replaceChildren(picture, back, confirm);
    (this.buttons.children[focused] as HTMLElement | undefined)?.focus();
    this.paintSend();
  }

  private action(id: ChangeReportAction, name: string, run: () => void): HTMLButtonElement {
    const why = this.closed(id);
    const node = button('cr-button', () => (why === null ? run() : this.say(why)), name);
    node.dataset['action'] = id;
    node.setAttribute('aria-disabled', String(why !== null));
    if (why !== null) {
      node.title = why;
      node.setAttribute('aria-description', why);
    }
    return node;
  }

  /** Why an action cannot be used now; null when it can. */
  private closed(id: ChangeReportAction): string | null {
    const { t } = this.deps;
    const { outcome, closed } = this.view!;
    if (id !== 'picture' && outcome !== undefined) {
      return t(outcome.kind === 'confirmed' ? 'cards.change.closed.confirmed' : 'cards.change.closed.sent_back');
    }
    const own = closed?.[id];
    if (own !== undefined) {
      return words(own);
    }
    if (this.isBusy) {
      return t('cards.change.closed.busy');
    }
    if (id === 'confirm' && confirmsHow(this.report!) === 'never') {
      return t('cards.change.closed.refused');
    }
    const callback = { confirm: this.callbacks.onConfirm, sendBack: this.callbacks.onSendBack, picture: this.callbacks.onShowPicture }[id];
    return callback === undefined ? t('cards.change.closed.not_here') : null;
  }

  /** The line above the buttons is always there, so that nothing moves when its words change. */
  private say(text: string | null): void {
    const { t, icon } = this.deps;
    const { outcome } = this.view!;
    if (text !== null || outcome === undefined) {
      this.status.replaceChildren(text ?? t('cards.change.waits'));
      return;
    }
    const who = { by: words(outcome.by), at: dayAndTime(outcome.at) };
    const isConfirmed = outcome.kind === 'confirmed';
    const line = t(isConfirmed ? (outcome.anyway === true ? 'cards.change.done.anyway' : 'cards.change.done.confirmed') : 'cards.change.done.sent_back', who);
    const said = outcome.words === undefined || outcome.words === '' ? [] : [el('div', 'cr-said', words(outcome.words))];
    this.status.replaceChildren(el('div', `cr-done${isConfirmed ? ' is-confirmed' : ''}`, icon(isConfirmed ? 'check' : 'corner-down-left', 16), el('span', '', line)), ...said);
  }

  private openForm(isOpen: boolean): void {
    this.form.hidden = !isOpen;
    this.paint();
    (isOpen ? this.field : this.buttons.querySelector<HTMLElement>('[data-action="sendBack"]'))?.focus();
  }

  private paintSend(): void {
    const isEmpty = this.field.value.trim() === '';
    this.send.setAttribute('aria-disabled', String(isEmpty || this.isBusy));
    this.send.title = isEmpty ? this.deps.t('cards.change.closed.no_words') : '';
  }

  private sendWords(): void {
    const text = this.field.value.trim();
    if (text === '') {
      this.say(this.deps.t('cards.change.closed.no_words'));
      this.field.focus();
      return;
    }
    this.run(() => this.callbacks.onSendBack?.(text));
  }

  /** All actions rest while one runs. What came of it the next view says; here only that it did not go through. */
  private run(act: () => ChangeReportReply | undefined): void {
    if (this.isBusy) {
      return;
    }
    const { key } = this.view!;
    const settle = (isDone: boolean): void => {
      this.isBusy = false;
      this.paint();
      if (!isDone && this.view?.key === key) {
        this.say(this.deps.t('cards.change.failed'));
      }
    };
    this.isBusy = true;
    this.paint();
    void Promise.resolve()
      .then(act)
      .then((done) => settle(done !== false), () => settle(false));
  }
}
