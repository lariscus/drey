// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a spec draws the real card; the plugin itself gets it as `api.ui.createDecisionCard`
import { createDecisionCard } from '../../../libs/cards/src/decision-card';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the same
import { createQuestionCard } from '../../../libs/cards/src/question-card';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host, which owns the catalog at runtime
import { i18n } from '../../../shared/i18n';
import type { ChatNoteTurn } from '../shared/chat-note.js';
import { createQuestionCards, questionView, type CardState } from './chat-questions';

type Api = Parameters<typeof createQuestionCards>[0];

/** req-810 on the shared card (ADR-0148): Pia's questions in a note chat. */
const t = (key: string, params?: Record<string, unknown>): string => (params === undefined ? key : `${key}:${JSON.stringify(params)}`);

const AT = '2026-12-10T11:02:31';
const PLATFORM = { q: 'Platform — macOS, Linux, or both?', options: ['macOS', 'Linux', 'Both'], recommended: 2, form: { about: 'Each system needs a way of its own to move a window.', ifNothing: 'I plan for both.', reasons: ['You use it.', 'It is open.', 'The frame is the same.'] } };
const KEEPER = { q: 'Who is the keeper?', options: ['The family as a whole', 'Individual squirrels'] };
const QUESTIONS = [PLATFORM, KEEPER];

const his = (answers: ChatNoteTurn['meta']['answers']): ChatNoteTurn => ({ role: 'user', at: AT, meta: { answers }, text: '', attachments: [], tool: [], context: [], contextStatus: null, start: 0 });

/** One drawn card or the Send, as the card renderers draw them (req-942): its key and its node. */
interface Drawn {
  readonly key: string;
  readonly node: HTMLElement;
}

function setup(next?: ChatNoteTurn) {
  const sent: { text: string; answers: unknown }[] = [];
  let busy = false;
  const api = { i18n: { t }, ui: {
    createDecisionCard: (view, callbacks) => createDecisionCard(view, { t: i18n.t.bind(i18n), icon: () => document.createElement('i') }, callbacks),
    createQuestionCard: (view, callbacks) => createQuestionCard(view, { t: i18n.t.bind(i18n) }, callbacks),
  } } as Api;
  const cards = createQuestionCards(api, {
    send: async (text, answers) => {
      sent.push({ text, answers });
      return true;
    },
    busy: () => busy,
    rerender: () => undefined,
  });
  /** What the chat shows now (req-943: the states `turn-cards.ts` gives the cards): each drawn once, as mounted. */
  const draw = (): Drawn[] => {
    const id = 'chats/a.md#t0';
    const answers = next?.meta.answers ?? [];
    const drawn = QUESTIONS.map((question, qi): Drawn => {
      const answer = answers.find((entry) => entry.q === question.q);
      const state: CardState = next === undefined ? 'open' : answer !== undefined ? 'answered' : 'closed';
      return { key: `${id}.q${qi}`, node: cards.card(id, QUESTIONS, qi, state, answer) };
    });
    return next === undefined ? [...drawn, { key: `${id}.qsend`, node: cards.sendBar(id, QUESTIONS) }] : drawn;
  };
  return { sent, draw, setBusy: (on: boolean): void => { busy = on; } };
}

const cardNodes = (drawn: readonly Drawn[]): HTMLElement[] => drawn.filter((item) => /\.q\d$/.test(item.key)).map((item) => item.node);
const bar = (drawn: readonly Drawn[]): HTMLElement | undefined => drawn.find((item) => item.key.endsWith('.qsend'))?.node;
const rowsOf = (card: HTMLElement | undefined): HTMLElement[] => [...(card?.querySelectorAll<HTMLElement>('.dc-option') ?? [])];
const labelOf = (row: HTMLElement): string => row.querySelector('.dc-label')?.firstChild?.textContent ?? '';
const type = (card: HTMLElement | undefined, text: string): HTMLTextAreaElement => {
  const field = card?.querySelector<HTMLTextAreaElement>('.dc-field');
  if (field === null || field === undefined) {
    throw new Error('no field');
  }
  field.value = text;
  field.dispatchEvent(new Event('input'));
  return field;
};

