// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationCard, ConversationCardContext, ConversationCardRenderer, ConversationMessage, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import { CardRenderersService } from '../card-renderers.service';
import type { ConversationPanelApi } from '../panel-api';
import { createRenderedCards } from './rendered-card';
import { createTargetThread } from './target-view';
import type { TargetController } from './targets';

/**
 * Card renderers in the base transcript (req-942, SDK 1.167): a card that names a renderer is drawn by the plugin that
 * registered it, its text where none does; a step of a turn may be such a card. The registry keeps each plugin in its
 * own namespace.
 */

const CARD: ConversationCard = { id: 'p-1', kind: 'card', text: 'Tasks · 2', render: { renderer: 'assistant.task-block', data: { n: 2 } } };

function host(busy = false) {
  const acted: string[] = [];
  return { acted, actions: { activeId: () => 't.mc', busy: () => busy, act: (cardId: string, actionId: string, text?: string) => (acted.push(`${cardId}:${actionId}:${text ?? ''}`), Promise.resolve()) } };
}

const custom = (entry: TranscriptEntry): Extract<TranscriptEntry, { kind: 'custom' }> => {
  if (entry.kind !== 'custom') {
    throw new Error(`a custom entry, not ${entry.kind}`);
  }
  return entry;
};

describe('the registry of card renderers (req-942)', () => {
  it("keeps each plugin in its own namespace, refuses a taken id, and tells its listeners of every change", () => {
    const registry = new CardRenderersService();
    const changes = vi.fn();
    registry.onChange(changes);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const draw = () => ({ node: document.createElement('div') });
    expect(registry.register('assistant', { id: 'tickets.card', draw })).toBeTypeOf('function');
    expect(registry.register('assistant', { id: 'assistant.', draw })).toBeTypeOf('function');
    expect(registry.get('tickets.card', 't', 'tickets')).toBeNull();
    const first: ConversationCardRenderer = { id: 'assistant.task-block', draw };
    const off = registry.register('assistant', first);
    registry.register('assistant', { id: 'assistant.task-block', draw });
    expect(registry.get('assistant.task-block', 'assistant.chat', 'assistant')).toBe(first);
    expect(warn).toHaveBeenCalledTimes(3);
    off();
    expect(registry.get('assistant.task-block', 'assistant.chat', 'assistant')).toBeNull();
    expect(changes).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('a renderer draws only the cards of its own targets (review of req-942)', () => {
  it("draws its plugin's targets and those it names, and leaves every other target's card to its text", () => {
    const registry = new CardRenderersService();
    const own: ConversationCardRenderer = { id: 'assistant.question-send', draw: () => ({ node: document.createElement('div') }) };
    const named: ConversationCardRenderer = { id: 'tickets.plan', targets: ['pia.chat'], draw: () => ({ node: document.createElement('div') }) };
    registry.register('assistant', own);
    registry.register('tickets', named);
    expect(registry.get('assistant.question-send', 'assistant.chat', 'assistant')).toBe(own);
    expect(registry.get('assistant.question-send', 'pia.chat', 'tickets')).toBeNull();
    expect(registry.get('assistant.question-send', 'remote.peer', null)).toBeNull();
    expect(registry.get('tickets.plan', 'pia.chat', 'pia')).toBe(named);
    expect(registry.get('tickets.plan', 'other', 'other')).toBeNull();
  });
});

describe('a card a plugin draws (req-942)', () => {
  it("is drawn by its renderer, whose context runs the card's buttons and knows whether a turn runs", async () => {
    let seen: ConversationCardContext | null = null;
    const renderer: ConversationCardRenderer = {
      id: 'assistant.task-block',
      version: () => 'v7',
      draw: (card, context) => {
        seen = context;
        const node = document.createElement('div');
        node.textContent = `drawn ${(card.render?.data as { n: number }).n}`;
        return { node };
      },
    };
    const rerender = vi.fn();
    const { acted, actions } = host(true);
    const cards = createRenderedCards({ conversations: { cardRenderer: (id: string, target: string) => (id === renderer.id && target === 't.mc' ? renderer : null) } } as unknown as ConversationPanelApi, actions, rerender);
    const entry = custom(cards.entry('k', CARD));
    expect(entry.version).toContain('assistant.task-block|1|v7|');
    expect(entry.render().textContent).toBe('drawn 2');
    await seen!.act('answer', '{"text":"x"}');
    expect(acted).toEqual(['p-1:answer:{"text":"x"}']);
    expect(seen!.busy()).toBe(true);
    seen!.rerender();
    seen!.rerender();
    expect(rerender).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(rerender).toHaveBeenCalledTimes(1);
  });

  it('stands as its text where no plugin draws it, and where its renderer throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const none = createRenderedCards({ conversations: { cardRenderer: () => null } } as unknown as ConversationPanelApi, host().actions, () => undefined);
    expect(custom(none.entry('k', CARD)).render().textContent).toContain('Tasks · 2');
    const broken: ConversationCardRenderer = {
      id: 'assistant.task-block',
      draw: () => {
        throw new Error('broken');
      },
    };
    const failing = createRenderedCards({ conversations: { cardRenderer: () => broken } } as unknown as ConversationPanelApi, host().actions, () => undefined);
    expect(custom(failing.entry('k', CARD)).render().textContent).toContain('Tasks · 2');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('the thread draws rendered cards and steps (req-942)', () => {
  function thread(messages: readonly ConversationMessage[], renderers: Map<string, ConversationCardRenderer>) {
    let entries: readonly TranscriptEntry[] = [];
    const listeners = new Set<() => void>();
    const targets = {
      activeId: () => 't.mc',
      thread: () => ({ id: 'chat', title: 'Chat', messages }),
      busy: () => false,
      busySince: () => null,
      noticeDismiss: () => null,
      choices: () => null,
      subscribe: () => () => undefined,
      act: () => Promise.resolve(),
      messageActions: () => true,
    } as unknown as TargetController;
    const api = {
      i18n,
      documents: { active: () => null, onChange: () => () => undefined, open: () => Promise.resolve() },
      links: { onChange: () => () => undefined, parseInline: (text: string) => [{ kind: 'text', text }] },
      ui: {
        icon: () => document.createElement('span'),
        createTranscript: () => ({ element: document.createElement('div'), update: (next: readonly TranscriptEntry[]) => void (entries = next), dispose: () => undefined }),
        createQuestionCard: () => ({ element: document.createElement('div'), update: () => undefined }),
      },
      editor: { handOverCard: () => null },
      conversations: {
        cardRenderer: (id: string) => renderers.get(id) ?? null,
        onCardRenderers: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
      },
    } as unknown as ConversationPanelApi;
    const view = createTargetThread(api, targets);
    view.render();
    return { entries: () => entries, changed: () => listeners.forEach((listener) => listener()), view, listeners };
  }

  const drawn = (text: string): ConversationCardRenderer => ({
    id: 'assistant.task-block',
    draw: () => {
      const node = document.createElement('div');
      node.textContent = text;
      return { node };
    },
  });

  it("draws a message's card through its renderer, and redraws when a renderer registers late", () => {
    const renderers = new Map<string, ConversationCardRenderer>();
    const t = thread([{ id: 'a1', role: 'agent', text: '', cards: [CARD] }], renderers);
    const before = custom(t.entries().find((entry) => entry.key === 'm:a1.card0')!);
    expect(before.render().textContent).toContain('Tasks · 2');
    renderers.set('assistant.task-block', drawn('the task block'));
    t.changed();
    expect(custom(t.entries().find((entry) => entry.key === 'm:a1.card0')!).render().textContent).toBe('the task block');
    t.view.destroy();
    expect(t.listeners.size).toBe(0);
  });

  it("puts a card among the turn's steps in their order, and keeps `tools` for a target without entries", () => {
    const renderers = new Map([['assistant.task-block', drawn('the task block')]]);
    const read = { name: 'Read', state: 'done' as const, target: 'a.md' };
    const t = thread([{ id: 'a1', role: 'agent', text: 'Done.', steps: { label: '1 read · 1 list', tools: [read], entries: [{ tool: read }, { card: CARD }] } }], renderers);
    const fold = t.entries().find((entry) => entry.kind === 'fold') as Extract<TranscriptEntry, { kind: 'fold' }>;
    expect(fold.entries.map((entry) => entry.kind)).toEqual(['tool', 'custom']);
    expect(custom(fold.entries[1]!).render().textContent).toBe('the task block');
    const old = thread([{ id: 'a1', role: 'agent', text: 'Done.', steps: { label: '1 read', tools: [read] } }], renderers);
    expect((old.entries().find((entry) => entry.kind === 'fold') as Extract<TranscriptEntry, { kind: 'fold' }>).entries.map((entry) => entry.kind)).toEqual(['tool']);
    // Review of req-942: an empty `entries` leaves the tool calls to show.
    const empty = thread([{ id: 'a1', role: 'agent', text: 'Done.', steps: { label: '1 read', tools: [read], entries: [] } }], renderers);
    expect((empty.entries().find((entry) => entry.kind === 'fold') as Extract<TranscriptEntry, { kind: 'fold' }>).entries.map((entry) => entry.kind)).toEqual(['tool']);
  });

  it('lets go of what a plugin drew once it leaves the thread, and of everything when the thread goes', () => {
    const destroyed: string[] = [];
    const renderer: ConversationCardRenderer = {
      id: 'assistant.task-block',
      draw: (card) => ({ node: document.createElement('div'), destroy: () => destroyed.push(card.id) }),
    };
    const renderers = new Map([['assistant.task-block', renderer]]);
    const messages: ConversationMessage[] = [{ id: 'a1', role: 'agent', text: '', cards: [CARD, { ...CARD, id: 'p-2' }] }];
    const t = thread(messages, renderers);
    t.entries().filter((entry) => entry.kind === 'custom').forEach((entry) => custom(entry).render());
    messages.splice(0, 1, { id: 'a1', role: 'agent', text: '', cards: [CARD] });
    t.view.render();
    expect(destroyed).toEqual(['p-2']);
    renderers.delete('assistant.task-block');
    t.changed();
    expect(destroyed).toEqual(['p-2', 'p-1']);
    renderers.set('assistant.task-block', renderer);
    t.changed();
    custom(t.entries().find((entry) => entry.key === 'm:a1.card0')!).render();
    t.view.destroy();
    expect(destroyed).toEqual(['p-2', 'p-1', 'p-1']);
  });
});

describe('a redraw stays cheap on every token (review of req-943)', () => {
  it('looks a renderer up once per id and target in a pass, and reads a card object as its version once', () => {
    const renderer: ConversationCardRenderer = { id: 'assistant.task-block', draw: () => ({ node: document.createElement('div') }) };
    const lookup = vi.fn(() => renderer);
    const cards = createRenderedCards({ conversations: { cardRenderer: lookup } } as unknown as ConversationPanelApi, host().actions, () => undefined);
    const stringify = vi.spyOn(JSON, 'stringify');
    const first = { ...CARD };
    const second = { ...CARD, id: 'p-2' };
    cards.entry('a', first);
    cards.entry('b', second);
    cards.settle();
    expect(lookup).toHaveBeenCalledTimes(1);
    cards.entry('a', first);
    cards.entry('b', second);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(stringify.mock.calls.filter(([value]) => value === first || value === second)).toHaveLength(2);
    stringify.mockRestore();
  });
});

describe('a renderer is drawn inside guards (review of req-942)', () => {
  const api = (renderer: ConversationCardRenderer): ConversationPanelApi => ({ conversations: { cardRenderer: () => renderer } }) as unknown as ConversationPanelApi;

  it('a redraw that hands back the same node keeps it; another node lets the first go', () => {
    const destroyed: number[] = [];
    let node = document.createElement('div');
    let n = 0;
    const renderer: ConversationCardRenderer = { id: 'assistant.task-block', draw: () => ({ node, destroy: ((k) => () => destroyed.push(k))(++n) }) };
    const cards = createRenderedCards(api(renderer), host().actions, () => undefined);
    custom(cards.entry('k', CARD)).render();
    custom(cards.entry('k', CARD)).render();
    expect(destroyed).toEqual([]);
    node = document.createElement('div');
    custom(cards.entry('k', CARD)).render();
    expect(destroyed).toEqual([2]);
  });

  it('data that cannot be a version, and a draw that hands back no node, stand as the text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const renderer = { id: 'assistant.task-block', draw: () => document.createElement('div') } as unknown as ConversationCardRenderer;
    const cards = createRenderedCards(api(renderer), host().actions, () => undefined);
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    expect(custom(cards.entry('a', { ...CARD, render: { renderer: renderer.id, data: cyclic } })).render().textContent).toContain('Tasks · 2');
    expect(custom(cards.entry('b', { ...CARD, render: { renderer: renderer.id, data: { big: 1n } } })).render().textContent).toContain('Tasks · 2');
    expect(custom(cards.entry('c', CARD)).render().textContent).toContain('Tasks · 2');
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });

  it('a rerender asked while drawing waits for the draw to end, and none runs after the thread went', async () => {
    const rerender = vi.fn();
    const renderer: ConversationCardRenderer = {
      id: 'assistant.task-block',
      draw: (_card, context) => {
        context.rerender();
        expect(rerender).not.toHaveBeenCalled();
        return { node: document.createElement('div') };
      },
    };
    const cards = createRenderedCards(api(renderer), host().actions, rerender);
    custom(cards.entry('k', CARD)).render();
    await Promise.resolve();
    expect(rerender).toHaveBeenCalledTimes(1);
    custom(cards.entry('k', CARD)).render();
    cards.destroy();
    await Promise.resolve();
    expect(rerender).toHaveBeenCalledTimes(1);
  });
});
