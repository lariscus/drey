/* Specs' stand-in: a model conversation over chat notes in memory and a main whose turns the spec ends itself. */
import {
  type ChatAnnotations,
  NotInChatsFolderError,
  holdsShown,
  type ChatNoteTurn,
  type ChatNoteView,
  type ConversationMeta,
  type ModelAsk,
  type TurnRequest,
  type TurnResult,
  type TurnSink,
} from '../../../../shared/conversation';
import type { ModelConversationSpec } from '../../../../shared/plugin-api/renderer';
import { i18n } from '../../../../shared/i18n';
import { ChatList } from './chat-list';
import { BaseModelConversation } from './model-conversation';

export const A = 'chats/2026/12/2026-12-15-a.md';
export const B = 'chats/2026/12/2026-12-16-b.md';
export const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
export const said = (role: 'user' | 'assistant', text: string): ChatNoteTurn => ({ role, text, at: null, meta: {}, attachments: [], tool: [], context: [], contextStatus: null, start: 0 });

/** The chat notes and main's turns, each held until the spec ends it; a held read answers when it is let go. */
export function world(more: Partial<ModelConversationSpec> = {}) {
  const notes = new Map<string, ChatNoteTurn[]>([
    [A, [said('user', 'Q of A'), said('assistant', 'A of A')]],
    [B, [said('user', 'Q of B'), said('assistant', 'A of B')]],
  ]);
  const listed: ConversationMeta[] = [
    { id: B, title: 'B', updated: '2' },
    { id: A, title: 'A', updated: '1', document: 'v1::a.md' },
  ];
  const held = new Map<string, Promise<void>>();
  const asks: ModelAsk[] = [];
  const turns: { turn: TurnRequest; sink: TurnSink; end(result: TurnResult): void }[] = [];
  const truncated: string[] = [];
  const landed = new Set<(chat: string, by?: string) => void>();
  const on = { llm: true, list: true, annotations: (_chat: string): Promise<ChatAnnotations | null> => Promise.resolve(null) };
  const list = new ChatList(() => (on.list ? Promise.resolve(listed) : Promise.reject(new Error('down'))));
  const spec: ModelConversationSpec = {
    responder: 'assistant',
    prepare: (ask) => (asks.push(ask), Promise.resolve({ parts: { vaults: ['v1'] } })),
    ...more,
  };
  const make = (): BaseModelConversation =>
    new BaseModelConversation(spec, {
      list,
      read: async (chat): Promise<ChatNoteView> => {
        await held.get(chat);
        const turnsOf = notes.get(chat);
        if (turnsOf === undefined) {
          throw new NotInChatsFolderError(chat);
        }
        return { frontmatter: {} as ChatNoteView['frontmatter'], turns: [...turnsOf] };
      },
      // As main does since D-313: only while the note from `index` on is still what was shown.
      truncate: (chat, index, shown, by) => {
        if (!holdsShown(notes.get(chat)!, index, shown)) {
          return Promise.resolve('moved' as const);
        }
        truncated.push(`${chat}@${index}`);
        notes.set(chat, notes.get(chat)!.slice(0, index));
        landed.forEach((listener) => listener(chat, by));
        return Promise.resolve('cut' as const);
      },
      annotations: (chat) => on.annotations(chat),
      start: (turn, sink) => {
        let end: (result: TurnResult) => void = () => undefined;
        const result = new Promise<TurnResult>((resolve) => (end = resolve));
        turns.push({ turn, sink, end });
        return { result, cancel: () => end({ text: '', cancelled: true }) };
      },
      onWritten: (listener) => (landed.add(listener), () => landed.delete(listener)),
      llmEnabled: () => on.llm,
      t: i18n.t.bind(i18n),
    });
  const hold = (chat: string): (() => Promise<void>) => {
    let release: () => void = () => undefined;
    held.set(chat, new Promise((resolve) => (release = resolve)));
    return async () => (held.delete(chat), release(), tick());
  };
  const land = async (text: string, chat = A, more: Partial<TurnResult> = {}): Promise<void> => {
    const running = turns.at(-1)!;
    notes.set(chat, [...(notes.get(chat) ?? []), said('user', running.turn.text), said('assistant', text)]);
    landed.forEach((listener) => listener(chat));
    running.end({ text, conversationId: chat, ...more });
    await tick();
  };
  const words = (one: BaseModelConversation): string[] | undefined => one.view()?.turns.map((turn) => turn.text);
  return { make, notes, landed, asks, turns, truncated, on, hold, land, words };
}
