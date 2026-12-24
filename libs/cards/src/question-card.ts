// i18n: catalog
/**
 * req-895: the one question card, plain DOM. Drey's plugins reach it as
 * `api.ui.createQuestionCard`, Mission Control embeds it; the rules are the model's (`shared/cards/`). Three forms:
 * closed (the options, the recommended one first with its reason, the own-answer field, Send), open (the field
 * alone, Send) and answered (the answer, no controls). Its look is `question-card.css`, on the app's tokens.
 * req-898: the question's text clamps at three lines like every prose block and folds only when five or more would hide
 * (`shared/cards/fold-toggle.ts`): it fades out, a row below it names the hidden lines and opens it in place, and a quiet
 * chevron-up row below the open text (the card has no heading row) folds it again.
 *
 * Keyboard: one answer is a radio group (Tab enters at the chosen row or the first, the arrows move and choose,
 * Space chooses); several answers are checkboxes (Tab to each, Space toggles). In the field Enter sends, Shift+Enter
 * breaks the line.
 */
import type { I18n } from '../../../shared/i18n';
import {
  EMPTY_DRAFT,
  answerLines,
  answerOf,
  canSend,
  modeOf,
  orderedOptions,
  pickOption,
  shapeOf,
  typeOwn,
  type OrderedOption,
  type QuestionAnswer,
  type QuestionCardCallbacks,
  type QuestionCardView,
  type QuestionDraft,
} from '../../../shared/cards';
import { createFoldToggle, hiddenLinesOf } from '../../../shared/cards/fold-toggle';
import type { QuestionCardHandle } from '../../../shared/plugin-api/renderer';

/** The question's text clamps at three lines. */
const QUESTION_LINES = 3;

/** What the card needs of its host: the catalog, and the host's icons (absent = text glyphs). */
export interface QuestionCardDeps {
  readonly t: I18n['t'];
  readonly icon?: (name: string, size?: number) => Element;
}

