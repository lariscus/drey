// @vitest-environment jsdom
// The spec reads the real catalog; the card itself only gets `t` from its host.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { i18n } from '../../../shared/i18n';
import type { QuestionAnswer, QuestionCardView } from '../../../shared/cards';
import { createQuestionCard } from './question-card';

/** req-895: the one question card's DOM. */
const deps = { t: i18n.t.bind(i18n) };

const closed: QuestionCardView = {
  title: 'Several windows of one case file',
  context: { text: 'blocks P2 Placement engine', tone: 'needs-you' },
  text: 'The concept recognizes windows by title, but does not say what happens when several match.',
  options: [{ label: 'Only the newest window moves' }, { label: 'The tool asks each time' }, { label: 'All matching windows stack in the cell' }],
  recommended: { index: 2, reason: 'It keeps the grid rule simple.' },
};

const rowsOf = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.qc-option')];
const sendOf = (root: HTMLElement): HTMLButtonElement => root.querySelector<HTMLButtonElement>('.qc-send')!;
const fieldOf = (root: HTMLElement): HTMLTextAreaElement => root.querySelector<HTMLTextAreaElement>('.qc-own-field')!;
const type = (field: HTMLTextAreaElement, text: string): void => {
  field.value = text;
  field.dispatchEvent(new Event('input'));
};
const key = (node: HTMLElement, name: string, shift = false): void => {
  node.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey: shift, bubbles: true }));
};

