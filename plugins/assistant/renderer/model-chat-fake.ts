/* eslint-disable @typescript-eslint/no-restricted-imports -- the stand-in plays the host: its catalog, its messages */
import type { ErrandStarted } from '../shared/ask';
import { i18n } from '../../../shared/i18n';
import type { StreamingTurn } from '../../../shared/conversation';
import { createTargetThread } from '../../../src/app/conversation/host/target-view';
import type { TargetController } from '../../../src/app/conversation/host/targets';
import { fakeTranscriptApi } from '../../../src/app/conversation/host/transcript-fake';
import { ChatMessages } from '../../../src/app/conversation/model/turn-messages';
import type { ConversationPanelApi } from '../../../src/app/conversation/panel-api';
import type { ConversationCardRenderer, DreyPluginApi, TranscriptEntry } from '../../../shared/plugin-api/renderer';
import type { ChatNoteTurn } from '../shared/chat-note.js';
import { assistantCardRenderers } from './card-renderers.js';
import { ReportCards } from './report-card';
import { createModelThread, ModelChatActions, MODEL_CHAT } from './model-chat.js';
import type { AssistantState } from './state.js';
import { turnCards } from './turn-cards.js';

/** What a spec sets on the chat it draws. */
export interface ModelChatSetup {
  readonly turns: readonly ChatNoteTurn[];
  readonly pending?: string | null;
  readonly streaming?: StreamingTurn | null;
  readonly notice?: string | null;
  readonly error?: string | null;
  readonly running?: boolean;
  /** The note open in the editor (`api.documents.active()`), for *Insert*. */
  readonly openNote?: string | null;
  /** The answer as it may stand in a note; null: not at all. */
  readonly noteText?: string | null;
  /** The ask does not go out (review of req-943: the Send keeps his answers). */
  readonly askFails?: boolean;
  /** No web search is set up any more when he presses. */
  readonly noSearch?: boolean;
  /** No plugin draws hand-over cards: the build line stands as its row (review of req-943). */
  readonly noHandOverCards?: boolean;
  /** The question started this errand of a note, whose text the editor now holds. */
  readonly errand?: ErrandStarted;
  readonly openText?: string;
}

/** What the base's view reads of its controller, over the Assistant's chat alone: its thread with the running turn, its buttons and cards. */
function chatController(api: DreyPluginApi, state: AssistantState, onRestarted: (question: string) => void): TargetController {
  const adapter = createModelThread(api, state);
  const actions = new ModelChatActions(api, state, onRestarted, new ReportCards(api));
  return {
    activeId: () => MODEL_CHAT,
    thread: () => ({ ...adapter.kept(), messages: [...adapter.kept().messages, ...adapter.live()] }),
    busy: () => state.asking(),
    busySince: () => state.since(),
    noticeDismiss: () => (state.notice() !== null || state.error() !== null ? () => state.dismiss() : null),
    messageActions: () => true,
    actMessage: (messageId: string, actionId: string) => actions.actMessage(messageId, actionId),
    act: (cardId: string, actionId: string, value?: string) => actions.act(cardId, actionId, value),
    subscribe: (listener: () => void) => state.subscribe(listener),
  } as unknown as TargetController;
}

