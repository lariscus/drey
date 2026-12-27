/* eslint-disable @typescript-eslint/no-restricted-imports -- specs' stand-in for the app: the base's real conversation over a fake main */
import { i18n } from '../../../shared/i18n';
import { type ChatAnnotations, holdsShown, type BlockData } from '../../../shared/conversation';
import type { ModelConversationSpec, TurnResult, TurnSink } from '../../../shared/plugin-api/renderer';
import { ChatList } from '../../../src/app/conversation/model/chat-list';
import { BaseModelConversation } from '../../../src/app/conversation/model/model-conversation';
import { ASSISTANT_RESPONDER_ID, type AskRequest } from '../shared/ask';
import type { ChatNoteView, ChatSummary } from '../shared/chat-note';
import type { AssistantTurnResult } from './assistant-turns';
import type { AssistantPorts } from './state';
import { turnCards } from './turn-cards';

/** Main as a spec plays it: the chat notes, and the engine's ask by the request the Assistant's state built. */
export interface FakeMain {
  listChats(): Promise<ChatSummary[]>;
  readChat(path: string): Promise<ChatNoteView>;
  chatAnnotations?(path: string): Promise<ChatAnnotations | null>;
  ask(request: AskRequest, taskId: string): Promise<AssistantTurnResult>;
  truncate(path: string, turnIndex: number): Promise<void>;
  cancel?(taskId: string): void;
  llmEnabled(): boolean;
}

const opened = new Map<string, BaseModelConversation>();

/** The base's conversation behind a state, for what it keeps off the SDK: the note as read and the running turn. */
export function baseOf(state: { id(): string }): BaseModelConversation {
  return opened.get(state.id())!;
}

/** The ports of `state.ts` a conversation needs, over `main`, and the sinks of the turns it runs, by task id. */
export function conversationsOver(main: FakeMain): Pick<AssistantPorts, 'openConversation' | 'turnParts' | 'turnCards'> & { readonly sinks: ReadonlyMap<string, TurnSink> } {
  const sinks = new Map<string, TurnSink>();
  const landed = new Set<(chat: string) => void>();
  const list = new ChatList(async () => (await main.listChats()).map(({ path, note, ...chat }) => ({ ...chat, id: path, ...(note === null ? {} : { document: note }) })));
  const run = async (request: AskRequest, taskId: string): Promise<TurnResult> => {
    try {
      const { refused, ...detail } = await main.ask(request, taskId);
      landed.forEach((listener) => listener(detail.chatPath));
      return { text: '', conversationId: detail.chatPath, detail, ...(refused === undefined ? {} : { refused }) };
    } catch (error) {
      return { text: '', error: String(error) };
    }
  };
  return {
    sinks,
    // The request itself rides the parts, so a spec reads what the state asked for; the real parts have a spec of their own.
    turnParts: (request) => Promise.resolve({ parts: { vaults: [], blocks: [{ source: 'spec', text: '', data: request as unknown as BlockData }] } }),
    turnCards: (turn) => turnCards(i18n.t.bind(i18n), turn),
    openConversation: (spec: Omit<ModelConversationSpec, 'responder'>) => {
      const made = new BaseModelConversation(
        { ...spec, responder: ASSISTANT_RESPONDER_ID },
        {
          list,
          read: (chat) => main.readChat(chat),
          // As main cuts since D-313: only while the note from `turnIndex` on is still what was shown.
          truncate: async (chat, turnIndex, shown) => {
            if (!holdsShown((await main.readChat(chat)).turns, turnIndex, shown)) {
              return 'moved' as const;
            }
            await main.truncate(chat, turnIndex);
            return 'cut' as const;
          },
          annotations: (chat) => main.chatAnnotations?.(chat) ?? Promise.resolve(null),
          start: (turn, sink) => {
            sinks.set(turn.turnId, sink);
            return { result: run(turn.blocks![0]!.data as unknown as AskRequest, turn.turnId), cancel: () => main.cancel?.(turn.turnId) };
          },
          onWritten: (listener) => (landed.add(listener), () => landed.delete(listener)),
          llmEnabled: () => main.llmEnabled(),
          t: i18n.t.bind(i18n),
        },
      );
      opened.set(made.id, made);
      return made;
    },
  };
}
