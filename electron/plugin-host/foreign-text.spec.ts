import { answerPictures, answerText, type ToolAnswer } from '../../shared/llm';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ dialog: {}, webContents: { fromId: () => undefined }, utilityProcess: {} }));

import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import type { ConversationToolProvider } from '../../shared/plugin-api';
import { RepoTools, type RepoHost } from '../../shared/repo-tools';
import { NO_LINKS } from '../../shared/no-links.fixture';
import { OWN_TABS_SOURCE, vaultAccessOf, VaultTools, type ToolVault, type VaultAccess, type VaultToolDeps } from '../../shared/vault-tools';
import { ConversationTools } from '../conversation';
import { AssistantToolbox, type WebPages } from '../mcp-client';
import { KnownAddresses } from '../web-tabs/known-addresses';
import { callTools, type ChatOptions, type ToolDeps } from './call-tools';

/**
 * ADR-0152 where the tools of one call meet: whichever of them brought text from others, the next change of the vault is
 * asked, although the owner allows changes (`tools.vault.write: auto`), and the caller hears what was read.
 */
const REMOTE = 'mcp__mail__read';

const PICTURE = { attachment: { kind: 'image', mediaType: 'image/jpeg', base64: 'QUJD' }, width: 1, height: 1, hash: 'a'.repeat(32) } as const;