/** Specs' stand-in (req-943): the Assistant's own chat drawn by the base's target view with the plugin's card renderers. */
export function modelChatWorld(setup: ModelChatSetup) {
  const fake = fakeTranscriptApi();
  const proposal = document.createElement('div');
  /** What the chat asked of the host and of its state, in order. */
  const calls = { handOver: [] as unknown[][], open: [] as unknown[][], insert: [] as string[], ask: [] as unknown[][], restartFrom: [] as string[], webOn: 0, dismiss: 0, restarted: [] as string[], openHandOver: [] as string[], toast: [] as string[] };
  const handOverCard = (...args: unknown[]): { element: HTMLElement; dispose(): void } | null => {
    calls.handOver.push(args);
    return setup.noHandOverCards === true ? null : { element: proposal, dispose: () => undefined };
  };
  const open = (...args: unknown[]): Promise<void> => {
    calls.open.push(args);
    return Promise.resolve();
  };
  const insertAtCursor = (text: string): void => {
    calls.insert.push(text);
  };
  let renderers: ConversationCardRenderer[] = [];
  const api = {
    ...fake.api,
    ui: { ...(fake.api as unknown as DreyPluginApi).ui, toast: ({ text }: { text: string }) => void calls.toast.push(text) },
    i18n,
    llm: { enabled: () => true },
    editor: { handOverCard, openHandOver: (ref: string) => void calls.openHandOver.push(ref) },
    links: { onChange: () => () => undefined, parseInline: (text: string) => [{ kind: 'text', text }], open: () => Promise.resolve() },
    backend: { invoke: async (channel: string, text: string) => (channel === 'chat:noteText' ? (setup.noteText === undefined ? text : setup.noteText) : undefined), on: () => () => undefined },
    documents: { onChange: () => () => undefined, active: () => (setup.openNote ?? null) === null ? null : { path: setup.openNote }, open, insertAtCursor, list: () => [], get: () => ({ buffer: setup.openText ?? '' }) },
    conversations: { cardRenderer: (id: string) => renderers.find((one) => one.id === id) ?? null, onCardRenderers: () => () => undefined },
  } as unknown as ConversationPanelApi;
  renderers = [...assistantCardRenderers(api, { searchReady: () => true, refreshWeb: async () => undefined, subscribe: () => () => undefined }, new ReportCards(api))];
  const listeners = new Set<() => void>();
  const ask = async (...args: unknown[]): Promise<boolean> => {
    calls.ask.push(args);
    return setup.askFails !== true;
  };
  const t = i18n.t.bind(i18n);
  const view = { frontmatter: {}, turns: [...setup.turns] };
  const drawn = new ChatMessages(t, (turn) => turnCards(t, turn));
  const restartFrom = async (messageId: string): Promise<string | null> => {
    calls.restartFrom.push(messageId);
    return setup.turns[0]?.text ?? null;
  };
  const turnWebOn = async (): Promise<boolean> => {
    calls.webOn += 1;
    return setup.noSearch !== true;
  };
  const dismiss = (): void => {
    calls.dismiss += 1;
  };
  const state = {
    errandOf: () => setup.errand,
    activeChatPath: () => 'chats/a.md',
    newChatToken: () => null,
    notePath: () => null,
    parts: { noteIncluded: () => false, selection: () => null, extraFiles: () => [], scratchFiles: () => [], images: () => [], skills: { all: () => [] } },
    things: { all: () => [] },
    messages: () => drawn.of('chats/a.md', view as never),
    live: () => drawn.live('chats/a.md', view as never, { question: setup.pending ?? null, streaming: setup.streaming ?? null }),
    notice: () => setup.notice ?? null,
    error: () => setup.error ?? null,
    ask,
    asking: () => setup.running === true,
    since: () => (setup.running === true ? 1000 : null),
    restartFrom,
    turnWebOn,
    dismiss,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const chat = createTargetThread(api, chatController(api, state as unknown as AssistantState, (question) => calls.restarted.push(question)));
  chat.render();
  const entries = (): readonly TranscriptEntry[] => fake.entries();
  /** An entry by its key, without the chat's prefix (`m:chats/a.md#t0.text` is `0.text`). */
  const entry = (short: string): TranscriptEntry | undefined => entries().find((one) => shortKey(one.key) === short);
  return { api, chat, entries, entry, calls, proposal };
}

/** A key without the chat's prefix: `m:chats/a.md#t1.a.text` → `1.a.text`, `card:chats/a.md#t0.build` → `card:0.build`. */
export function shortKey(key: string): string {
  return key.replace(/^m:chats\/a\.md#t/, '').replace(/^card:chats\/a\.md#t/, 'card:');
}

/** A chat note turn for a spec. */
export function chatTurn(role: 'user' | 'assistant', text: string, extra: Partial<ChatNoteTurn> = {}): ChatNoteTurn {
  return { role, at: null, meta: {}, text, attachments: [], tool: [], context: [], contextStatus: null, start: 0, ...extra };
}