describe('the question card', () => {
  it('draws the recommended option first, with the catalog word and its reason', () => {
    const card = createQuestionCard(closed, deps);
    const rows = rowsOf(card.element);
    expect(rows.map((row) => row.dataset['index'])).toEqual(['2', '0', '1']);
    expect(rows[0]!.querySelector('.qc-rec')!.textContent).toBe(` · ${i18n.t('cards.question.recommended')}`);
    expect(rows[0]!.querySelector('.qc-why')!.textContent).toBe('It keeps the grid rule simple.');
    expect(rows[0]!.getAttribute('aria-describedby')).toBe(rows[0]!.querySelector('.qc-why')!.id);
    expect(rows[1]!.querySelector('.qc-rec')).toBeNull();
    expect(card.element.querySelector('.qc-context.needs-you')!.textContent).toBe('blocks P2 Placement engine');
  });

  it('picks nothing in advance, and Send stays off until something is chosen', () => {
    const card = createQuestionCard(closed, deps, { onSend: () => undefined });
    expect(rowsOf(card.element).every((row) => row.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(card.answer()).toBeNull();
    expect(sendOf(card.element).disabled).toBe(true);
    expect(sendOf(card.element).textContent).toBe(i18n.t('cards.question.send'));
    rowsOf(card.element)[1]!.click();
    expect(sendOf(card.element).disabled).toBe(false);
    expect(card.answer()).toEqual({ picks: [0] });
  });

  it('one answer: a radio group, a pick replaces the one before', () => {
    const card = createQuestionCard(closed, deps);
    const group = card.element.querySelector('.qc-options')!;
    expect(group.getAttribute('role')).toBe('radiogroup');
    expect(group.getAttribute('aria-label')).toBe(i18n.t('cards.question.one'));
    const rows = rowsOf(card.element);
    expect(rows.map((row) => row.getAttribute('role'))).toEqual(['radio', 'radio', 'radio']);
    rows[0]!.click();
    rows[2]!.click();
    expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
    expect(card.answer()).toEqual({ picks: [1] });
  });

  it('one answer: one tab stop, the arrows move and choose', () => {
    document.body.replaceChildren();
    const card = createQuestionCard(closed, deps);
    document.body.appendChild(card.element);
    const rows = rowsOf(card.element);
    expect(rows.map((row) => row.tabIndex)).toEqual([0, -1, -1]);
    rows[0]!.focus();
    key(rows[0]!, 'ArrowDown');
    expect(document.activeElement).toBe(rows[1]);
    expect(card.answer()).toEqual({ picks: [0] });
    expect(rows.map((row) => row.tabIndex)).toEqual([-1, 0, -1]);
    key(rows[1]!, 'ArrowUp');
    key(rows[0]!, 'ArrowUp');
    expect(document.activeElement).toBe(rows[2]);
    expect(card.answer()).toEqual({ picks: [1] });
  });

  it('several answers: checkboxes that toggle, Space on the focused one', () => {
    const card = createQuestionCard({ ...closed, mode: 'several' }, deps);
    const group = card.element.querySelector('.qc-options')!;
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe(i18n.t('cards.question.several'));
    const rows = rowsOf(card.element);
    expect(rows.every((row) => row.getAttribute('role') === 'checkbox' && row.tabIndex === 0)).toBe(true);
    expect(rows.every((row) => row.querySelector('.qc-mark.box') !== null)).toBe(true);
    rows[0]!.click();
    key(rows[1]!, ' ');
    expect(card.answer()).toEqual({ picks: [0, 2] });
    rows[0]!.click();
    expect(card.answer()).toEqual({ picks: [0] });
  });

  it('always has the own-answer field, and typing in it chooses it', () => {
    const changes: (QuestionAnswer | null)[] = [];
    const card = createQuestionCard(closed, deps, { onSend: () => undefined, onChange: (answer) => changes.push(answer) });
    const field = fieldOf(card.element);
    expect(card.element.querySelector('.qc-own-label')!.textContent).toBe(i18n.t('cards.question.own'));
    expect((card.element.querySelector('.qc-own-label') as HTMLLabelElement).htmlFor).toBe(field.id);
    rowsOf(card.element)[0]!.click();
    type(field, 'Ask once per session');
    expect(card.answer()).toEqual({ picks: [], own: 'Ask once per session' });
    expect(rowsOf(card.element).every((row) => row.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(card.element.querySelector('.qc-own.on')).not.toBeNull();
    type(field, '');
    expect(sendOf(card.element).disabled).toBe(true);
    expect(changes).toEqual([{ picks: [2] }, { picks: [], own: 'Ask once per session' }, null]);
  });

  it('several answers: the own words ride beside the picks', () => {
    const card = createQuestionCard({ ...closed, mode: 'several' }, deps);
    rowsOf(card.element)[1]!.click();
    type(fieldOf(card.element), 'and log it');
    expect(card.answer()).toEqual({ picks: [0], own: 'and log it' });
  });

  it('an open question shows the field alone and sends its words', async () => {
    const sent: QuestionAnswer[] = [];
    const card = createQuestionCard({ title: 'Name of the layout file', text: 'Where should the tool keep its layouts?' }, deps, {
      onSend: (answer) => {
        sent.push(answer);
      },
    });
    expect(card.element.classList.contains('is-open')).toBe(true);
    expect(card.element.querySelector('.qc-options')).toBeNull();
    const field = fieldOf(card.element);
    type(field, 'layouts.json');
    key(field, 'Enter', true);
    expect(sent).toEqual([]);
    key(field, 'Enter');
    await Promise.resolve();
    expect(sent).toEqual([{ picks: [], own: 'layouts.json' }]);
  });

  it('Send hands the answer over and turns into the answered form; false keeps it open', async () => {
    let reply: boolean = false;
    const card = createQuestionCard(closed, deps, { onSend: async () => reply });
    rowsOf(card.element)[0]!.click();
    sendOf(card.element).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(card.element.classList.contains('is-closed')).toBe(true);
    expect(sendOf(card.element).disabled).toBe(false);
    reply = true;
    sendOf(card.element).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(card.element.classList.contains('is-answered')).toBe(true);
    expect([...card.element.querySelectorAll('.qc-answer-line')].map((line) => line.textContent)).toEqual(['All matching windows stack in the cell']);
  });

  it('rests Send while the host is busy', () => {
    const card = createQuestionCard(closed, deps, { onSend: () => undefined });
    rowsOf(card.element)[0]!.click();
    card.setBusy(true);
    expect(sendOf(card.element).disabled).toBe(true);
    card.setBusy(false);
    expect(sendOf(card.element).disabled).toBe(false);
  });

  it('draws no Send of its own where the host shares one', () => {
    const card = createQuestionCard(closed, deps);
    expect(card.element.querySelector('.qc-send')).toBeNull();
  });

  it('the answered form shows the answer and no controls', () => {
    const card = createQuestionCard({ ...closed, answered: { picks: [0], own: 'and tell me' } }, deps, { onSend: () => undefined });
    const root = card.element;
    expect(root.querySelector('.qc-context')!.textContent).toBe(i18n.t('cards.question.answered'));
    expect(root.querySelector('.qc-answer-label')!.textContent).toBe(i18n.t('cards.question.your_answer'));
    expect([...root.querySelectorAll('.qc-answer-line')].map((line) => line.textContent)).toEqual(['Only the newest window moves', 'and tell me']);
    expect(root.querySelectorAll('button:not([hidden]), textarea, [role="radio"], [role="checkbox"]').length).toBe(0);
    expect(card.answer()).toEqual({ picks: [0], own: 'and tell me' });
  });

  it('an answer given elsewhere (nothing to show here) says answered, without an empty answer box (req-899)', () => {
    const root = createQuestionCard({ ...closed, answered: { picks: [] } }, deps).element;
    expect(root.classList.contains('is-answered')).toBe(true);
    expect(root.querySelector('.qc-context')!.textContent).toBe(i18n.t('cards.question.answered'));
    expect(root.querySelector('.qc-answer')).toBeNull();
    expect(root.querySelectorAll('button:not([hidden]), textarea, [role="radio"], [role="checkbox"]').length).toBe(0);
  });

  it('keeps the draft across an update of the same question', () => {
    const card = createQuestionCard(closed, deps);
    rowsOf(card.element)[1]!.click();
    card.update({ ...closed, context: { text: 'the run waits' } });
    expect(card.answer()).toEqual({ picks: [0] });
    expect(rowsOf(card.element)[1]!.getAttribute('aria-checked')).toBe('true');
    card.update({ ...closed, title: 'Another question' });
    expect(card.answer()).toBeNull();
  });

  it('names every catalog key it reads', () => {
    for (const name of ['recommended', 'own', 'send', 'answered', 'your_answer', 'one', 'several']) {
      expect(i18n.has(`cards.question.${name}`), name).toBe(true);
    }
  });
});

describe('the question text folds after three lines (req-898)', () => {
  /** jsdom lays nothing out: the spec states the text's heights itself. */
  const heights = (node: HTMLElement, scroll: number, client: number): void => {
    Object.defineProperty(node, 'scrollHeight', { configurable: true, value: scroll });
    Object.defineProperty(node, 'clientHeight', { configurable: true, value: client });
  };

  const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

  it('leaves a text that hides fewer than five lines whole, with no control', async () => {
    const card = createQuestionCard(closed, deps);
    document.body.append(card.element);
    // Seven lines against a clamp of three hide four.
    heights(card.element.querySelector<HTMLElement>('.qc-fold > .qc-text')!, 175, 75);
    await frame();
    expect(card.element.querySelector<HTMLButtonElement>('.qc-more')!.hidden).toBe(true);
    expect(card.element.querySelector('.qc-fold')!.classList.contains('is-whole')).toBe(true);
    card.dispose();
  });

  it('folds from five hidden lines: the row says how many, opens it in place, and a quiet chevron below folds it back', async () => {
    const card = createQuestionCard(closed, deps);
    document.body.append(card.element);
    const text = card.element.querySelector<HTMLElement>('.qc-fold > .qc-text')!;
    expect(card.element.querySelector<HTMLButtonElement>('.qc-more')!.hidden).toBe(true);
    heights(text, 200, 75);
    await frame();
    const more = card.element.querySelector<HTMLButtonElement>('.qc-fold > .qc-more')!;
    expect(more.textContent).toBe('5 more lines');
    expect(more.title).toBe('Show the whole question');
    expect(card.element.querySelector('.qc-fold')!.classList.contains('is-folded')).toBe(true);
    expect(more.previousElementSibling).toBe(text);
    expect(more.getAttribute('aria-expanded')).toBe('false');
    more.click();
    expect(card.element.querySelector('.qc-fold')!.classList.contains('is-open')).toBe(true);
    const back = card.element.querySelector<HTMLButtonElement>('.qc-fold > .qc-more-back')!;
    expect(more.hidden).toBe(true);
    expect(back.hidden).toBe(false);
    expect(back.getAttribute('aria-label')).toBe('Fold the question');
    // A redraw (a pick) keeps it open.
    rowsOf(card.element)[0]!.click();
    card.update(closed);
    expect(card.element.querySelector('.qc-fold')!.classList.contains('is-open')).toBe(true);
    card.element.querySelector<HTMLButtonElement>('.qc-more-back')!.click();
    expect(card.element.querySelector('.qc-fold')!.classList.contains('is-open')).toBe(false);
    card.dispose();
  });
});
