import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { readChatNoteFrontmatter } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatCallOptions, type ChatEnginePorts } from './chat-engine';
import { createTemplateTools, type TemplateChange, type TemplateToolsPort } from './template-tools';

/** ADR-0152: what a chat read of text from others stays with it, turn after turn and past a restart. */
const CONFIG = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl: 'https://models.example.com/v1' } } as typeof DEFAULT_APP_CONFIG;

function world(files = new Map<string, string>()) {
  const state = { reads: [] as readonly string[], fails: false, agrees: false };
  /** What the host was told the conversation had read, per call. */
  const told: (readonly string[])[] = [];
  const asked: unknown[] = [];
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const nothing = (): null => null;
  const ports = {
    readVaultText: async () => '',
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    workspaces: async () => [],
    activeVaultId: async () => 'v1',
    judgeRead: async (path: string) => ({ closed: null, private: false, ...(path.startsWith('mails/') ? { foreign: 'Home/mails' } : {}) }),
    confirmOutside: async (change: unknown) => (asked.push(change), state.agrees),
    resolveAssetPath: nothing,
    readAssetBase64: async () => null,
    onDelta: nothing,
    onReasoning: nothing,
    onToolEvent: nothing,
    tasksTool: nothing,
    templateTools: nothing,
  } as unknown as ChatEnginePorts;
  const chat = async (_messages: unknown, options: ChatCallOptions): Promise<{ text: string }> => {
    told.push(options!.vaultToolsForeign!());
    if (state.reads.length > 0) {
      await options!.vaultToolsReadForeign!(state.reads);
    }
    return state.fails ? Promise.reject(new Error('down')) : { text: 'Answer.' };
  };
  const engine = new ChatEngine(store, () => CONFIG, chat as never, () => ({ tools: true, streaming: false, sessions: false, modelListing: false, imageAttachments: false }), ports);
  const ask = (chatPath: string | null, more: Partial<AskRequest> = {}) => engine.ask({ question: 'Hello.', note: null, extraFiles: [], images: [], chatPath, noteKey: null, vaultIds: [], web: false, ...more });
  return { files, state, told, asked, engine, ask, recorded: (path: string) => readChatNoteFrontmatter(files.get(path)!).readForeign };
}

describe('what a chat read of text from others', () => {
  it('stands in its note, holds in the next turn and after a restart, also when the turn failed; a new chat starts free', async () => {
    const w = world();
    const { chatPath } = await w.ask(null);
    expect(w.recorded(chatPath)).toBeUndefined();
    Object.assign(w.state, { reads: ['example.org', 'Web: "a", b'], fails: true });
    await expect(w.ask(chatPath)).rejects.toThrow('down');
    expect(w.recorded(chatPath)).toEqual(['example.org', 'Web: "a", b']);

    const later = world(w.files);
    await later.ask(chatPath);
    await later.ask(null);
    expect(later.told).toEqual([['example.org', 'Web: "a", b'], []]);
  });

  it('counts a file of a marked folder and a file from outside every vault that a turn carries, before the model is asked', async () => {
    const w = world();
    const { chatPath } = await w.ask(null, { extraFiles: [{ path: 'mails/m.md', body: 'x', vaultId: 'v1' }, { path: 'C:/Downloads/report.md', body: 'x' }, { path: 'own.md', body: 'x', vaultId: 'v1' }] });
    expect(w.told).toEqual([['Home/mails', 'report.md']]);
    expect(w.recorded(chatPath)).toEqual(['Home/mails', 'report.md']);
  });

  it('is asked before the answer goes into a comment thread; declined, the words stay in the chat', async () => {
    const w = world();
    const note = { path: 'a.md', vaultId: 'v1', body: 'text' };
    const free = await w.ask(null, { note, reply: 'thread' });
    w.state.reads = ['example.org'];
    const after = await w.ask(free.chatPath, { note, reply: 'thread' });
    expect([free.held, after.held]).toEqual([undefined, true]);
    expect(w.asked).toEqual([{ path: 'a.md', vaultId: 'v1', before: '', after: 'Answer.', mode: 'reply', foreign: ['example.org'] }]);
  });
});

describe('the template tools after text from others', () => {
  const tools = (over: Partial<TemplateToolsPort>, written: string[] = []) =>
    createTemplateTools({ templatesDir: () => 'templates', listMarkdownFiles: async () => [], read: async () => '', writeAnnounced: async (path) => written.push(path), remove: async () => true, foreign: () => ['example.org'], ...over });

  it('ask although the group writes without asking, and refuse where nobody can be asked', async () => {
    const written: string[] = [];
    const asked: TemplateChange[] = [];
    const args = JSON.stringify({ name: 'a', content: 'x', overwrite: false });
    expect(await tools({ confirm: null, confirmDelete: async (change) => (asked.push(change), false) }, written).run('template_write', args)).toBe('The user declined the change.');
    expect(asked).toEqual([{ path: 'templates/a.md', before: '', after: 'x', foreign: ['example.org'] }]);
    expect(await tools({}, written).run('template_write', args)).toContain('example.org');
    expect(written).toEqual([]);
  });
});
