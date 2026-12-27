/* eslint-disable @typescript-eslint/no-restricted-imports -- this spec's world stands in for the app: it runs the plugin's main side and reads shared/ at runtime */
/**
 * D-293: main as `any-order.spec.ts` needs it. The Assistant's real chat engine runs over files in memory; what is slow,
 * fails or never answers is the spec's to say. Each turn may read a *Private* folder before it ends, and then fail.
 * The spec's other chat is `any-order-relay.ts`.
 */
import { ChatEngine, type ChatEnginePorts } from '../main/chat-engine';
import { chatPrivacy } from '../main/chat-privacy';
import { AssistantResponder } from '../main/assistant-responder';
import { parseChatNote, type ConversationPrivacy } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import type { TurnRequest, TurnResult } from '../../../shared/plugin-api/renderer';

export const PRIVATE_BODY = 'PRIVATE BODY';

/** What waits for the spec: a read, an admit, a model's answer. */
export interface Waiting {
  readonly kind: 'read' | 'admit' | 'turn';
  /** The spec may leave it without an answer for good. */
  readonly mayHang: boolean;
  go(): void;
  fail(): void;
}

export interface MainWorld {
  /** Waits until the spec lets it go on. */
  wait(kind: Waiting['kind'], mayHang?: boolean): Promise<void>;
  /** The next turn reads Private before it ends. */
  reads(): boolean;
  /** The turn that carries `text` read Private. */
  told(text: string): void;
}

const CONFIG = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat' as const, model: 'm1', baseUrl: 'https://models.example.com/v1', mayReadPrivate: true } };
const VAULT = { id: 'v1', name: 'Home', active: true, exists: true };
const isPrivate = (path: string): boolean => path.startsWith('private/');

/** The Assistant's half: its engine over chat notes, its responder, the answer to whether a chat read Private. */
export function assistantMain(world: MainWorld, files: Map<string, string>, asking: () => boolean) {
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const none = (): null => null;
  const judgeRead = async (path: string): Promise<{ closed: null; private: boolean }> => ({ closed: null, private: isPrivate(path) });
  const ports = {
    readVaultText: async () => '',
    listVaults: async () => [VAULT],
    workspaces: async () => [],
    activeVaultId: async () => 'v1',
    judgeRead,
    resolveAssetPath: none,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: none,
    onReasoning: none,
    onToolEvent: none,
    tasksTool: none,
    templateTools: none,
    sentence: (key: string) => key,
  } as unknown as ChatEnginePorts;
  const engine = new ChatEngine(
    store,
    () => CONFIG,
    async (messages, raw) => {
      const said = JSON.stringify(messages.at(-1));
      if (said.includes(PRIVATE_BODY)) {
        world.told(said);
      } else if (world.reads()) {
        await (raw as { vaultToolsReadPrivate?: () => unknown } | undefined)?.vaultToolsReadPrivate?.();
        world.told(said);
      }
      await world.wait('turn');
      return { text: 'Answer.' };
    },
    () => ({ tools: true, streaming: false, sessions: false, modelListing: false, imageAttachments: false }),
    ports,
  );
  const responder = new AssistantResponder({ ask: (request, id) => engine.ask(request, id), cancel: () => undefined });
  const backend = {
    conversationTurn: (_id: string, turn: TurnRequest): Promise<TurnResult> => {
      const sent = JSON.parse(JSON.stringify(turn)) as TurnRequest;
      const attachments = (sent.attachments ?? []).map((one) => (one.kind === 'file' ? { ...one, text: isPrivate(one.path) ? PRIVATE_BODY : 'Body.', vaultId: 'v1' } : one));
      return responder.respond({ ...sent, attachments }, { delta: () => undefined, reasoning: () => undefined, step: () => undefined }, new AbortController().signal);
    },
    conversationCancel: () => Promise.resolve(true),
    onConversationSink: () => () => undefined,
  };
  const chats = {
    list: () => store.list(),
    read: async (id: string) => (await world.wait('read', !asking()), store.read(id)), // she opens no other chat while a turn runs
    truncate: (id: string, at: number, shown: readonly string[]) => store.truncateFrom(id, at, shown),
    annotations: () => Promise.resolve(null),
  };
  const privacy = (chat: string): Promise<ConversationPrivacy> =>
    chatPrivacy(chat, { vaults: async () => [VAULT], notesIn: async () => [...files.keys()], note: (id) => store.read(id), readPrivate: (id) => engine.privateReads.holds(id), lists: async () => [], judge: judgeRead });
  const said = (file: string): string => parseChatNote(files.get(file) ?? '').turns.flatMap((turn) => (turn.role === 'user' ? [turn.text] : [])).join(' ');
  return { backend, chats, privacy, said, store };
}