describe("Pia's questions on the shared card (req-810)", () => {
  it('while they are open: the shared card per question with what stands around it, no Send of its own, and the one Send resting', () => {
    const { draw } = setup();
    const drawn = draw();
    const [first, second] = cardNodes(drawn);
    expect(drawn.map((item) => item.key.replace('chats/a.md#t0', ''))).toEqual(['.q0', '.q1', '.qsend']);
    expect(first?.querySelector('.dc-title')?.textContent).toBe(PLATFORM.q);
    expect(first?.textContent).toContain(PLATFORM.form.about);
    expect(first?.textContent).toContain('If you do nothingI plan for both.');
    expect(rowsOf(first).map((row) => row.querySelector('.dc-why')?.textContent)).toEqual(['The frame is the same.', 'You use it.', 'It is open.']);
    expect(first?.querySelector('.dc-gaps')).toBeNull();
    // A question of an older chat has only its answers, and nobody is told that something is missing.
    expect(second?.querySelector('.dc-gaps, .dc-lead')).toBeNull();
    expect(first?.querySelector('.dc-field')).not.toBeNull();
    expect(second?.querySelector('.dc-field')).not.toBeNull();
    const send = bar(drawn)?.querySelector<HTMLButtonElement>('button');
    expect(send?.textContent).toBe('assistant.question.send_none');
    expect(send?.disabled).toBe(true);
    expect(bar(drawn)?.querySelector('.question-send-count')?.textContent).toBe('assistant.question.count_none');
  });

  it('her recommendation is the first row and nothing is ticked in advance', () => {
    const [first, second] = cardNodes(setup().draw());
    expect(rowsOf(first).map(labelOf)).toEqual(['Both', 'macOS', 'Linux']);
    expect(rowsOf(first)[0]?.querySelector('.dc-rec')).not.toBeNull();
    expect(rowsOf(first).map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
    expect(rowsOf(second).map(labelOf)).toEqual(['The family as a whole', 'Individual squirrels']);
    expect(second?.querySelector('.dc-rec')).toBeNull();
  });

  it('names what she left out, and how often she was asked for it', () => {
    const { incomplete } = questionView({ ...KEEPER, form: { reasons: ['Fair to all.', 'One who cares.'], returns: 2 } }, 'k');
    expect(incomplete?.returns).toBe(2);
    expect(incomplete?.faults.map(({ code }) => code)).toEqual(['about_missing', 'if_nothing_missing', 'recommendation_missing']);
  });

  it('a number picks the answer beside it, and writes in the field', () => {
    const [first] = cardNodes(setup().draw());
    const press = (at: Element | null | undefined): boolean => at!.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }));
    expect(press(first?.querySelector('.dc-field'))).toBe(true);
    expect(rowsOf(first).map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
    expect(press(rowsOf(first)[0])).toBe(false);
    expect(rowsOf(first).map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
  });

  it('a pick and a line of his own make the Send ready, and it names what it sends', () => {
    const { draw } = setup();
    const drawn = draw();
    const rows = rowsOf(cardNodes(drawn)[0]);
    rows[2]!.click();
    rows[1]!.click();
    expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    const after = draw();
    expect(bar(after)?.querySelector<HTMLButtonElement>('button')?.textContent).toBe('assistant.question.send:{"n":1}');
    expect(bar(after)?.querySelector('button')?.classList.contains('primary')).toBe(true);
    expect(bar(after)?.querySelector('.question-send-count')?.textContent).toBe('assistant.question.count:{"done":1,"total":2}');
    type(cardNodes(after)[1], 'The application');
    expect(bar(draw())?.querySelector<HTMLButtonElement>('button')?.textContent).toBe('assistant.question.send:{"n":2}');
  });

  it('several answered with one Send: one message to the composer — each question quoted with its answer under it — and the answers ride it', async () => {
    const { draw, sent } = setup();
    const rows = rowsOf(cardNodes(draw())[0]);
    rows[1]!.click();
    type(cardNodes(draw())[0], 'Windows too, later');
    rowsOf(cardNodes(draw())[1])[1]!.click();
    await vi.waitFor(() => expect(bar(draw())?.querySelector<HTMLButtonElement>('button')?.disabled).toBe(false));
    bar(draw())?.querySelector<HTMLButtonElement>('button')!.click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      text: '> Platform — macOS, Linux, or both?\nmacOS\nWindows too, later\n\n> Who is the keeper?\nIndividual squirrels',
      answers: [
        { q: PLATFORM.q, ticks: [0], own: 'Windows too, later' },
        { q: KEEPER.q, ticks: [1] },
      ],
    });
    // Sent: fresh cards, nothing ticked, the Send rests again.
    await vi.waitFor(() => expect(bar(draw())?.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true));
    expect(rowsOf(cardNodes(draw())[0]).map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
  });

  it('Enter in his own answer sends them all and Shift+Enter breaks the line; nothing goes while a turn runs', async () => {
    const { draw, sent, setBusy } = setup();
    const field = type(cardNodes(draw())[0], 'Not yet.');
    const enter = (shift: boolean): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Enter', shiftKey: shift, bubbles: true, cancelable: true });
    setBusy(true);
    field.dispatchEvent(enter(false));
    expect(sent).toHaveLength(0);
    expect(bar(draw())?.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
    setBusy(false);
    const shifted = enter(true);
    field.dispatchEvent(shifted);
    expect(shifted.defaultPrevented).toBe(false);
    expect(sent).toHaveLength(0);
    field.dispatchEvent(enter(false));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.answers).toEqual([{ q: PLATFORM.q, ticks: [], own: 'Not yet.' }]);
  });

  it('once he answered: the card shows its answer and no controls, the one he left shows the question alone, and there is no Send', () => {
    const drawn = setup(his([{ q: PLATFORM.q, ticks: [0, 1], own: 'Windows too, later' }])).draw();
    const [first, second] = cardNodes(drawn);
    expect(bar(drawn)).toBeUndefined();
    expect(first?.classList.contains('is-answered')).toBe(true);
    expect([...(first?.querySelectorAll('.qc-answer-line') ?? [])].map((line) => line.textContent)).toEqual(['macOS', 'Linux', 'Windows too, later']);
    expect(first?.querySelectorAll('.qc-option, textarea, button')).toHaveLength(0);
    expect(second?.className).toBe('question-left');
    expect(second?.textContent).toBe('Who is the keeper?');
  });

  it('typed past: his message without answers leaves every question alone and quiet', () => {
    expect(cardNodes(setup(his(undefined)).draw()).map((node) => node.className)).toEqual(['question-left', 'question-left']);
  });

  it('an open card keeps its node across a re-render, so the field keeps what he typed', () => {
    const { draw } = setup();
    const first = draw();
    rowsOf(cardNodes(first)[0])[0]!.click();
    type(cardNodes(first)[1], 'half a thought');
    const again = draw();
    // What he chose is not part of the card: a redraw hands back the same node.
    expect(cardNodes(again)[0]).toBe(cardNodes(first)[0]);
    expect(rowsOf(cardNodes(again)[0])[0]?.getAttribute('aria-checked')).toBe('true');
    expect(cardNodes(again)[1]?.querySelector<HTMLTextAreaElement>('.dc-field')?.value).toBe('half a thought');
  });
});
