/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host with its plugin: the Assistant's engine over the real shelf */
import { describe, expect, it } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from '../../plugins/assistant/main/chat-engine';
import { BOUND_KEY } from '../../plugins/assistant/main/conversation-binding';
import type { AskRequest } from '../../plugins/assistant/shared/ask';
import { DEFAULT_APP_CONFIG, normalizeAppConfig } from '../../shared/app-config';
import { parseChatNote } from '../../shared/conversation';
import { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import type { LlmCapabilities } from '../../shared/llm';
import { DIR, REPORTS, skillsOver, skillText } from './skills.spec-support';

const TEXT = skillText('Reports', 'Status reports', 'Never name the harbour.');
const AT = { vaultId: 'work', path: REPORTS };
const FOLDER = `main/${DIR}/reports`;

/** A chat with a scripted model that reads the skill *Reports* where `reads` says so, over the shelf, its store and the real judge. */
async function chatOver() {
  const world = skillsOver({ [`work:${REPORTS}`]: TEXT });
  await world.shelf.press(AT, TEXT);
  const notes = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => notes.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void notes.set(path, content),
    listMarkdownFiles: async () => [...notes.keys()],
  });
  const model = { reads: false, trusted: false, sessions: true };
  const sent: { readonly all: string; readonly session: string | undefined }[] = [];
  const caps = (): LlmCapabilities => ({ tools: true, streaming: false, sessions: model.sessions, modelListing: true, imageAttachments: false });
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'work', name: 'Work', active: true }],
    resolveAssetPath: () => null,
    readAssetBase64: async () => null,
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
      const { onToolCall, sessionRef } = (options ?? {}) as { onToolCall?: (name: string, args: string) => Promise<string>; sessionRef?: string };
      sent.push({ all: JSON.stringify(messages), session: sessionRef });
      if (!model.reads) {
        return { text: 'Done.', toolTrace: [], sessionRef: 's1' };
      }
      const args = JSON.stringify({ name: 'Reports' });
      const text = await onToolCall!('owner_skill_read', args);
      const call = { id: 'c1', type: 'function' as const, function: { name: 'owner_skill_read', arguments: args } };
      return { text: 'Done.', toolTrace: [{ role: 'assistant' as const, content: null, tool_calls: [call] }, { role: 'tool' as const, tool_call_id: 'c1', content: text }], sessionRef: 's1' };
    },
    caps,
    ports,
  );
  const ask = (more: Partial<AskRequest> = {}) => engine.ask({ question: 'And now?', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['work'], web: false, ...more });
  return { ...world, ask, model, sent, note: (path: string) => parseChatNote(notes.get(path)!) };
}

/** The two ways a skill comes into a chat. */
const WAYS: readonly [string, boolean, Partial<AskRequest>][] = [
  ['read by the model', true, {}],
  ['put on the message', false, { skills: [AT] }],
];

describe('a skill in a chat, over the real shelf', () => {
  it.each(WAYS)('%s, the version in use still counts as text from others after the press', async (_way, reads, more) => {
    const { shelf, disk, ask, model, note } = await chatOver();
    await shelf.noteForeign(AT, ['example.org']);
    await shelf.press(AT, disk.get(`work:${REPORTS}`)!);
    model.reads = reads;
    const { chatPath } = await ask(more);
    expect(note(chatPath).frontmatter.readForeign).toEqual(['example.org']);
  });

  it.each(WAYS)('%s: once its folder is private, a connection without the right gets no further turn', async (_way, reads, more) => {
    const { workspace, ask, model, sent } = await chatOver();
    model.reads = reads;
    const { chatPath } = await ask(more);
    workspace.pia = { default: 'open', folders: { [FOLDER]: 'local' } };
    await expect(ask({ chatPath })).rejects.toThrow(BOUND_KEY);
    expect(sent).toHaveLength(1);
  });

  it.each(WAYS)('%s: once its folder is closed, neither text nor name is sent again, and the session does not go on', async (_way, reads, more) => {
    const { workspace, ask, model, sent } = await chatOver();
    model.reads = reads;
    const { chatPath } = await ask(more);
    model.reads = false;
    model.sessions = false;
    await ask({ chatPath });
    expect(sent[1]!.all).toContain('Never name the harbour');
    model.sessions = true;
    await ask({ chatPath });
    expect(sent[2]!.session).toBe('s1');
    workspace.pia = { default: 'open', folders: { [FOLDER]: 'none' } };
    await ask({ chatPath });
    expect(sent[3]!.all).not.toMatch(/harbour|Reports/);
    expect(sent[3]!.all).toContain('a skill of the owner is left out here');
    expect(sent[3]!.session).toBeUndefined();
  });
});
