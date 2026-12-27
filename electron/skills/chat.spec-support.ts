/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host with its plugin: the Assistant's engine over the real shelf */
import { ChatEngine, type ChatEnginePorts } from '../../plugins/assistant/main/chat-engine';
import type { AskRequest } from '../../plugins/assistant/shared/ask';
import { DEFAULT_APP_CONFIG, normalizeAppConfig } from '../../shared/app-config';
import { parseChatNote } from '../../shared/conversation';
import { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import type { LlmCapabilities } from '../../shared/llm';
import type { skillsOver } from './skills.spec-support';

/** One call the scripted model makes; `answer` stands in for a tool the engine does not run itself. */
export interface ScriptedCall {
  readonly name: string;
  readonly args: Record<string, unknown>;
  readonly answer?: string;
  /** The vault the host says it worked in; absent: a host that does not say. */
  readonly vault?: string;
  /** With `vault`: the folders the host says the answer speaks of. */
  readonly folders?: readonly string[];
}

/** A chat with a scripted model over a world of {@link skillsOver}: its shelf, its store and the real judge. */
export function chatOver(world: ReturnType<typeof skillsOver>) {
  const notes = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => notes.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void notes.set(path, content),
    listMarkdownFiles: async () => [...notes.keys()],
  });
  const model: { call: ScriptedCall | null; trusted: boolean; sessions: boolean } = { call: null, trusted: false, sessions: true };
  const sent: { readonly all: string; readonly session: string | undefined }[] = [];
  const caps = (): LlmCapabilities => ({ tools: true, streaming: false, sessions: model.sessions, modelListing: true, imageAttachments: false });
  const ports: ChatEnginePorts = {
    readVaultText: async (path, vaultId) => world.disk.get(`${vaultId ?? 'work'}:${path}`) ?? null,
    listVaults: async () => [{ id: 'work', name: 'Work', path: 'C:/w', active: true }, { id: 'notes', name: 'Notes', path: 'C:/n', active: false }, { id: 'closed', name: 'Closed', path: 'C:/c', active: false }],
    activeVaultId: async () => 'work',
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    judgeRead: world.judge,
    skills: world.reader,
  };
  const engine = new ChatEngine(
    store,
    () => normalizeAppConfig({ llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'lmstudio', model: 'm', mayReadPrivate: model.trusted } }),
    async (messages, options) => {
      const { onToolCall, onToolEvent, vaultToolsWorkedIn, sessionRef } = options ?? {};
      sent.push({ all: JSON.stringify(messages), session: sessionRef });
      if (model.call === null) {
        return { text: 'Done.', toolTrace: [], sessionRef: 's1' };
      }
      const { name, answer } = model.call;
      const args = JSON.stringify(model.call.args);
      onToolEvent?.({ phase: 'start', id: 'c1', name, argsJson: args });
      if (model.call.vault !== undefined) {
        vaultToolsWorkedIn?.(model.call.vault, model.call.folders);
      }
      const text = answer ?? (await onToolCall!(name, args));
      const call = { id: 'c1', type: 'function' as const, function: { name, arguments: args } };
      return { text: 'Done.', toolTrace: [{ role: 'assistant' as const, content: null, tool_calls: [call] }, { role: 'tool' as const, tool_call_id: 'c1', content: text }], sessionRef: 's1' };
    },
    caps,
    ports,
  );
  const ask = (more: Partial<AskRequest> = {}) => engine.ask({ question: 'And now?', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['work'], web: false, ...more });
  return { ...world, ask, model, sent, note: (path: string) => parseChatNote(notes.get(path)!) };
}
