/** Specs' world of the drafts (D-293): the real controller, drafts and watch over a target whose reads the spec answers. */
import type { ConversationPrivacy } from '../../../../shared/conversation';
import type { ConversationTarget, ConversationThread } from '../../../../shared/plugin-api/renderer';
import { hostParts } from './composer-fixtures';
import type { DraftStorage } from './draft-disk';
import { memoryStorage } from './draft-storage-fake';
import { DraftWatch } from './draft-watch';
import { DraftStore } from './drafts';
import { conversationKeyOn } from './place';
import { createTargetController } from './targets';
import { fixture } from './targets-fixture';
import { targetTurns } from './turn-fake';

export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
export const chatThread = (id: string | null, more: Partial<ConversationThread> = {}): ConversationThread => ({ id, title: '', messages: [], ...more });

export function world(states: Record<string, ConversationPrivacy> = {}, storage: DraftStorage & { items: Map<string, string> } = memoryStorage()) {
  const reads: { topic: string; resolve(thread: ConversationThread): void; reject(): void }[] = [];
  const changed = new Set<() => void>();
  /** What the next new chat is bound to. */
  const fresh: { boundTo?: string } = {};
  let topic = 'day';
  const read = (): Promise<ConversationThread> => new Promise((resolve, reject) => reads.push({ topic, resolve, reject: () => reject(new Error('engine away')) })); // i18n-ignore: spec data, never on screen
  const target = {
    id: 't.p',
    label: 'Pia', // i18n-ignore: spec data, never on screen
    thread: read,
    topic: () => topic,
    setTopic: (id: string) => ((topic = id), read()),
    open: read,
    newThread: () => Promise.resolve(chatThread(null, fresh.boundTo === undefined ? {} : { boundTo: fresh.boundTo })),
    send: read,
    act: read,
    onThreadChange: (listener: () => void) => (changed.add(listener), () => changed.delete(listener)),
  } as unknown as ConversationTarget;
  const { api } = fixture();
  const other = { ...target, id: 't.other', thread: () => Promise.resolve(chatThread('o.md')) } as unknown as ConversationTarget;
  const all = [target, other];
  (api.conversations as { startTurn: unknown }).startTurn = targetTurns(() => all);
  const targets = createTargetController(api, { ...hostParts(api), targets: () => all });
  const drafts = new DraftStore({ storage, privacyOf: async (_target, chat) => states[chat] ?? 'open' });
  const watch = new DraftWatch(targets, drafts);
  const type = (text: string): void => drafts.set(conversationKeyOn(targets), text);
  const shown = (): string => drafts.text(conversationKeyOn(targets));
  const stored = (): string[] => [...storage.items.values()];
  return { storage, targets, drafts, watch, reads, fresh, type, shown, stored, change: () => changed.forEach((listener) => listener()) };
}