function world(options: ChatOptions = {}, access?: VaultAccess, note?: string) {
  const config = structuredClone(DEFAULT_APP_CONFIG);
  config.tools.webFetch = { ...config.tools.webFetch, enabled: true, approval: 'allow' };
  config.tools.vault.write = 'auto';
  const written: string[] = [];
  const asked: (readonly string[] | undefined)[] = [];
  const groupRan: string[] = [];
  const brought: string[] = [];
  const vault = {
    listVaults: () => [{ id: 'v', name: 'Notes', path: '/v', exists: true, active: true }],
    getActiveVaultId: () => 'v',
    listFiles: async () => [],
    listMarkdownFiles: async () => [],
    readFile: () => (note === undefined ? Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' })) : Promise.resolve({ content: note, eol: '\n', mtimeMs: 1 })),
    writeFile: async (path: string) => (written.push(path), 1),
    readBytes: async () => new Uint8Array([1]),
    ...NO_LINKS,
    readReviewSidecar: async () => null,
  } as unknown as ToolVault;
  const question = async ({ foreign }: { foreign?: readonly string[] }): Promise<boolean> => (asked.push(foreign), false);
  const vaultTools = new VaultTools({ vault, getSearchProvider: () => null, getTaskProvider: () => null, getConfig: () => ({ mcp: { yolo: true } }), confirmWrite: question, approve: question, announce: () => undefined, announceRefresh: () => undefined, pictures: { picture: async (source: () => Promise<unknown>) => (await source(), { kind: 'made', picture: PICTURE }) } } as unknown as VaultToolDeps);
  const clients = { toolSpecs: () => [{ name: REMOTE, description: '', parameters: { type: 'object', properties: {} } }], server: () => ({ id: 'mail', name: 'Mail', approval: 'allow' }), remoteToolName: () => 'read', call: async () => 'a mail' };
  const conversationTools = new ConversationTools();
  const group = (name: string, more: Partial<ConversationToolProvider>): ConversationToolProvider => ({
    group: name,
    writes: false,
    specs: () => [{ name, description: '', parameters: { type: 'object', properties: {} } }],
    call: async () => (groupRan.push(name), 'done'),
    ...more,
  });
  conversationTools.register('spec', group('browser', { foreign: true }));
  conversationTools.register('spec', group('changer', { writes: true }));
  const marks = { source: 'at', pia: { default: 'ask' as const, folders: { 'at/mails': 'local' as const } } };
  const host = { git: async () => ({ code: 0, stdout: '', stderr: '' }), stat: async () => ({ size: 4, file: true }), realpath: async (path: string) => path, readHead: async () => new TextEncoder().encode('text') };
  const deps = {
    appConfig: { get: () => config },
    vaultManager: vault,
    vaultTools,
    readPoint: { access: () => access },
    pictures: { modelName: () => 'm', sight: async () => ({ kind: 'sees' }), maker: {} },
    repoTools: { tools: new RepoTools(host as unknown as RepoHost), repositories: () => [{ name: 'game', root: 'C:/game', foreign: marks }] },
    conversationTools,
    assistantToolbox: new AssistantToolbox(() => config, clients as never, async () => false, { ...WEB, reads: { ...WEB.reads, bring: (chat) => void brought.push(chat) } }),
    log: () => undefined,
  } as unknown as ToolDeps;
  const reads: (readonly string[])[] = [];
  const all = { vaultTools: true, vaultToolsScope: ['v'], repoTools: true, toolGroups: 'all' as const, externalTools: true, vaultToolsReadForeign: (sources: readonly string[]) => void reads.push(sources), ...options };
  const { run, merged } = callTools(deps, all, { companion: { readOnlyPaths: () => [] }, reader: { readsPrivate: true } });
  const answer = (name: string, args: object): Promise<ToolAnswer> => run!(name, JSON.stringify(args));
  const call = (name: string, args: object = {}): Promise<string> => run!(name, JSON.stringify(args)).then(answerText);
  return { call, answer, names: () => merged.map(({ name }) => name), write: () => call('vault_write', { path: 'new.md', content: 'x', mode: 'create' }), written, asked, reads, brought, groupRan };
}

const WEB: WebPages = {
  pages: { fetch: async () => 'a page', open: async () => 'a page', use: async () => 'a page', askOwner: async () => 'a page', hasTabs: true },
  own: { list: async (chat) => (chat === undefined ? { text: 'Error: none', sent: false } : { text: 'My trip', sent: true }), read: async () => ({ text: '', sent: false }) },
  use: { use: async () => ({ text: '', sent: false }) },
  reads: { begin: () => undefined, answered: () => undefined, bring: () => undefined },
  known: new KnownAddresses(),
  pictures: { find: () => 'Error: none', show: async () => '', fetched: () => null },
};

describe('a conversation that read one of the owner’s own tabs', () => {
  const chat = { chat: 'chats/a.md', page: () => undefined, typed: () => [] };

  it('is marked with it, asks for a change without a way back, and opens no address of its own making, in the same turn', async () => {
    const w = world({ webTabs: chat, vaultToolsForeign: () => [] });
    expect(await w.call('web_fetch', { url: 'https://example.org/a' })).toBe('a page');
    await w.call('web_tabs_list');
    await w.write();
    expect(await w.call('web_fetch', { url: 'https://example.org/a?b=4812' })).toMatch(/^Error: this conversation read/);
    expect([w.reads.at(-1), w.written]).toEqual([['example.org', OWN_TABS_SOURCE], []]);
  });

  it('is still held in a later turn, and one that reads its record is too', async () => {
    const later = world({ webTabs: chat, vaultToolsForeign: () => [OWN_TABS_SOURCE] });
    expect(await later.call('web_fetch', { url: 'https://example.org/a' })).toMatch(/^Error: this conversation read/);
  });

  it('is told apart from one that got the record of such a conversation', async () => {
    const w = world({ webTabs: chat, vaultToolsForeign: () => [] }, undefined, `---\nreadForeign:\n  - ${OWN_TABS_SOURCE}\n---\n\nMy trip`);
    await w.call('web_tabs_list');
    expect(w.brought).toEqual([]);
    await w.call('vault_read', { path: 'chats/old.md' });
    expect([w.brought, w.reads.at(-1)?.includes(OWN_TABS_SOURCE)]).toEqual([[chat.chat], true]);
  });

  it.each([['vaultToolsForeign'], ['vaultToolsReadForeign']])('has no tools for them where the caller gives no %s', (missing) => {
    const offered = (options: object): boolean => world({ webTabs: chat, vaultToolsForeign: () => [], ...options }).names().includes('web_tabs_list');
    expect([offered({}), offered({ [missing]: undefined })]).toEqual([true, false]);
  });

  it('has the tools only where a page may open in a tab, also when the model calls them by name', async () => {
    const w = world();
    expect(await w.call('web_tabs_list').catch((error: Error) => `Error: ${error.message}`)).toMatch(/^Error: /);
    expect(w.reads).toEqual([]);
  });
});

describe('a change after text from others', () => {
  it.each([
    ['a web page', 'web_fetch', { url: 'https://user:pw@example.org/a?token=1' }, 'example.org'],
    ['a tool of a connected server', REMOTE, {}, 'Mail'],
    ['a tool group that says so', 'browser', {}, 'browser'],
    ['a marked folder of a repository', 'repo_read', { repo: 'game', path: 'mails/m.md' }, 'game/mails'],
  ])('is asked after %s', async (_what, tool, args, source) => {
    const w = world();
    await w.call(tool, args);
    await w.write();
    expect([w.reads, w.asked, w.written]).toEqual([[[source]], [[source]], []]);
  });

  it('is not asked where none was read: neither before, nor after a file beside the marked folder', async () => {
    const w = world();
    await w.call('repo_read', { repo: 'game', path: 'src/a.ts' });
    await w.write();
    expect([w.reads, w.asked, w.written]).toEqual([[], [], ['new.md']]);
  });

  it('is asked for what the conversation read in an earlier turn, and so is a tool group that changes things', async () => {
    const w = world({ vaultToolsForeign: () => ['example.org'] });
    await w.write();
    expect(await w.call('changer')).toMatch(/^Error: /);
    expect([w.asked, w.written, w.groupRan]).toEqual([[['example.org'], ['example.org']], [], []]);
  });

  it('is kept from the model while the caller cannot record it, at every read', async () => {
    const w = world({ vaultToolsReadForeign: () => Promise.reject(new Error('not recorded')) });
    await expect(w.call('web_fetch', { url: 'https://example.org' })).rejects.toThrow('not recorded');
    await expect(w.call('web_fetch', { url: 'https://example.org' })).rejects.toThrow('not recorded');
  });

  it('a picture from others counts as text from others, and goes out only once that is recorded', async () => {
    const access = vaultAccessOf([{ active: true, foreign: ['main/mails'], pia: { default: 'open', folders: {} }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'v', path: '/v' }] }], true);
    const look = { path: 'mails/scan.png' };
    const w = world({ vaultToolsPictures: true }, access);
    expect(answerPictures(await w.answer('vault_look', look))).toEqual([PICTURE.attachment]);
    await w.write();
    expect([w.reads, w.asked, w.written]).toEqual([[['Notes/mails']], [['Notes/mails']], []]);
    const unrecorded = world({ vaultToolsPictures: true, vaultToolsReadForeign: () => Promise.reject(new Error('not recorded')) }, access);
    await expect(unrecorded.answer('vault_look', look)).rejects.toThrow('not recorded');
    expect(await world({}, access).call('vault_look', look)).toMatch(/^Error: there is no tool/);
  });

  it('a call the owner declined, or one Drey refused, brought nothing', async () => {
    const w = world();
    const config = structuredClone(DEFAULT_APP_CONFIG);
    config.tools.webFetch = { ...config.tools.webFetch, enabled: true, approval: 'ask' };
    const toolbox = new AssistantToolbox(() => config, { server: () => null } as never, async () => false, WEB);
    expect(await toolbox.runResult('web_fetch', '{"url":"https://example.org"}')).toEqual({ text: 'Error: the user declined this call.' });
    expect(await toolbox.runResult(REMOTE, '{}')).toEqual({ text: `Error: unknown tool ${REMOTE}.` });
    expect(w.asked).toEqual([]);
  });
});
