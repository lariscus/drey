// i18n: catalog
/**
 * The card of a question that waits for the owner (ADR-0148), plain DOM: the title with what depends on it, what it is
 * about, what happens without an answer, the exact question, the options each with its reason, and one field for a
 * comment or an answer of his own. Plugins reach it as `api.ui.createDecisionCard`. Its look is `decision-card.css`.
 *
 * The recommended option stands first and is marked, never picked. A pick and the field go together. A part the asker
 * left out is named, and the card stays answerable. The host draws what stands around it: the facts, the buttons.
 *
 * Keyboard: the options are a radio group (Tab enters, the arrows move and pick, Space picks or takes back); the number
 * beside an option is `pick(n)` of the handle, which the host binds. In the field Enter sends, Shift+Enter breaks the line.
 */
import type { I18n } from '../../../shared/i18n';
import {
  answerOf,
  draftOf,
  pickDecision,
  type AskFault,
  type DecisionCardCallbacks,
  type DecisionCardOption,
  type DecisionCardView,
  type QuestionAnswer,
  type QuestionDraft,
} from '../../../shared/cards';
import type { DecisionCardHandle } from '../../../shared/plugin-api/renderer';

export interface DecisionCardDeps {
  readonly t: I18n['t'];
  readonly icon: (name: string, size?: number) => Element;
  /** Shows a picture large; absent: the host has no place for it. */
  readonly enlarge?: (src: string) => void;
}

let nextId = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...content: readonly (string | Node)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...content);
  return node;
}

const has = (text: string | undefined): text is string => text !== undefined && text.trim() !== '';

/** The options as they are drawn: the recommended one first, `index` stays the asker's. */
function drawn(view: DecisionCardView): { readonly index: number; readonly option: DecisionCardOption }[] {
  const rows = (view.options ?? []).map((option, index) => ({ index, option }));
  const first = rows.find((row) => row.index === view.recommended);
  return first === undefined ? rows : [first, ...rows.filter((row) => row !== first)];
}

class DecisionCard implements DecisionCardHandle {
  readonly element = el('div', 'dc');
  private readonly id = `dc-${(nextId += 1)}`;
  private readonly field = el('textarea', 'dc-field');
  private rows: HTMLElement[] = [];
  private draft: QuestionDraft;
  private shown: string;

