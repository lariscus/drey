/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host with the Assistant: its judgement of a chat */
import { describe, expect, it } from 'vitest';
import { parseChatNote, type ConversationPrivacy } from '../../shared/conversation';
import { chatJudge } from '../conversation';
import { judgeRead } from './judge-read';
import { chatPrivacy } from '../../plugins/assistant/main/chat-privacy';
import { hostReadJudge } from '../../plugins/assistant/main/replay-access';
import type { VaultStatus } from '../../shared/plugin-api/vault-types';
import { NO_LINKS } from '../../shared/no-links.fixture';
import { CONVERSATION_RECORD_REFUSAL, vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { VaultTools, type VaultCallOptions, type VaultToolDeps } from '../mcp';

/** ADR-0226: which of the owner's chats a model may look into, by the whole way a judgement takes. */
const chat = (title: string, turns: readonly string[], head = ''): string => `---\nkind: chat\ntitle: "${title}"\n${head}---\n\n${turns.join('\n\n')}\n`;
const owner = (text: string, at = '2026-12-03T14:32:00'): string => `## User \u2014 ${at}\n\n${text}`;
const pia = (text: string, tools: readonly object[] = [], meta: object = {}): string =>
  `## Pia \u2014 2026-12-03T14:33:00\n<!-- drey: ${JSON.stringify(meta)} -->\n\n${text}${tools.length === 0 ? '' : `\n\n\`\`\`drey-tool\n${tools.map((line) => JSON.stringify(line)).join('\n')}\n\`\`\``}`;
const call = (name: string, args: object, content: string): object[] => [
  { call: { id: name, name, arguments: args } },
  { result: { id: name, content } },
];

const at = (name: string): string => `chats/2026/12/2026-12-${name}.md`;
const PLAIN = at('03-ferry');
const FILES: Record<string, string> = {
  'trip.md': 'The ferry costs 40.\n',
  'diary/d.md': 'The ferry made me sick.\n',
  [PLAIN]: chat('Holiday on Crete', [owner('What does the ferry cost?\n\n[[trip.md]]'), pia('The ferry costs 40 euros.', call('vault_read', { path: 'trip.md' }, '1: ferry, a line of the tool'))]),
  [at('04-marked')]: chat('Marked', [owner('ferry one'), pia('ferry')], 'readPrivate: true\n'),
  [at('05-turn')]: chat('Turn', [owner('ferry two'), pia('ferry', [], { localOnly: true })]),
  [at('06-moved')]: chat('Moved', [owner('ferry three'), pia('ferry', call('vault_read', { path: 'diary/d.md' }, '1: ferry'))]),
};

const PRIVATE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/diary': 'local' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'v' }] };
const OPEN: AccessWorkspace = { ...PRIVATE, pia: { default: 'open' } };

function world(more: Record<string, string> = {}, workspace: AccessWorkspace = PRIVATE) {
  const files = { ...FILES, ...more };
  const status = { id: 'v', name: 'Notes', path: '/v', exists: true, active: true } as VaultStatus;
  const readFile = async (path: string) => {
    if (files[path] === undefined) {
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    }
    return { content: files[path], modifiedMs: 1 };
  };
  const vault = { ...NO_LINKS, realPath: async (path: string) => readFile(path).then(() => path), listVaults: () => [status], listAllVaults: () => [status], getActiveVaultId: () => 'v', resolveVaultId: () => 'v', listMarkdownFiles: async () => Object.keys(files), readFile, readReviewSidecar: async () => null };
  const access = (flag: boolean) => vaultAccessOf([workspace], flag);
  const asked: string[] = [];
  const privacy = {
    of: async (target: string, id: string): Promise<ConversationPrivacy> => {
      asked.push(`${target} ${id}`);
      return chatPrivacy(id, {
        vaults: async () => [status],
        notesIn: async () => Object.keys(files),
        note: async (path) => parseChatNote(files[path]!),
        readPrivate: () => false,
        lists: async () => [],
        judge: hostReadJudge({ judgeRead: (path, opts) => judgeRead({ readPoint: { access }, vaultManager: vault, judgeChat } as never, path, opts) }),
        templateAt: () => null,
      });
    },
  };
  const judgeChat = chatJudge({ activeVaultId: () => 'v', privacy });
  const tools = new VaultTools({ vault, getConfig: () => ({ mcp: { yolo: false } }) } as unknown as VaultToolDeps);
  const reader = (flag: boolean): VaultCallOptions => ({ origin: 'assistant', protectAppFolders: true, access: access(flag), chats: judgeChat });
  const run = async (name: string, args: Record<string, unknown>, options: VaultCallOptions = reader(false)) => {
    const { content, ...rest } = await tools.call(name, args, options);
    return { text: content.map(({ text }) => text).join('\n'), ...rest };
  };
  return { tools, reader, run, judgeChat, asked, search: (options?: VaultCallOptions, query = 'ferry') => run('vault_search', { query, chats: true }, options) };
}

describe('a search in earlier chats', () => {
  it('names the chat, who said it and when, by the lines vault_read shows, and nothing of what a tool read', async () => {
    const { search, run } = world();
    const { text, isError, private: bound } = await search();
    expect([isError, bound]).toEqual([undefined, undefined]);
    expect(text).toContain(`${PLAIN} \u2014 Holiday on Crete\n  The owner, 2026-12-03 14:32:\n    8: What does the ferry cost?\n  You, 2026-12-03 14:33:\n    15: The ferry costs 40 euros.`);
    expect(text).not.toContain('a line of the tool');
    const read = await run('vault_read', { path: PLAIN });
    expect(read.text).toContain('15: The ferry costs 40 euros.');
    expect(read.text).not.toMatch(/a line of the tool|trip\.md\]\]|vault_read/);
    expect(read.private).toBeUndefined();
  });

  it('counts the chats closed to a model without the flag, the same whether or not the words stand in them', async () => {
    const { search } = world();
    const hit = (await search()).text;
    const none = (await search(undefined, 'submarine')).text;
    for (const text of [hit, none]) {
      expect(text).toContain('[3 chats not searched: closed to this model]');
      expect(text).not.toMatch(/Marked|Turn|Moved/);
    }
  });

  it('says that the notes folder beside the open workspace has chats it did not search', async () => {
    const ids = { home: 'Home', shop: 'Shop', bare: 'Bare' };
    const all = Object.entries(ids).map(([id, name]) => ({ id, name, path: `/${id}`, exists: true, active: id === 'shop' }) as VaultStatus);
    const vault = { ...NO_LINKS, realPath: async (path: string) => path, listVaults: () => all, listAllVaults: () => all, getActiveVaultId: () => 'shop', resolveVaultId: (id?: string) => id ?? 'shop', listMarkdownFiles: async (id: string) => (id === 'bare' ? ['trip.md'] : [PLAIN]), readFile: async () => ({ content: FILES[PLAIN]!, modifiedMs: 1 }), readReviewSidecar: async () => null };
    const tools = new VaultTools({ vault, getConfig: () => ({ mcp: { yolo: false } }) } as unknown as VaultToolDeps);
    for (const query of ['ferry', 'submarine']) {
      const { content } = await tools.call('vault_search', { query, chats: true }, { origin: 'assistant', protectAppFolders: true, chats: async () => 'open' });
      expect(content[0]!.text).toContain('[Not searched: the chats in "Home".');
    }
  });

  it('leaves out the question that asks now', async () => {
    const { search } = world({ [at('09-now')]: chat('Now', [owner('the start with Knossos'), pia('Noted.'), owner('what did I say about Knossos and the ferry?')]) });
    expect((await search(undefined, 'Knossos')).text).toMatch(/Now\n {2}The owner, 2026-12-03 14:32:\n {4}8: the start with Knossos$/m);
    expect((await search()).text).not.toContain('what did I say');
  });

  it('a chat that read text from others brings that along, and the plain search leaves chats out', async () => {
    const { search, run } = world({ [at('08-web')]: chat('Web', [owner('ferry'), pia('ferry')], 'readForeign: ["example.org"]\n') });
    expect((await search()).foreign).toEqual([`Notes/${at('08-web')}`]);
    expect((await run('vault_search', { query: 'ferry' })).text).not.toContain('chats/');
  });
});

describe('the judgement of one chat', () => {
  it.each([at('04-marked'), at('05-turn'), at('06-moved')])('%s is closed without the flag, and binds a reader that has it', async (path) => {
    const { run, reader } = world();
    expect((await run('vault_read', { path })).text).toBe(CONVERSATION_RECORD_REFUSAL);
    expect((await run('vault_read', { path }, reader(true))).private).toBe(true);
    expect((await run('vault_read', { path: PLAIN }, reader(true))).private).toBeUndefined();
  });

  it('a chat that says it read something private stays closed after the last private rule is gone', async () => {
    const { search, run } = world({}, OPEN);
    expect((await run('vault_read', { path: at('04-marked') })).text).toBe(CONVERSATION_RECORD_REFUSAL);
    expect((await search()).text).toContain('[2 chats not searched');
  });

  it('goes through the chats a chat looked into, also where they lead back to it', async () => {
    const looked = (path: string): object[] => call('vault_search', { query: 'x', chats: true }, `1 matching line:\n\n${path} \u2014 T\n  You:\n    3: ferry`);
    const [a, b, c] = [at('10-a'), at('11-b'), at('12-c')];
    const { judgeChat, asked } = world({
      [a]: chat('A', [owner('q'), pia('a', looked(b))]),
      [b]: chat('B', [owner('q'), pia('b', [...looked(a), ...looked(PLAIN)])]),
      [c]: chat('C', [owner('q'), pia('c', looked(at('06-moved')))]),
      [at('13-d')]: chat('D', [owner('q'), pia('d', looked(c))]),
      [at('14-e')]: chat('E', [owner('q'), pia('e', looked(at('99-deleted')))]),
    });
    expect(await judgeChat('v', a)).toBe('open');
    expect(asked).toHaveLength(3);
    expect(await Promise.all([c, at('13-d'), at('14-e')].map((path) => judgeChat('v', path)))).toEqual(['private', 'private', 'private']);
    expect(await judgeChat('other', a)).toBe('unknown');
  });

  it('what is not known is closed, and a caller without the judgement has none of it', async () => {
    const { run, reader, tools, search } = world();
    const unknown = { ...reader(false), chats: async (): Promise<ConversationPrivacy> => 'unknown' };
    expect((await run('vault_read', { path: PLAIN }, unknown)).text).toBe(CONVERSATION_RECORD_REFUSAL);
    const { chats: _none, ...outside } = reader(false);
    expect((await run('vault_read', { path: PLAIN }, outside)).text).toBe(CONVERSATION_RECORD_REFUSAL);
    expect((await search(outside)).isError).toBe(true);
    const offers = (options: VaultCallOptions): boolean => JSON.stringify(tools.list(options)).includes('"chats"');
    expect([offers(reader(false)), offers(outside)]).toEqual([true, false]);
  });
});
