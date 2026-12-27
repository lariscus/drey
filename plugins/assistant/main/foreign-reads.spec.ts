import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { readChatNoteFrontmatter } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { parseAskPayload, type AskRequest } from '../shared/ask';
import { OWN_TABS_SOURCE } from '../../../shared/vault-tools';
import { ForeignReads } from './foreign-reads';
import { ChatEngine, type ChatCallOptions, type ChatEnginePorts } from './chat-engine';
import { createTemplateTools, type TemplateChange, type TemplateToolsPort } from './template-tools';

/** ADR-0152: what a chat read of text from others stays with it, turn after turn and past a restart. */
const CONFIG = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl: 'https://models.example.com/v1' } } as typeof DEFAULT_APP_CONFIG;

function world(files = new Map<string, string>()) {
  const state = { reads: [] as readonly string[], fails: false, agrees: false, locked: false, during: undefined as ((options: NonNullable<ChatCallOptions>) => Promise<void>) | undefined };
  const built: unknown[] = [];
  /** What the host was told the conversation had read, per call. */
  const told: (readonly string[])[] = [];
  const asked: unknown[] = [];
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => (state.locked && content.includes('readForeign') ? Promise.reject(new Error('EBUSY')) : void files.set(path, content)),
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
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: nothing,
    onReasoning: nothing,
    onToolEvent: nothing,
    tasksTool: nothing,
    templateTools: nothing,
    log: nothing,
    build: async (order: unknown) => (built.push(order), { ok: true, ticket: 'T-1', started: true }),
    confirmCall: async (call: unknown) => (asked.push(call), state.agrees ? null : 'Error: declined'),
  } as unknown as ChatEnginePorts;
  const chat = async (_messages: unknown, options: ChatCallOptions): Promise<{ text: string }> => {
    told.push(options!.vaultToolsForeign!());
    if (state.during !== undefined) {
      await state.during(options!);
      return { text: 'Answer.' };
    }
    if (state.reads.length > 0) {
      await options!.vaultToolsReadForeign!(state.reads);
    }
    return state.fails ? Promise.reject(new Error('down')) : { text: 'Answer.' };
  };
  const engine = new ChatEngine(store, () => CONFIG, chat as never, () => ({ tools: true, streaming: false, sessions: false, modelListing: false, imageAttachments: false }), ports);
  const ask = (chatPath: string | null, more: Partial<AskRequest> = {}) => engine.ask({ question: 'Hello.', note: null, extraFiles: [], images: [], chatPath, noteKey: null, vaultIds: [], web: false, ...more });
  return { files, state, told, asked, built, ports, engine, ask, recorded: (path: string) => readChatNoteFrontmatter(files.get(path)!).readForeign };
}

describe('text of his open web tabs', () => {
  it('counts as brought by a note, and not where the tools of the host read it, for the rest of the chat', async () => {
    const reads = new ForeignReads({ markForeign: async () => true }, () => undefined);
    const turn = await reads.turn('chats/a.md', []);
    await turn.heard([OWN_TABS_SOURCE]);
    await turn.note(['example.org']);
    expect([turn.broughtTabs(), turn.sources()]).toEqual([false, [OWN_TABS_SOURCE, 'example.org']]);
    await turn.note([OWN_TABS_SOURCE]);
    expect([turn.broughtTabs(), (await reads.turn('chats/a.md', [])).broughtTabs(), (await reads.turn('chats/b.md', [])).broughtTabs()]).toEqual([true, true, false]);
  });
});

