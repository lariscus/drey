import { describe, expect, it } from 'vitest';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import type { SeenDocument } from './document-seen-store';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { AskRequest } from '../shared/ask';
import type { AppConfig } from '../../../shared/app-config';
import type { ChatMessage, LlmChatResult } from '../../../shared/llm';
import type { AccessWorkspace } from '../../../shared/vault-tools';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

/**
 * A short text rides along, a longer one travels by name: the message says the path, kind and size, and the model reads
 * it with `vault_read`. What that tool cannot reach keeps its text, a call without tools carries all of it, and the name of a
 * file a reader may not read rides no more than its text.
 */
const VAULTS = [{ id: 'v1', name: 'Home', active: true }] as const;
const WORKSPACES: AccessWorkspace[] = [{ active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] }];
/** Lines that make a text too long to ride along. */
const LONG = `\n${'More words here.\n'.repeat(400)}`;
const NOTE = { path: 'open/plan.md', body: '# Plan\n\nNOTE-TEXT\n' + LONG, vaultId: 'v1' };
const FILE = { path: 'open/ref.md', body: 'FILE-TEXT' + LONG, vaultId: 'v1' };
const PRIVATE = { path: 'private/health.md', body: 'PRIVATE-TEXT' + LONG, vaultId: 'v1' };
const SHORT = { path: 'open/short.md', body: 'SHORT-TEXT', vaultId: 'v1' };
const READ: ChatMessage[] = [
  { role: 'assistant', content: null, tool_calls: [{ id: 'r1', type: 'function', function: { name: 'vault_read', arguments: JSON.stringify({ path: NOTE.path }) } }] },
  { role: 'tool', tool_call_id: 'r1', content: '1: # Plan' },
];

function harness(over: { tools?: boolean; mayReadPrivate?: boolean; workspaces?: AccessWorkspace[] } = {}) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const calls: ChatMessage[][] = [];
  const reads: string[] = [];
  const seen = new Map<string, SeenDocument>();
  const state = { tools: over.tools ?? true, reply: (): LlmChatResult => ({ text: 'Answer.' }) };
  const config: AppConfig = {
    ...DEFAULT_APP_CONFIG,
    llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', mayReadPrivate: over.mayReadPrivate ?? false },
  };
  const ports: ChatEnginePorts = {
    readVaultText: async (path) => (reads.push(path), `AGAIN ${path}${path === SHORT.path ? '' : LONG}`),
    listVaults: async () => VAULTS,
    workspaces: async () => over.workspaces ?? WORKSPACES,
    activeVaultId: async () => 'v1',
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    seenDocuments: { read: async (vault, chat) => seen.get(`${vault}|${chat}`) ?? null, write: async (vault, chat, one) => void seen.set(`${vault}|${chat}`, one) },
  };
  const start = (): ChatEngine =>
    new ChatEngine(
      store,
      () => config,
      async (messages) => (calls.push([...messages]), state.reply()),
      () => ({ tools: state.tools, streaming: false, sessions: false, modelListing: false, imageAttachments: false }),
      ports,
    );
  let engine = start();
  const ask = (request: Partial<AskRequest>) => engine.ask({ question: 'q', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, ...request });
  return { ask, calls, reads, seen, state, files, restart: () => (engine = start()), last: () => String(calls.at(-1)?.at(-1)?.content), sent: () => JSON.stringify(calls.at(-1)) };
}

describe('a turn names what is too long to ride along', () => {
  it('says path, kind, size and unsaved changes, and tells the model to read it', async () => {
    const h = harness();
    await h.ask({ note: { ...NOTE, edited: true }, extraFiles: [FILE] });
    expect(h.last()).toContain('DOCUMENT (open/plan.md): [named only: Markdown note, 404 lines, 6819 characters, with changes that are not saved yet]');
    expect(h.last()).toContain('FILE (open/ref.md): [named only: Markdown note, 401 lines, 6810 characters]');
    expect(h.sent()).not.toMatch(/NOTE-TEXT|FILE-TEXT/);
    expect(String(h.calls[0]?.[0]?.content)).toContain('The message names it without its text');
  });

  it('keeps the text of what vault_read cannot reach by name', async () => {
    const h = harness();
    const files = [
      { path: 'untitled.md', body: 'TAB-TEXT' },
      { path: '.drafts/u.md', body: 'DRAFT-TEXT', vaultId: 'v1' },
    ];
    await h.ask({ note: { path: 'untitled-2.md', body: 'NEW-TEXT' }, extraFiles: files });
    for (const text of ['NEW-TEXT', 'TAB-TEXT', 'DRAFT-TEXT']) {
      expect(h.last()).toContain(text);
    }
    expect(String(h.calls[0]?.[0]?.content)).toContain('Its current text is in the message.');
    await h.ask({ note: { path: 'C:/elsewhere/x.md', body: 'OUTSIDE-TEXT' } });
    expect(h.last()).toContain('OUTSIDE-TEXT');
    // A turn that reaches no vault has no tool for the file.
    const alone = harness({ workspaces: [] });
    await alone.ask({ note: NOTE, extraFiles: [FILE], vaultIds: [] });
    expect(alone.last()).toContain('DOCUMENT (open/plan.md): [named only');
    expect(alone.last()).toContain('FILE-TEXT');
  });

  it('carries a short note and a short file, and says so to the model', async () => {
    const h = harness();
    await h.ask({ note: { ...NOTE, body: '# Plan\n\nBRIEF' }, extraFiles: [SHORT, FILE] });
    expect(h.last()).toContain('DOCUMENT (open/plan.md):\n# Plan\n\nBRIEF');
    expect(h.last()).toContain('FILE (open/short.md):\nSHORT-TEXT');
    expect(h.last()).toContain('FILE (open/ref.md): [named only');
    expect(String(h.calls[0]?.[0]?.content)).toContain('Its current text is in the message.');
  });

  it('names the rest once the short ones fill the room, the note counted first', async () => {
    const h = harness();
    const files = ['a', 'b', 'c', 'd'].map((name) => ({ path: `open/${name}.md`, body: `TEXT-${name}`.padEnd(3000, '.'), vaultId: 'v1' }));
    await h.ask({ note: { ...NOTE, body: 'x'.repeat(3500) }, extraFiles: files });
    expect(h.last()).toMatch(/TEXT-a[\s\S]*TEXT-b/);
    expect(h.last()).not.toMatch(/TEXT-[cd]/);
    expect(h.last()).toContain('FILE (open/d.md): [named only: Markdown note, 1 line, 3000 characters]');
  });

  it('a review pass carries its document, for its order is about all of it', async () => {
    const h = harness();
    await h.ask({ note: NOTE, review: 'Check it.', vaultIds: [] });
    expect(h.last()).toContain('NOTE-TEXT');
  });
});