let nextId = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function createQuestionCard(view: QuestionCardView, deps: QuestionCardDeps, callbacks: QuestionCardCallbacks = {}): QuestionCardHandle {
  const id = `qc-${(nextId += 1)}`;
  const root = el('div', 'qc');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-labelledby', `${id}-title`);
  let current = view;
  let draft: QuestionDraft = EMPTY_DRAFT;
  let answered: QuestionAnswer | null = view.answered ?? null;
  let busy = false;
  let sending = false;
  let disposed = false;
  let sendButton: HTMLButtonElement | null = null;
  let rows: HTMLElement[] = [];
  let ownField: HTMLTextAreaElement | null = null;
  let ownWrap: HTMLElement | null = null;
  let textOpen = false;
  let textObserver: ResizeObserver | null = null;

  const restSend = (): void => {
    if (sendButton !== null) {
      sendButton.disabled = !canSend(draft) || busy || sending;
    }
  };

  const changed = (): void => {
    restSend();
    callbacks.onChange?.(answerOf(draft));
  };

  /** The rows and the field show the draft as it stands. */
  const paint = (notify: boolean): void => {
    const one = modeOf(current) === 'one';
    const firstChecked = rows.findIndex((row) => draft.picks.includes(Number(row.dataset['index'])));
    rows.forEach((row, at) => {
      const on = draft.picks.includes(Number(row.dataset['index']));
      row.classList.toggle('on', on);
      row.setAttribute('aria-checked', String(on));
      if (one) {
        // Roving tab stop: the chosen row, or the first while none is.
        row.tabIndex = at === (firstChecked < 0 ? 0 : firstChecked) ? 0 : -1;
      }
    });
    ownWrap?.classList.toggle('on', draft.ownChosen);
    if (notify) {
      changed();
    } else {
      restSend();
    }
  };

  const choose = (index: number): void => {
    draft = pickOption(draft, index, modeOf(current));
    paint(true);
  };

  const send = async (): Promise<void> => {
    const answer = answerOf(draft);
    if (answer === null || callbacks.onSend === undefined || busy || sending) {
      return;
    }
    sending = true;
    restSend();
    let ok = true;
    try {
      ok = (await callbacks.onSend(answer)) !== false;
    } catch {
      ok = false;
    } finally {
      sending = false;
    }
    if (disposed) {
      return;
    }
    if (ok) {
      answered = answer;
      draw();
    } else {
      restSend();
    }
  };

  const head = (shape: 'closed' | 'open' | 'answered'): HTMLElement => {
    const node = el('div', 'qc-head');
    const title = el('span', 'qc-title', current.title);
    title.id = `${id}-title`;
    node.appendChild(title);
    if (shape === 'answered') {
      node.appendChild(el('span', 'qc-context', deps.t('cards.question.answered')));
    } else if (current.context !== undefined && current.context.text.trim() !== '') {
      node.appendChild(el('span', current.context.tone === 'needs-you' ? 'qc-context needs-you' : 'qc-context', current.context.text));
    }
    return node;
  };

  /** req-898: the question's text, folded at three lines; the toggle is in the card only while the text overflows. */
  const textNode = (text: string): HTMLElement => {
    const fold = el('div', textOpen ? 'qc-fold is-open' : 'qc-fold');
    const body = el('p', 'qc-text', text);
    fold.append(body);
    const toggle = createFoldToggle({
      body,
      host: fold,
      root: fold,
      className: 'qc-more',
      openClass: 'is-open',
      foldedClass: 'is-folded',
      foldBack: { kind: 'below' },
      ...(deps.icon === undefined ? {} : { icon: (name: string) => deps.icon!(name, 16) }),
      moreLabel: (hidden) => deps.t('cards.question.more', { n: hidden }),
      moreHint: deps.t('cards.question.show_all'),
      foldLabel: deps.t('cards.question.fold'),
      expanded: textOpen,
      hiddenLines: () => hiddenLinesOf(body, QUESTION_LINES),
      onToggle: (open) => {
        textOpen = open;
      },
    });
    const measure = (): void => toggle.measure();
    textObserver?.disconnect();
    textObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure());
    textObserver?.observe(body);
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => measure());
    }
    return fold;
  };

  const optionRow = (option: OrderedOption, one: boolean): HTMLElement => {
    const row = el('div', 'qc-option');
    row.dataset['index'] = String(option.index);
    row.setAttribute('role', one ? 'radio' : 'checkbox');
    row.setAttribute('aria-checked', 'false');
    row.tabIndex = 0;
    row.appendChild(el('span', one ? 'qc-mark' : 'qc-mark box'));
    const label = el('span', 'qc-label');
    label.id = `${id}-o${option.index}`;
    label.appendChild(document.createTextNode(option.label));
    if (option.recommended) {
      label.appendChild(el('span', 'qc-rec', ` · ${deps.t('cards.question.recommended')}`));
    }
    row.appendChild(label);
    row.setAttribute('aria-labelledby', label.id);
    if (option.reason !== undefined) {
      const why = el('span', 'qc-why', option.reason);
      why.id = `${id}-why`;
      row.appendChild(why);
      row.setAttribute('aria-describedby', why.id);
    }
    row.addEventListener('click', () => choose(option.index));
    row.addEventListener('keydown', (event) => onRowKey(event, row, one));
    return row;
  };

  const onRowKey = (event: KeyboardEvent, row: HTMLElement, one: boolean): void => {
    if (event.key === ' ' || (event.key === 'Enter' && !one)) {
      event.preventDefault();
      choose(Number(row.dataset['index']));
      return;
    }
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const at = rows.indexOf(row);
    const next = rows[(at + step + rows.length) % rows.length]!;
    next.focus();
    if (one) {
      choose(Number(next.dataset['index']));
    }
  };

  const own = (): HTMLElement => {
    const wrap = el('div', 'qc-own');
    const label = el('label', 'qc-own-label', deps.t('cards.question.own'));
    label.htmlFor = `${id}-own`;
    const field = el('textarea', 'qc-own-field');
    field.id = `${id}-own`;
    field.rows = 1;
    field.value = draft.own;
    const grow = (): void => {
      field.style.height = '';
      field.style.height = `${field.scrollHeight}px`;
    };
    field.addEventListener('input', () => {
      draft = typeOwn(draft, field.value, modeOf(current));
      grow();
      paint(true);
    });
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && callbacks.onSend !== undefined) {
        event.preventDefault();
        void send();
      }
    });
    wrap.append(label, field);
    ownField = field;
    ownWrap = wrap;
    return wrap;
  };

  const foot = (): HTMLElement => {
    const node = el('div', 'qc-foot');
    const button = el('button', 'qc-send', deps.t('cards.question.send'));
    button.type = 'button';
    button.addEventListener('click', () => void send());
    node.appendChild(button);
    sendButton = button;
    return node;
  };

  const draw = (): void => {
    const shape = answered !== null ? 'answered' : shapeOf(current);
    root.className = `qc is-${shape}`;
    rows = [];
    ownField = null;
    ownWrap = null;
    sendButton = null;
    const parts: HTMLElement[] = [head(shape)];
    if (current.text !== undefined && current.text.trim() !== '') {
      parts.push(textNode(current.text));
    } else {
      textObserver?.disconnect();
      textObserver = null;
    }
    if (shape === 'answered') {
      // req-899: an answer given elsewhere (empty here) leaves the head's *answered* alone, without an empty box.
      const lines = answerLines(current, answered!);
      if (lines.length > 0) {
        const box = el('div', 'qc-answer');
        box.appendChild(el('span', 'qc-answer-label', deps.t('cards.question.your_answer')));
        for (const line of lines) {
          box.appendChild(el('p', 'qc-answer-line', line));
        }
        parts.push(box);
      }
      root.replaceChildren(...parts);
      return;
    }
    const one = modeOf(current) === 'one';
    if (shape === 'closed') {
      const group = el('div', 'qc-options');
      group.setAttribute('role', one ? 'radiogroup' : 'group');
      group.setAttribute('aria-label', deps.t(one ? 'cards.question.one' : 'cards.question.several'));
      rows = orderedOptions(current).map((option) => optionRow(option, one));
      group.append(...rows);
      parts.push(group);
    }
    parts.push(own());
    if (callbacks.onSend !== undefined) {
      parts.push(foot());
    }
    root.replaceChildren(...parts);
    paint(false);
  };

  draw();

  return {
    element: root,
    answer: () => answered ?? answerOf(draft),
    update: (next) => {
      const sameQuestion = next.title === current.title && (next.options?.length ?? 0) === (current.options?.length ?? 0) && modeOf(next) === modeOf(current);
      current = next;
      if (next.answered !== undefined) {
        answered = next.answered;
      } else if (!sameQuestion) {
        answered = null;
        draft = EMPTY_DRAFT;
        textOpen = false;
      }
      draw();
    },
    setBusy: (value) => {
      busy = value;
      restSend();
    },
    focus: () => {
      const first = rows.find((row) => row.tabIndex === 0) ?? ownField;
      first?.focus();
    },
    dispose: () => {
      disposed = true;
      textObserver?.disconnect();
      root.remove();
    },
  };
}
