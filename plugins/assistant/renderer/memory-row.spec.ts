// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationCard, DreyPluginApi, ModelTurn } from '../../../shared/plugin-api/renderer';
import strings from '../strings.en.json';
import type { ChatMemoryEntry } from '../shared/chat-note';
import { MEMORY_IPC, type MemoryPressed } from '../shared/memory-card';
import { memoryCards, MemoryRows } from './memory-row';

const entry = (more: Partial<ChatMemoryEntry>): ChatMemoryEntry => ({ kind: 'memory', id: 'm-1', state: 'kept', about: 'owner', words: 'said', text: 'ich arbeite freitags nie', ...more });

function show(first: ChatMemoryEntry, answer: MemoryPressed, after: ChatMemoryEntry = first) {
  const invoke = vi.fn(async () => answer);
  const t = (key: string, params: Record<string, string> = {}): string => (strings as Record<string, string>)[key]!.replace(/\{(\w+)\}/g, (_, name: string) => params[name]!);
  const renderer = new MemoryRows({ backend: { invoke }, i18n: { t }, ui: { icon: () => document.createElement('i') } } as unknown as DreyPluginApi).renderer([]);
  const cards = (one: ChatMemoryEntry): ConversationCard[] => memoryCards({ id: 'c.md#t1', chat: 'c.md', turn: { tool: [one] } } as unknown as ModelTurn);
  let shown = cards(first);
  const draw = (): void => document.body.replaceChildren(...shown.map((card) => renderer.draw(card, { act: async () => void (shown = cards(after)), busy: () => false, rerender: draw }).node));
  draw();
  return { invoke, asks: shown[0]!.asks };
}
const press = (label: string): void => [...document.querySelectorAll('button')].find((one) => one.textContent === label)!.click();
const words = (): string => document.body.textContent ?? '';

beforeEach(() => document.body.replaceChildren());

describe('a line of the memory under an answer', () => {
  it('shows it word for word with Undo, and says that it is undone', async () => {
    const w = show(entry({ change: { kept: 'a' } }), { kind: 'settled' }, entry({ state: 'undone' }));
    expect(w.asks).toBe(false);
    expect(words()).toContain('ich arbeite freitags nie');
    press('Undo');
    press('Undo');
    await vi.waitFor(() => expect(words()).toContain('Undone'));
    expect(w.invoke.mock.calls).toEqual([[MEMORY_IPC.undo, { chat: 'c.md', id: 'm-1' }]]);
    expect(document.querySelector('button')).toBeNull();
  });

  it('shows Old and New where it takes the place of a line', () => {
    show(entry({ about: 'project', text: 'jetzt am 29. januar', old: { id: 'x', text: 'am 15. Januar' }, private: true, change: { kept: 'a', left: 'x' } }), { kind: 'settled' });
    expect(words()).toContain('Corrected in the memoryPrivateOldam 15. JanuarNewjetzt am 29. januarUndo');
  });

  it('asks whether a kept line replaces another, with Undo beside it', async () => {
    const w = show(entry({ state: 'open', text: 'das meeting ist jetzt um 10', old: { id: 'x', text: 'Keine Meetings am Freitag.' }, change: { kept: 'a' } }), { kind: 'settled' });
    expect(words()).toBe('Remembered. Does it replace the old line?OldKeine Meetings am Freitag.Newdas meeting ist jetzt um 10UndoKeep bothReplace');
    press('Keep both');
    await vi.waitFor(() => expect(w.invoke.mock.calls).toEqual([[MEMORY_IPC.both, { chat: 'c.md', id: 'm-1' }]]));
    show(entry({ state: 'open', old: { id: 'x', text: 'alt' } }), { kind: 'settled' });
    expect([...document.querySelectorAll('button')].map(({ textContent }) => textContent)).toEqual(['Discard', 'Keep both', 'Replace']);
  });

  it('waits for his click on a card, and says why nothing was changed', async () => {
    const w = show(entry({ state: 'open' }), { kind: 'gone' });
    expect(w.asks).toBe(true);
    press('Keep');
    await vi.waitFor(() => expect(words()).toContain('This line has changed since.'));
    expect(w.invoke.mock.calls).toEqual([[MEMORY_IPC.keep, { chat: 'c.md', id: 'm-1' }]]);
  });
});