describe('a model without tools', () => {
  it('gets the text, also when its endpoint refuses the tools only in this turn', async () => {
    const without = harness({ tools: false });
    await without.ask({ note: NOTE, extraFiles: [FILE] });
    expect(without.last()).toMatch(/NOTE-TEXT[\s\S]*FILE-TEXT/);

    const refusing = harness();
    refusing.state.reply = () => ({ text: 'Answer.', ...(refusing.calls.length === 1 ? { toolsDropped: true } : {}) });
    await refusing.ask({ note: NOTE, extraFiles: [FILE] });
    expect(refusing.calls).toHaveLength(2);
    expect(refusing.last()).toMatch(/NOTE-TEXT[\s\S]*FILE-TEXT/);
  });

  it('gets the text of a file an earlier turn only named', async () => {
    const h = harness();
    const { chatPath } = await h.ask({ extraFiles: [FILE] });
    h.state.tools = false;
    await h.ask({ chatPath });
    expect(h.sent()).toContain('AGAIN open/ref.md');
  });
});

describe('an earlier turn', () => {
  it('replays the names as sent, and after a restart names the file again', async () => {
    const h = harness();
    const { chatPath } = await h.ask({ extraFiles: [FILE] });
    await h.ask({ chatPath });
    expect(h.calls[1]?.[1]?.content).toBe(h.calls[0]?.[1]?.content);
    h.restart();
    await h.ask({ chatPath });
    expect(h.sent()).toContain('FILE (open/ref.md): [named only: Markdown note, 401 lines');
    expect(h.sent()).not.toContain('AGAIN open/ref.md');
  });

  it('sends a short file again after a restart, and one that grew too long since by its name', async () => {
    const h = harness();
    const { chatPath } = await h.ask({ extraFiles: [SHORT, { ...FILE, body: 'was short' }] });
    h.restart();
    await h.ask({ chatPath });
    expect(h.sent()).toContain('AGAIN open/short.md');
    expect(h.sent()).toContain('FILE (open/ref.md): [named only: Markdown note, 401 lines');
  });

  it('says what changed in a note that grew too long to ride along between two turns', async () => {
    const h = harness();
    const { chatPath } = await h.ask({ note: { ...NOTE, body: '# Plan\n\nOLD-LINE\n' } });
    expect(h.seen.get(`v1|${chatPath}`)?.text).toContain('OLD-LINE');
    await h.ask({ note: { ...NOTE, body: `# Plan\n\nOLD-LINE\nNEW-LINE\n\n# Rest\n${LONG}` }, chatPath });
    expect(h.last()).toMatch(/CHANGES SINCE YOUR LAST TURN[\s\S]*\+NEW-LINE[\s\S]*DOCUMENT \(open\/plan\.md\): \[named only/);
    expect(String(h.calls[1]?.[1]?.content)).toContain('[not repeated here');
    // Not read: the next turn still says it.
    expect(h.seen.get(`v1|${chatPath}`)?.text).not.toContain('NEW-LINE');
  });

  it('counts as having seen the document only when the model read it', async () => {
    const h = harness();
    const { chatPath } = await h.ask({ note: NOTE });
    expect(h.seen.size).toBe(0);
    h.state.reply = () => ({ text: 'Answer.', toolTrace: READ });
    await h.ask({ note: NOTE, chatPath });
    expect(h.seen.get(`v1|${chatPath}`)?.text).toBe(NOTE.body);
  });
});

describe('a private file', () => {
  it('is not even named to a connection that may not read it', async () => {
    const h = harness();
    await h.ask({ note: PRIVATE, extraFiles: [PRIVATE, FILE], selection: 'PRIVATE-TEXT', selectionIn: PRIVATE });
    expect(h.last()).toContain('open/ref.md');
    expect(h.sent()).not.toMatch(/health\.md|PRIVATE-TEXT/);
  });

  it('binds the conversation when only its name rode', async () => {
    const h = harness({ mayReadPrivate: true });
    const { chatPath } = await h.ask({ extraFiles: [PRIVATE] });
    expect(h.sent()).toContain('FILE (private/health.md): [named only');
    expect(h.files.get(chatPath)).toContain('readPrivate: true');
  });
});