  constructor(
    private view: DecisionCardView,
    private readonly deps: DecisionCardDeps,
    private readonly callbacks: DecisionCardCallbacks,
    begun: QuestionAnswer | null,
  ) {
    this.draft = draftOf(begun);
    this.shown = JSON.stringify(view);
    this.element.setAttribute('role', 'group');
    this.field.id = `${this.id}-own`;
    this.field.rows = 1;
    this.field.addEventListener('input', () => {
      this.change({ ...this.draft, own: this.field.value, ownChosen: this.field.value.trim() !== '' });
      this.grow();
    });
    this.field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && this.callbacks.onSend !== undefined) {
        event.preventDefault();
        this.callbacks.onSend();
      }
    });
    this.draw();
  }

  answer(): QuestionAnswer | null {
    return answerOf(this.draft);
  }

  update(view: DecisionCardView, begun: QuestionAnswer | null = null): void {
    const next = JSON.stringify(view);
    if (next === this.shown) {
      return;
    }
    const other = view.key !== this.view.key;
    this.view = view;
    this.shown = next;
    if (other) {
      this.draft = draftOf(begun);
    }
    const active = document.activeElement;
    const inField = active === this.field;
    const at = this.rows.findIndex((row) => row === active);
    const { selectionStart, selectionEnd } = this.field;
    this.draw();
    if (inField && !other) {
      this.field.focus();
      this.field.setSelectionRange(selectionStart, selectionEnd);
    } else if (at >= 0) {
      this.rows[other ? 0 : Math.min(at, this.rows.length - 1)]?.focus();
    }
  }

  pick(place: number): boolean {
    const row = this.rows[place - 1];
    if (row === undefined) {
      return false;
    }
    this.change(pickDecision(this.draft, Number(row.dataset['index'])));
    row.focus();
    return true;
  }

  focus(): void {
    (this.rows.find((row) => row.tabIndex === 0) ?? this.field).focus();
  }

  focusField(): void {
    this.field.focus();
  }

  dispose(): void {
    this.element.remove();
  }

  private change(draft: QuestionDraft): void {
    this.draft = draft;
    this.paint();
    this.callbacks.onChange?.(this.answer());
  }

  private grow(): void {
    this.field.style.height = '';
    if (this.field.scrollHeight > 0) {
      this.field.style.height = `${this.field.scrollHeight + 2}px`; // its border
    }
  }

  private paint(): void {
    const chosen = this.rows.findIndex((row) => this.draft.picks.includes(Number(row.dataset['index'])));
    this.rows.forEach((row, at) => {
      row.classList.toggle('on', at === chosen);
      row.setAttribute('aria-checked', String(at === chosen));
      row.tabIndex = at === Math.max(chosen, 0) ? 0 : -1;
    });
  }

  private draw(): void {
    const { view, deps } = this;
    this.element.classList.toggle('is-narrow', view.narrow === true);
    this.element.setAttribute('aria-label', view.title);
    this.rows = drawn(view).map(({ index, option }, at) => this.optionRow(option, index, at + 1));
    const parts: Node[] = view.narrow === true ? [] : this.about();
    if (has(view.question) && view.question !== view.title) {
      parts.push(el('h2', 'dc-question', view.question));
    }
    if (this.rows.length > 0) {
      const pictures = drawn(view).map(({ option }) => option.picture);
      const group = el('div', 'dc-options', ...this.rows.map((row, at) => (pictures.some(has) ? this.choice(row, pictures[at], drawn(view)[at]!.option.label) : row)));
      group.classList.toggle('has-pictures', pictures.some(has));
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-label', view.question ?? view.title);
      parts.push(group);
    }
    const label = el('label', 'dc-own', deps.t('cards.decision.own'));
    label.htmlFor = this.field.id;
    this.field.value = this.draft.own;
    this.element.replaceChildren(...parts, label, this.field);
    this.paint();
    this.grow();
  }

  /** Everything above the question: the title, what depends on it, the gaps, the text, what to look at, *If you do nothing*. */
  private about(): Node[] {
    const { view, deps } = this;
    const parts: Node[] = [el('h1', 'dc-title', view.title)];
    const why = [view.stakes?.why, this.until()].filter(has).join(' ');
    if (view.stakes !== undefined || why !== '') {
      parts.push(this.lead(view.stakes === undefined ? '' : deps.t('cards.decision.stakes', { level: view.stakes.level }), why));
    }
    if (view.incomplete !== undefined && view.incomplete.faults.length > 0) {
      parts.push(this.gaps(view.incomplete.faults, view.incomplete.returns));
    }
    if (has(view.about)) {
      parts.push(...view.about.trim().split(/\n{2,}/).map((text) => el('p', 'dc-text', text)));
    }
    if ((view.show ?? []).length > 0) {
      parts.push(this.showRow());
    }
    if (has(view.ifNothing)) {
      parts.push(this.lead(deps.t('cards.decision.if_nothing'), view.ifNothing));
    }
    return parts;
  }

  private until(): string | undefined {
    const until = this.view.until;
    if (until === undefined) {
      return undefined;
    }
    const day = new Date(`${until.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    return this.deps.t(has(until.why) ? 'cards.decision.until_why' : 'cards.decision.until', { day, why: until.why ?? '' });
  }

  /** A line that begins with its subject in bold. */
  private lead(subject: string, text: string): HTMLElement {
    return el('p', 'dc-lead', ...(subject === '' ? [] : [el('b', '', subject)]), text);
  }

  private gaps(faults: readonly AskFault[], returns: number): HTMLElement {
    const { t, icon } = this.deps;
    const list = new Intl.ListFormat('en', { type: 'conjunction' });
    const lines = [...(returns > 0 ? [t('cards.decision.gaps.returns', { n: returns })] : [])];
    for (const [key, missing] of [['cards.decision.gaps.missing', true], ['cards.decision.gaps.wrong', false]] as const) {
      const some = faults.filter((fault) => /_(?:missing|few)$/.test(fault.code) === missing);
      if (some.length > 0) {
        lines.push(t(key, { list: list.format(some.map((fault) => t(`cards.decision.fault.${fault.code}`, { what: fault.what ?? '' }))) }));
      }
    }
    return el('div', 'dc-gaps', icon('circle-alert', 18), el('div', '', el('b', '', t('cards.decision.gaps.title')), el('span', '', lines.join(' '))));
  }

  private showRow(): HTMLElement {
    const row = el('div', 'dc-show');
    (this.view.show ?? []).forEach((entry, index) => {
      const chip = el('button', 'dc-chip', this.deps.icon(entry.kind === 'picture' ? 'image' : 'code', 16), el('span', '', entry.label));
      chip.type = 'button';
      chip.title = entry.closed ?? this.deps.t('cards.decision.open', { name: entry.label });
      chip.setAttribute('aria-disabled', String(entry.closed !== undefined));
      chip.addEventListener('click', () => {
        if (entry.closed === undefined) {
          this.callbacks.onShow?.(index);
        }
      });
      row.append(chip);
    });
    return row;
  }

  /** An answer under its picture. The picture is a button of its own, so looking at it large picks nothing. */
  private choice(row: HTMLElement, src: string | undefined, label: string): HTMLElement {
    const choice = el('div', 'dc-choice', row);
    choice.setAttribute('role', 'presentation');
    if (has(src)) {
      const image = el('img', '');
      image.alt = label;
      image.src = src;
      const button = el('button', 'dc-picture', image);
      button.type = 'button';
      button.title = this.deps.t('cards.decision.picture', { name: label });
      button.setAttribute('aria-label', button.title);
      button.disabled = this.deps.enlarge === undefined;
      button.addEventListener('click', () => this.deps.enlarge?.(src));
      image.addEventListener('error', () => button.replaceWith(el('p', 'dc-picture is-gone', this.deps.t('cards.decision.picture_gone'))));
      choice.prepend(button);
    }
    return choice;
  }

  private optionRow(option: DecisionCardOption, index: number, place: number): HTMLElement {
    const { t } = this.deps;
    const label = el('span', 'dc-label', option.label);
    label.id = `${this.id}-o${index}`;
    if (index === this.view.recommended) {
      label.append(' ', el('span', 'dc-rec', t('cards.question.recommended')));
    }
    const why = has(option.reason) ? el('span', 'dc-why', option.reason) : el('span', 'dc-why is-missing', t('cards.decision.no_reason'));
    why.id = `${this.id}-w${index}`;
    const row = el('div', 'dc-option', el('span', 'dc-mark'), el('span', 'dc-body', label, why));
    if (option.effort !== undefined) {
      row.append(el('span', 'dc-effort', t('cards.decision.effort', { size: option.effort })));
    }
    row.append(el('kbd', 'dc-key', String(place)));
    row.dataset['index'] = String(index);
    row.setAttribute('role', 'radio');
    row.setAttribute('aria-labelledby', label.id);
    row.setAttribute('aria-describedby', why.id);
    row.addEventListener('click', () => this.change(pickDecision(this.draft, index)));
    row.addEventListener('keydown', (event) => this.onRowKey(event, row, index));
    return row;
  }

  private onRowKey(event: KeyboardEvent, row: HTMLElement, index: number): void {
    if (event.key === ' ') {
      event.preventDefault();
      this.change(pickDecision(this.draft, index));
      return;
    }
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const next = this.rows[(this.rows.indexOf(row) + step + this.rows.length) % this.rows.length]!;
    this.change({ ...this.draft, picks: [Number(next.dataset['index'])] });
    next.focus();
  }
}

/** `begun` is what he had chosen before, when the card is drawn again on the same question. */
export function createDecisionCard(view: DecisionCardView, deps: DecisionCardDeps, callbacks: DecisionCardCallbacks = {}, begun: QuestionAnswer | null = null): DecisionCardHandle {
  return new DecisionCard(view, deps, callbacks, begun);
}