describe('what a chat read of text from others', () => {
  it('counts what the message itself brings from a web page, before the model is asked', async () => {
    const w = world();
    const { chatPath } = await w.ask(null, parseAskPayload({ question: 'Larger', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false, foreign: ['localhost:3000', 7] }).request);
    expect(w.told[0]).toEqual(['localhost:3000']);
    expect(w.recorded(chatPath)).toEqual(['localhost:3000']);
  });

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

  it('is kept back while the note cannot say it, and recorded at the next read or turn', async () => {
    const w = world();
    const { chatPath } = await w.ask(null);
    w.state.locked = true;
    w.state.during = async (options) => {
      await expect(options.vaultToolsReadForeign!(['example.org'])).rejects.toThrow('text from others');
      await expect(options.vaultToolsReadForeign!(['example.org'])).rejects.toThrow('text from others');
      expect(options.vaultToolsForeign!()).toEqual(['example.org']);
    };
    await w.ask(chatPath);
    await expect(w.ask(chatPath, { extraFiles: [{ path: 'mails/m.md', body: 'x', vaultId: 'v1' }] })).rejects.toThrow('assistant.ask.foreign_unrecorded');
    Object.assign(w.state, { locked: false, during: undefined });
    await w.ask(chatPath);
    expect(w.recorded(chatPath)).toEqual(['example.org', 'Home/mails']);
    const later = world(w.files);
    await later.ask(chatPath);
    expect(later.told).toEqual([['example.org', 'Home/mails']]);
  });

  it('goes with a deleted chat and along with a renamed one, while the turn that runs keeps it', async () => {
    const w = world();
    w.state.reads = ['example.org'];
    const { chatPath } = await w.ask(null);
    w.state.reads = [];
    const renamed = chatPath.replace(/[^/]+$/, 'other.md');
    w.state.during = async (options) => {
      w.files.set(renamed, w.files.get(chatPath)!.replace(/^readForeign:.*\n/m, ''));
      w.engine.follow(chatPath, renamed);
      expect(options.vaultToolsForeign!()).toEqual(['example.org']);
      w.files.set(chatPath, w.files.get(renamed)!);
    };
    await w.ask(chatPath);
    w.state.during = undefined;
    await w.ask(renamed);
    await w.ask(chatPath);
    expect(w.told.slice(2)).toEqual([['example.org'], []]);
    w.engine.forget(renamed.slice(0, renamed.lastIndexOf('/')));
    await w.ask(renamed);
    expect(w.told.at(-1)).toEqual([]);
  });

  it('is asked with the whole order before work goes to Crew; declined, or with nobody to ask, nothing starts', async () => {
    const w = world();
    const order = `Build it.\n${'x'.repeat(3000)}`;
    const answers: string[] = [];
    w.state.during = async (options) => void answers.push(await options.onToolCall!('build', JSON.stringify({ order })));
    await w.ask(null, { crew: 'elsewhere' });
    expect([w.asked, w.built]).toEqual([[], [{ kind: 'order', text: order }]]);
    const from = { crew: 'elsewhere' as const, extraFiles: [{ path: 'mails/m.md', body: 'x', vaultId: 'v1' }] };
    const { chatPath } = await w.ask(null, from);
    expect(w.asked).toEqual([{ tool: 'build', args: { order }, foreign: ['Home/mails'] }]);
    expect(answers.at(-1)).toBe('Error: declined');
    Object.assign(w.ports, { confirmCall: undefined });
    await w.ask(chatPath, { crew: 'elsewhere' });
    expect(answers.at(-1)).toContain('nobody can be asked');
    expect(w.built).toHaveLength(1);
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

  it.each([
    ['template_write', { name: 'a', content: 'new', overwrite: true }],
    ['template_delete', { name: 'a' }],
  ])('%s keeps what was typed while the owner was asked', async (tool, args) => {
    const written: string[] = [];
    let text = 'old\r\n';
    const answered = (during: string) => {
      const port = tools({ listMarkdownFiles: async () => ['templates/a.md'], read: async () => 'on disk', current: async () => text, remove: async (path) => (written.push(path), true), confirmDelete: async () => ((text = during), true) }, written);
      return port.run(tool, JSON.stringify(args));
    };
    expect(await answered('typed meanwhile')).toContain('changed while the user was asked');
    expect(written).toEqual([]);
    text = 'old\r\n';
    await answered('old\n');
    expect(written).toEqual(['templates/a.md']);
  });
});
