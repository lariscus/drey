// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationCard, ConversationTarget, ConversationThread, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { createTargetThread } from './target-view';
import { hostParts } from './composer-fixtures';
import { createTargetController } from './targets';
import { fakeTranscriptApi } from './transcript-fake';
import { targetTurns } from './turn-fake';

/**
 * A target's question card (req-941, req-899): a target's card that asks the owner — the worker's question in a
 * ticket's chat — is the one question card with its own Send; the proposal card stands as the hand-over provider's
 * card. The Assistant's note-chat case stays with the Assistant: the base host draws no note chat.
 */

const QUESTION: ConversationCard = {
  id: 'ask:r-1',
  kind: 'card',
  text: '',
  question: {
    title: 'Global shortcut',
    context: { text: 'the run waits', tone: 'needs-you' },
    text: 'Which keys open the tool?',
    options: [{ label: 'Ctrl + Alt + G' }, { label: 'Win + Alt + G' }],
    recommended: { index: 1, reason: 'Free on a stock Windows 11.' },
    mode: 'one',
  },
};

const threadWith = (card: ConversationCard, extra: ConversationThread['messages'] = []): ConversationThread => ({
  id: 'chat',
  title: 'T-0012',
  messages: [{ id: 'm-0', role: 'agent', text: 'I need one answer before I wire the shortcut.' }, { id: 'm-1', role: 'agent', text: '', cards: [card] }, ...extra],
});

function world(take: boolean) {
  const open = threadWith(QUESTION, [{ id: 'm-2', role: 'agent', text: 'Build started T-0031.', handOver: { ref: 'T-0031' } }]);
  const taken = threadWith({ ...QUESTION, question: { ...QUESTION.question!, answered: { picks: [1] } } });
  const act = vi.fn((_cardId: string, _actionId: string, _text?: string) => Promise.resolve(take ? taken : open));
  const target: ConversationTarget = { id: 't.mc', label: 'Pia', thread: () => Promise.resolve(open), send: () => Promise.resolve(open), act, newThread: () => Promise.resolve(open) };
  const fake = fakeTranscriptApi();
  const proposal = document.createElement('div');
  proposal.className = 'pc';
  const handOverCard = vi.fn(() => ({ element: proposal, dispose: () => undefined }));
  const api = {
    ...fake.api,
    i18n,
    editor: { handOverCard, openHandOver: () => undefined },
    backend: { invoke: () => Promise.resolve({}) },
    links: { onChange: () => () => undefined, parseInline: (text: string) => [{ kind: 'text', text }], open: () => Promise.resolve() },
    documents: { onChange: () => () => undefined, active: () => null, open: () => Promise.resolve() },
    conversations: { targets: () => [target], startTurn: targetTurns(() => [target]), onTargetsChange: () => () => undefined, select: () => undefined, onSelect: () => () => undefined, cardRenderer: () => null, onCardRenderers: () => () => undefined },
  } as unknown as ConversationPanelApi;
  return { api, fake, act, handOverCard, proposal };
}

async function shown(take: boolean) {
  const w = world(take);
  const controller = createTargetController(w.api, hostParts(w.api));
  const view = createTargetThread(w.api, controller);
  controller.subscribe(() => view.render());
  controller.select('t.mc');
  await new Promise((resolve) => setTimeout(resolve, 0));
  /** The question card as the transcript would draw it now. */
  const card = (): HTMLElement => {
    const entry = w.fake.entries().find((one) => one.key === 'm:m-1.card0');
    if (entry?.kind !== 'custom') {
      throw new Error('no question card');
    }
    return entry.render();
  };
  return { ...w, card };
}

const rowsOf = (card: HTMLElement): HTMLElement[] => [...card.querySelectorAll<HTMLElement>('.qc-option')];

describe("the worker's question in a ticket's chat (req-899, the base's copy)", () => {
  it('is the one question card: the recommended answer first with its reason, nothing picked, the field there, Send off', async () => {
    const { card } = await shown(true);
    const node = card();
    expect(node.classList.contains('qc')).toBe(true);
    expect(node.querySelector('.qc-title')?.textContent).toBe('Global shortcut');
    expect(node.querySelector('.qc-context.needs-you')?.textContent).toBe('the run waits');
    expect(rowsOf(node).map((row) => row.querySelector('.qc-label')?.firstChild?.textContent)).toEqual(['Win + Alt + G', 'Ctrl + Alt + G']);
    expect(rowsOf(node)[0]?.querySelector('.qc-why')?.textContent).toBe('Free on a stock Windows 11.');
    expect(rowsOf(node).map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    expect(node.querySelector('.qc-own-field')).not.toBeNull();
    expect(node.querySelector<HTMLButtonElement>('.qc-send')?.disabled).toBe(true);
  });

  it('its own Send hands his answer to the target, and the card shows it once the target took it', async () => {
    const { card, act } = await shown(true);
    const node = card();
    rowsOf(node)[0]!.click();
    node.querySelector<HTMLButtonElement>('.qc-send')!.click();
    await vi.waitFor(() => expect(act).toHaveBeenCalledWith('ask:r-1', 'answer', JSON.stringify({ picks: [1] })));
    await vi.waitFor(() => expect(node.classList.contains('is-answered')).toBe(true));
    expect([...node.querySelectorAll('.qc-answer-line')].map((line) => line.textContent)).toEqual(['Win + Alt + G']);
    expect(card().querySelector('.qc-send')).toBeNull();
  });

  it('an answer the target did not take keeps the card open with what he chose; a redraw keeps the same card', async () => {
    const { card, act } = await shown(false);
    const node = card();
    rowsOf(node)[1]!.click();
    node.querySelector<HTMLButtonElement>('.qc-send')!.click();
    await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(node.classList.contains('is-answered')).toBe(false);
    expect(card()).toBe(node);
    expect(rowsOf(card()).map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(card().querySelector<HTMLButtonElement>('.qc-send')?.disabled).toBe(false);
  });
});

describe('the proposal card in a target chat (req-899, the base’s copy)', () => {
  it("a ticket chat's build line is the hand-over provider's card — the plan card the tickets plugin draws", async () => {
    const { fake, handOverCard, proposal } = await shown(true);
    const entry = fake.entries().find((one) => one.key === 'card:m-2');
    expect(entry?.kind === 'custom' ? entry.render() : null).toBe(proposal);
    expect(handOverCard).toHaveBeenCalledWith('T-0031', undefined);
  });
});
