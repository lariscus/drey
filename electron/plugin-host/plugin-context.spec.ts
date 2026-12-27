import { GivenTexts } from '../../shared/vault-tools';
import { describe, expect, it, vi } from 'vitest';
import { defaultToolsConfig } from '../../shared/app-config';
import type { VaultChangeEvent } from '../../shared/plugin-api';
import type { ToolSpec } from '../../shared/llm';
import type { LlmChatOptions } from '../llm';
import type { VaultCallOptions } from '../mcp';
import { ManagedVaults } from './managed-vaults';
import { DocumentRoutes } from './document-routes';
import { assistantVaultOptions, buildLlmContext, buildVaultContext, runVaultToolResult } from './plugin-context';
import { GROUP_BOUND } from './call-tools';
import { ConversationTools } from '../conversation';

/** L1 (ADR-0141): the host always has a read point — outside a workspace it gates nothing. */
const NO_GATE = { readsPrivate: () => false, access: () => undefined, folders: () => ({ closed: [], marked: [], neverRead: [], unread: [] }), route: () => ({ readsPrivate: false, check: () => undefined }) };

/**
 * What a plugin's `ctx.llm.chat` hands the provider (ADR-0071): the merged
 * tool set, and a dispatcher that runs a name only where it was offered
 * from — the gap that let a model call a vault tool the group switch or
 * the scope had left out.
 */

const spec = (name: string): ToolSpec => ({
  name,
  description: name,
  parameters: { type: 'object', properties: {} },
});

function harness(over: { activeVaultId?: string | null; companion?: { readOnlyPaths(): readonly string[] }; closing?: () => boolean } = {}) {
  const tools = defaultToolsConfig();
  const sent: LlmChatOptions[] = [];
  const vaultCall = vi.fn(async (name: string) => ({
    content: [{ type: 'text' as const, text: `vault ran ${name}` }],
  }));
  const toolboxRun = vi.fn(async (name: string) => ({ text: `toolbox ran ${name}`, source: 'example.org' }));
  const offered: VaultCallOptions[] = [];
  const log = vi.fn();
  const deps = {
    appConfig: { get: () => ({ assistant: { name: '' }, llm: { enabled: true }, tools }) },
    llm: {
      chat: async (_messages: unknown, options: LlmChatOptions) => {
        sent.push(options);
        return { text: 'ok' };
      },
      capabilities: () => ({}),
    },
    llmTasks: {
      run: <T>(_taskId: string | undefined, fn: (signal: AbortSignal) => Promise<T>) =>
        fn(new AbortController().signal),
    },
    tagSuggester: {},
    vaultManager: { listVaults: () => [], getActiveVaultId: () => over.activeVaultId ?? 'active' },
    readPoint: NO_GATE,
    vaultTools: {
      // The base set decides what a caller is offered: no changing tools
      // while its write rule is "off".
      toolSpecs: (options: VaultCallOptions) => {
        offered.push(options);
        return [
          'vault_search',
          'vault_read',
          ...(options.write === 'off' ? [] : ['vault_edit', 'vault_write']),
        ].map(spec);
      },
      // req-817: the call reaches a vault or a file — the spec's scope always does.
      reaches: () => true,
      call: vaultCall,
    },
    assistantToolbox: { specs: () => [spec('web_fetch')], runResult: toolboxRun },
    log,
  };
  const llm = buildLlmContext(
    deps as never,
    over.companion,
    over.closing,
  );
  return { llm, sent, tools, vaultCall, toolboxRun, offered, log };
}

const names = (options: LlmChatOptions | undefined): string[] =>
  (options?.tools ?? []).map((tool) => tool.name);

/** req-654a: review sidecars by note — `a.md` has one open thread (with a reply), one resolved. */
const SIDECARS: Record<string, string> = {
  'a.md': ['mrsf_version: "1.0"', 'document: a.md', 'comments:', '  - id: c1', '    author: Owner', "    timestamp: '2026-11-30T10:00:00+01:00'", '    text: Open', '    resolved: false', '  - id: c2', '    author: Pia', "    timestamp: '2026-11-30T10:01:00+01:00'", '    text: Reply', '    reply_to: c1', '    resolved: false', '  - id: c3', '    author: Owner', "    timestamp: '2026-11-30T10:02:00+01:00'", '    text: Done', '    resolved: true', '  - id: c4', '    author: Owner', "    timestamp: '2026-11-30T10:03:00+01:00'", '    text: New', '    resolved: false', ''].join('\n'),
  'pia-last.md': ['mrsf_version: "1.0"', 'document: x.md', 'comments:', '  - id: c1', '    author: Pia', "    timestamp: '2026-11-30T10:00:00+01:00'", '    text: Which one?', '    resolved: false', ''].join('\n'),
  'owner-replied.md': ['mrsf_version: "1.0"', 'document: x.md', 'comments:', '  - id: c1', '    author: Pia', "    timestamp: '2026-11-30T10:00:00+01:00'", '    text: Which one?', '    resolved: false', '  - id: c2', '    author: Owner', "    timestamp: '2026-11-30T10:05:00+01:00'", '    text: This one', '    reply_to: c1', '    resolved: false', ''].join('\n'),
  'broken.md': 'comments: [',
};

describe('buildLlmContext — the tool set of a plugin call', () => {
  it('attaches nothing unless the call opts in', async () => {
    const h = harness();

    await h.llm.chat([], {});

    expect(h.sent[0]?.tools).toBeUndefined();
    expect(h.sent[0]?.onToolCall).toBeUndefined();
  });

  it('merges plugin, vault and external tools; a vault tool keeps its name, and the log says so', async () => {
    const h = harness();

    await h.llm.chat([], {
      tools: [spec('vault_read'), spec('own_tool')],
      onToolCall: async (name) => `plugin ran ${name}`,
      vaultTools: true,
      externalTools: true,
    });

    expect(names(h.sent[0])).toEqual([
      'own_tool',
      'vault_search',
      'vault_read',
      'vault_edit',
      'vault_write',
      'web_fetch',
    ]);
    const run = h.sent[0]!.onToolCall!;
    expect(await run('vault_read', '{}')).toBe('vault ran vault_read');
    expect(await run('own_tool', '{}')).toBe('plugin ran own_tool');
    expect(h.log).toHaveBeenCalledWith(expect.stringContaining('"vault_read"'), 'warn');
    expect(await run('vault_search', '{}')).toBe('vault ran vault_search');
    expect(await run('web_fetch', '{}')).toBe('toolbox ran web_fetch');
  });

  it('offers the vault tools the write rule allows, and runs no other', async () => {
    const h = harness();
    h.tools.vault.write = 'off';

    await h.llm.chat([], { vaultTools: true });

    expect(names(h.sent[0])).toEqual(['vault_search', 'vault_read']);
    expect(await h.sent[0]!.onToolCall!('vault_write', '{}')).toMatch(/^Error: there is no tool/);
    expect(h.vaultCall).not.toHaveBeenCalled();
  });

  it('does not run a vault tool the call did not opt into', async () => {
    const h = harness();

    await h.llm.chat([], { tools: [spec('own_tool')], onToolCall: async () => 'x' });

    expect(await h.sent[0]!.onToolCall!('vault_write', '{"path":"a.md","content":"x"}')).toMatch(
      /^Error: there is no tool "vault_write"/,
    );
    expect(h.vaultCall).not.toHaveBeenCalled();
  });

  it("hands every vault call the caller's scope and the assistant's rules", async () => {
    const h = harness();
    h.tools.vault.write = 'auto';

    await h.llm.chat([], { vaultTools: true, vaultToolsScope: ['docs'] });
    await h.sent[0]!.onToolCall!('vault_read', '{"path":"a.md"}');

    const expected = {
      scope: ['docs'],
      write: 'auto',
      origin: 'assistant',
      protectAppFolders: true,
      denyList: true,
      suggest: expect.objectContaining({ author: 'Assistant' }),
      given: expect.any(GivenTexts),
      signal: expect.any(AbortSignal),
      // ADR-0141 rule 3: the conversation's bound state, asked at each change.
      bound: expect.any(Function),
      foreign: expect.any(Function),
      errandNames: ['assistant'],
      reach: { vaults: [], activeVaultId: 'active' },
    };
    expect(h.offered[0]).toEqual(expected);
    expect(h.vaultCall).toHaveBeenCalledWith('vault_read', { path: 'a.md' }, expected);
  });

  it('passes the files of the call on, an unnamed vault being the active one', async () => {
    const h = harness();
    const onVaultChange = vi.fn();

    await h.llm.chat([], {
      vaultTools: true,
      vaultToolsScope: [],
      vaultToolsFiles: [{ path: 'a.md', live: true }, { vaultId: 'docs', path: 'b.md' }],
      onVaultChange,
    });

    expect(h.offered[0]).toEqual({
      scope: [],
      filesOnly: true,
      errandNames: ['assistant'],
      reach: { vaults: [], activeVaultId: 'active' },
      write: 'confirm',
      origin: 'assistant',
      protectAppFolders: true,
      denyList: true,
      suggest: expect.objectContaining({ author: 'Assistant' }),
      given: expect.any(GivenTexts),
      files: [
        { vaultId: 'active', path: 'a.md', live: true },
        { vaultId: 'docs', path: 'b.md' },
      ],
      onChange: onVaultChange,
      signal: expect.any(AbortSignal),
      bound: expect.any(Function),
      foreign: expect.any(Function),
    });
  });

  it('takes back what a cleared answer had given: the text of a read, and the places of its pictures', async () => {
    const h = harness();
    await h.llm.chat([], { vaultTools: true });
    const { given } = h.offered[0]!;
    given!.asked({ path: 'a.md' }, 'active', 'a.md');
    given!.part('active', 'a.md', 'One.', 1, 1);
    const call = (name: string) => ({ id: 'c', type: 'function' as const, function: { name, arguments: '{"path":"a.md"}' } });
    h.sent[0]!.onCleared!({ call: call('vault_comments'), pictures: 0 });
    expect(given!.text('active', 'a.md')).toBe('One.');
    h.sent[0]!.onCleared!({ call: call('vault_read'), pictures: 0 });
    expect(given!.text('active', 'a.md')).toBeUndefined();
  });

  it('does not run an external tool the call did not opt into', async () => {
    const h = harness();

    await h.llm.chat([], { vaultTools: true });

    expect(await h.sent[0]!.onToolCall!('web_fetch', '{}')).toMatch(/^Error:/);
    expect(h.toolboxRun).not.toHaveBeenCalled();
  });

  it("applies the user's round budget unless the call names its own", async () => {
    const h = harness();
    h.tools.maxRounds = 7;

    await h.llm.chat([], { vaultTools: true });
    await h.llm.chat([], { vaultTools: true, maxToolRounds: 20 });

    expect(h.sent[0]?.maxToolRounds).toBe(7);
    expect(h.sent[1]?.maxToolRounds).toBe(20);
  });

  it('forwards the progress callback', async () => {
    const h = harness();
    const onToolEvent = vi.fn();

    await h.llm.chat([], { vaultTools: true, onToolEvent });

    expect(h.sent[0]?.onToolEvent).toBe(onToolEvent);
  });

  it('req-581: toolSpecs names what the model is given — the same merge the request carries, and nothing for a call without tools', async () => {
    const h = harness();

    expect(h.llm.toolSpecs({})).toEqual([]);
    expect(h.llm.toolSpecs({ tools: [spec('journal_read')], onToolCall: async () => 'x' }).map((tool) => tool.name)).toEqual(['journal_read']);
    expect(h.llm.toolSpecs({ vaultTools: true, externalTools: true }).map((tool) => tool.name)).toEqual(['vault_search', 'vault_read', 'vault_edit', 'vault_write', 'web_fetch']);

    await h.llm.chat([], { vaultTools: true });
    expect(names(h.sent[0])).toEqual(h.llm.toolSpecs({ vaultTools: true }).map((tool) => tool.name));
  });

  it("req-581: hands the vault tools the companion's read-only paths, and none while no companion is offered", async () => {
    const none = harness();
    await none.llm.chat([], { vaultTools: true });
    expect(none.offered[0]).not.toHaveProperty('readOnlyPaths');

    const guarded = harness({ companion: { readOnlyPaths: () => ['tickets/_meta/personas/pia/memory.md'] } });
    await guarded.llm.chat([], { vaultTools: true, vaultToolsScope: ['docs'] });
    expect(guarded.offered[0]).toMatchObject({ scope: ['docs'], readOnlyPaths: ['tickets/_meta/personas/pia/memory.md'] });
  });
});

describe('runVaultToolResult', () => {
  it('marks a failed call so the model and the loop can tell', async () => {
    const tools = {
      call: async () => ({ content: [{ type: 'text', text: 'The user declined the write.' }], isError: true }),
    };

    expect((await runVaultToolResult(tools as never, 'vault_write', '{}')).text).toBe(
      'Error: The user declined the write.',
    );
  });

  it('refuses arguments that are not JSON', async () => {
    const call = vi.fn();

    expect((await runVaultToolResult({ call } as never, 'vault_read', '{"path":')).text).toMatch(
      /^Error: the arguments of vault_read are not valid JSON/,
    );
    expect(call).not.toHaveBeenCalled();
  });
});

describe('assistantVaultOptions - what a plugin call hands the base', () => {
  it('carries origin, protection and the write rule; scope only when set', () => {
    expect(assistantVaultOptions(undefined, 'confirm')).toEqual({
      write: 'confirm',
      origin: 'assistant',
      protectAppFolders: true,
      denyList: true,
      suggest: expect.objectContaining({ author: 'Assistant' }),
      given: expect.any(GivenTexts),
    });
    expect(assistantVaultOptions(['docs'], 'off')).toEqual({
      scope: ['docs'],
      write: 'off',
      origin: 'assistant',
      protectAppFolders: true,
      denyList: true,
      suggest: expect.objectContaining({ author: 'Assistant' }),
      given: expect.any(GivenTexts),
    });
  });

  it('passes files and onChange through only when set', () => {
    const files = [{ vaultId: 'v1', path: 'note.md' }];
    const onChange = () => undefined;
    expect(assistantVaultOptions(undefined, 'confirm', { files })).toMatchObject({ files });
    expect(assistantVaultOptions(undefined, 'confirm', { files: [] })).not.toHaveProperty('files');
    expect(assistantVaultOptions(undefined, 'confirm', { onChange })).toMatchObject({ onChange });
  });

  it('req-675: always cuts the suggestions per change, and passes what the caller leaves out', () => {
    expect(assistantVaultOptions(undefined, 'confirm').suggest).toMatchObject({ author: 'Assistant' });
    expect(assistantVaultOptions(undefined, 'confirm', { exclude: ['vault_comment_add'] })).toMatchObject({ exclude: ['vault_comment_add'] });
    expect(assistantVaultOptions(undefined, 'confirm', { exclude: [] })).not.toHaveProperty('exclude');
  });
});

describe('req-611: repoTools (SDK 1.111)', () => {
  const repoHarness = (repos: { name: string; root: string }[]) => {
    const run = vi.fn(async (name: string) => `repo ran ${name}`);
    const deps = {
      appConfig: { get: () => ({ assistant: { name: '' }, llm: { enabled: true }, tools: defaultToolsConfig() }) },
      llm: { chat: async (_m: unknown, options: LlmChatOptions) => ({ text: 'ok', options }), capabilities: () => ({}) },
      llmTasks: { run: <T>(_t: string | undefined, fn: (signal: AbortSignal) => Promise<T>) => fn(new AbortController().signal) },
      vaultManager: { listVaults: () => [], getActiveVaultId: () => 'active' },
      readPoint: NO_GATE,
      repoTools: { tools: { specs: (r: readonly unknown[]) => (r.length === 0 ? [] : [spec('repo_list'), spec('repo_grep')]), run }, repositories: () => repos },
    };
    return { llm: buildLlmContext(deps as never), run };
  };

  it('offers the repository tools only to a call that opts in and a workspace that has a repository, and runs them there', async () => {
    const withRepo = repoHarness([{ name: 'game', root: 'C:/game' }]);
    expect(withRepo.llm.toolSpecs({}).map((s) => s.name)).toEqual([]);
    expect(withRepo.llm.toolSpecs({ repoTools: true }).map((s) => s.name)).toEqual(['repo_list', 'repo_grep']);
    expect(repoHarness([]).llm.toolSpecs({ repoTools: true })).toEqual([]);
  });
});

describe('req-883: registered tool groups (SDK 1.163)', () => {
  it('offers the groups a call names, after the plugin\'s own tools, and runs them there', async () => {
    const tools = new ConversationTools();
    tools.register('tickets', { group: 'tickets.crew', writes: false, specs: () => [spec('crew_a'), spec('own')], call: async (name) => `group ran ${name}` });
    let seen: LlmChatOptions | undefined;
    const deps = {
      appConfig: { get: () => ({ assistant: { name: '' }, llm: { enabled: true }, tools: defaultToolsConfig() }) },
      llm: { chat: async (_m: unknown, options: LlmChatOptions) => ((seen = options), { text: 'ok' }), capabilities: () => ({}) },
      llmTasks: { run: <T>(_t: string | undefined, fn: (signal: AbortSignal) => Promise<T>) => fn(new AbortController().signal) },
      vaultManager: { listVaults: () => [], getActiveVaultId: () => 'active' },
      readPoint: NO_GATE,
      conversationTools: tools,
    };
    const llm = buildLlmContext(deps as never);
    expect(llm.toolSpecs({}).map((s) => s.name)).toEqual([]);
    const own = { tools: [spec('own')], onToolCall: async () => 'own ran' };
    expect(llm.toolSpecs({ ...own, toolGroups: 'all' }).map((s) => s.name)).toEqual(['own', 'crew_a']);
    await llm.chat([], { ...own, toolGroups: ['tickets.crew'] });
    expect(await seen?.onToolCall?.('crew_a', '{}')).toBe('group ran crew_a');
    expect(await seen?.onToolCall?.('own', '{}')).toBe('own ran');
  });

  it('a writing group rides only while the call reaches a vault and vault writing is auto — never under confirm or off (review)', () => {
    const tools = new ConversationTools();
    tools.register('p', { group: 'p.write', writes: true, specs: () => [spec('p_write')], call: async () => 'written' });
    const llmOf = (write: 'off' | 'confirm' | 'auto') =>
      buildLlmContext(
        {
          appConfig: { get: () => ({ assistant: { name: '' }, llm: { enabled: true }, tools: { ...defaultToolsConfig(), vault: { write } } }) },
          llm: { chat: async () => ({ text: 'ok' }), capabilities: () => ({}) },
          llmTasks: { run: <T>(_t: string | undefined, fn: (signal: AbortSignal) => Promise<T>) => fn(new AbortController().signal) },
          vaultManager: { listVaults: () => [], getActiveVaultId: () => 'active' },
          readPoint: NO_GATE,
          conversationTools: tools,
        } as never,
      );
    const names = (write: 'off' | 'confirm' | 'auto', scope: readonly string[]) =>
      llmOf(write)
        .toolSpecs({ toolGroups: 'all', vaultToolsScope: scope })
        .map((s) => s.name)
        .filter((name) => name === 'p_write');
    expect(names('auto', ['active'])).toEqual(['p_write']);
    expect(names('auto', [])).toEqual([]);
    expect(names('confirm', ['active'])).toEqual([]);
    expect(names('off', ['active'])).toEqual([]);
    // ADR-0141 rule 3: a group's call is not asked, so it never rides a conversation that read Private.
    const bound = llmOf('auto').toolSpecs({ toolGroups: 'all', vaultToolsScope: ['active'], vaultToolsBound: () => true });
    expect(bound.map((s) => s.name)).not.toContain('p_write');
  });

  it('ADR-0141 rule 3: a writing group offered while unbound does not run once the conversation is bound', async () => {
    const tools = new ConversationTools();
    tools.register('p', { group: 'p.write', writes: true, specs: () => [spec('p_write')], call: async () => 'written' });
    let seen: LlmChatOptions | undefined;
    let bound = false;
    const llm = buildLlmContext(
      {
        appConfig: { get: () => ({ assistant: { name: '' }, llm: { enabled: true }, tools: { ...defaultToolsConfig(), vault: { write: 'auto' } } }) },
        llm: { chat: async (_m: unknown, options: LlmChatOptions) => ((seen = options), { text: 'ok' }), capabilities: () => ({}) },
        llmTasks: { run: <T>(_t: string | undefined, fn: (signal: AbortSignal) => Promise<T>) => fn(new AbortController().signal) },
        vaultManager: { listVaults: () => [], getActiveVaultId: () => 'active' },
        readPoint: NO_GATE,
        conversationTools: tools,
      } as never,
    );
    await llm.chat([], { toolGroups: 'all', vaultToolsScope: ['active'], vaultToolsBound: () => bound });
    expect(await seen?.onToolCall?.('p_write', '{}')).toBe('written');
    bound = true;
    expect(await seen?.onToolCall?.('p_write', '{}')).toBe(GROUP_BOUND);
  });
});

describe('req-675: vaultToolsExclude (SDK 1.110)', () => {
  it('hands the vault set what the call leaves out', async () => {
    const h = harness();
    await h.llm.chat([], { vaultTools: true, vaultToolsExclude: ['vault_comment_add'] });
    expect(h.offered[0]).toMatchObject({ exclude: ['vault_comment_add'] });
  });
});

describe('the names of the tools', () => {
  it('keeps the names of the repository and web tools for Drey, offered in the call or not', async () => {
    const h = harness();
    await h.llm.chat([], { tools: ['repo_read', 'git_log', 'web_fetch', 'web_search', 'mine'].map(spec), onToolCall: async () => '' });
    expect(h.sent[0]?.tools?.map((tool) => tool.name)).toEqual(['mine']);
  });

  it('runs no tool of a running answer once Drey closes', async () => {
    let closing = false;
    const h = harness({ closing: () => closing });
    const own = vi.fn(async () => 'ran');
    await h.llm.chat([], { vaultTools: true, externalTools: true, tools: [spec('mine')], onToolCall: own });
    closing = true;
    for (const name of ['mine', 'vault_write', 'web_fetch']) {
      expect(await h.sent[0]!.onToolCall!(name, '{}')).toContain('Drey is closing');
    }
    expect(own).not.toHaveBeenCalled();
  });
});

describe('req-698: vaultToolsAuthor and model (SDK 1.127)', () => {
  it('signs the call\'s comments and suggestions with the author it names, else with the name in force', async () => {
    const h = harness();
    await h.llm.chat([], { vaultTools: true, vaultToolsAuthor: 'Architecture review' });
    expect(h.offered[0]).toMatchObject({ author: 'Architecture review', suggest: { author: 'Architecture review' } });
    await h.llm.chat([], { vaultTools: true });
    expect(h.offered.at(-1)).not.toHaveProperty('author');
    expect(h.offered.at(-1)?.suggest?.author).toBe('Assistant');
  });

  it('hands the provider the model the call names, and nothing when it names none', async () => {
    const h = harness();
    await h.llm.chat([], { model: 'glm-4.6' });
    await h.llm.chat([], { model: '  ' });
    await h.llm.chat([], {});
    expect(h.sent[0]).toMatchObject({ model: 'glm-4.6' });
    expect(h.sent[1]).not.toHaveProperty('model');
    expect(h.sent[2]).not.toHaveProperty('model');
  });
});

describe('buildVaultContext - the ctx.vault of a plugin', () => {
  function vaultHarness(unsavedOpenDocs?: () => Promise<{ vaultId: string; path: string; content: string; dirty: boolean }[] | null>) {
    const announcer = {
      announceExternal: vi.fn(),
      announceFullRefresh: vi.fn(),
      announceOutsideVaults: vi.fn(),
    };
    const vaultManager = {
      listVaults: vi.fn(async () => [{ id: 'v1', name: 'V', active: true }]),
      readFile: vi.fn(async () => ({ content: 'body' })),
      writeFile: vi.fn(async () => 42),
      resolveVaultId: vi.fn((id?: string | null) => id ?? 'active'),
      deleteEntry: vi.fn(async () => ({ trashed: true })),
      saveAsset: vi.fn(async () => 'attachments/x.png'),
      listFiles: vi.fn(async () => ['note.md']),
      listMarkdownFiles: vi.fn(async () => ['note.md']),
      readReviewSidecar: vi.fn(async (notePath: string): Promise<string | null> => SIDECARS[notePath] ?? null),
      resolveAssetPath: vi.fn(() => null),
      pickSavePath: vi.fn(async () => null),
    };
    let subscribed: ((event: unknown) => void) | null = null;
    const confirmWrite = vi.fn(async (request: { path: string }) => request.path === 'ok.md');
    const managedVaults = new ManagedVaults();
    const documentRoutes = new DocumentRoutes();
    const registerVaultAt = vi.fn(async (folderPath: string): Promise<{ id: string; name: string; path: string }> => ({
      id: 'v9',
      name: 'Registered',
      path: folderPath,
    }));
    const ctx = buildVaultContext(
      'my-plugin',
      {
        vaultManager: vaultManager as never,
        readPoint: NO_GATE,
        vaultAnnouncer: () => announcer as never,
        confirmWrite,
        managedVaults,
        documentRoutes,
        registerVaultAt: registerVaultAt as never,
        peekOpenDoc: async (vaultId: string, path: string) => (vaultId === 'active' && path === 'daily/open.md' ? { content: 'mine', dirty: true } : null),
        applyOpenDoc: async (vaultId, path, change, origin) => (path === 'daily/open.md' && change.before === 'mine' && change.after === 'next' && vaultId === 'active' && origin === 'my-plugin' ? 'saved' : 'refused'),
        unsavedOpenDocs,
        ensureDailyNote: async (date: string) => ({ vaultId: 'v1', path: `daily/${date}.md`, created: date === '2026-12-02' }),
      },
      'My Plugin',
      (cb: (event: VaultChangeEvent) => void) => {
        subscribed = cb as never;
        return () => {
          subscribed = null;
        };
      },
    );
    return { ctx, vaultManager, announcer, confirmWrite, managedVaults, documentRoutes, registerVaultAt, subscribed: () => subscribed };
  }

  it('openCommentCount counts the open threads of the sidecar of a note that wait on Pia (one ends with her reply, one is a new owner thread); none, unreadable or no note is 0 (SDK 1.105, req-654a)', async () => {
    const h = vaultHarness();
    await expect(h.ctx.openCommentCount('a.md', { vaultId: 'v1' })).resolves.toBe(1);
    expect(h.vaultManager.readReviewSidecar).toHaveBeenCalledWith('a.md', 'v1');
    await expect(h.ctx.openCommentCount('pia-last.md')).resolves.toBe(0);
    await expect(h.ctx.openCommentCount('owner-replied.md')).resolves.toBe(1);
    await expect(h.ctx.openCommentCount('none.md')).resolves.toBe(0);
    await expect(h.ctx.openCommentCount('broken.md')).resolves.toBe(0);
    await expect(h.ctx.openCommentCount('picture.png')).resolves.toBe(0);
  });

  it('waitingProposals says nothing where none waits, no comment file can be read or the file carries none (SDK 1.244)', async () => {
    const h = vaultHarness();
    for (const path of ['a.md', 'none.md', 'broken.md', 'picture.png']) {
      await expect(h.ctx.waitingProposals(path, { vaultId: 'v1', text: 'body' })).resolves.toBeNull();
    }
  });

  it('reads and writes with the plugin id as the history origin', async () => {
    const h = vaultHarness();
    await expect(h.ctx.read('a.md', { vaultId: 'v1' })).resolves.toBe('body');
    expect(h.vaultManager.readFile).toHaveBeenCalledWith('a.md', 'v1');
    await expect(h.ctx.writeAnnounced('a.md', 'new', { vaultId: 'v1' })).resolves.toBe(42);
    expect(h.vaultManager.writeFile).toHaveBeenCalledWith('a.md', 'new', 'v1', { origin: 'my-plugin' });
  });

  it('writeAnnounced resolves the vault and announces the changed path', async () => {
    const h = vaultHarness();
    await expect(h.ctx.writeAnnounced('chat/x.md', 'hi')).resolves.toBe(42);
    expect(h.vaultManager.resolveVaultId).toHaveBeenCalledWith(undefined);
    expect(h.vaultManager.writeFile).toHaveBeenCalledWith('chat/x.md', 'hi', 'active', {
      origin: 'my-plugin',
    });
    expect(h.announcer.announceExternal).toHaveBeenCalledWith({
      vaultId: 'active',
      changedPaths: ['chat/x.md'],
      deletedPaths: [],
    });
  });

  it('delete answers whether it trashed and announces the deletion', async () => {
    const h = vaultHarness();
    await expect(h.ctx.delete('old.md', { vaultId: 'v1' })).resolves.toBe(true);
    expect(h.announcer.announceExternal).toHaveBeenCalledWith({
      vaultId: 'v1',
      changedPaths: [],
      deletedPaths: ['old.md'],
    });
  });

  it('unsavedTabs names the unsaved tabs without their text, and null when no editor answered', async () => {
    const answered = vaultHarness(async () => [{ vaultId: 'v1', path: 'a.md', content: 'typed', dirty: true }]);
    await expect(answered.ctx.unsavedTabs()).resolves.toEqual([{ vaultId: 'v1', path: 'a.md' }]);
    await expect(vaultHarness(async () => null).ctx.unsavedTabs()).resolves.toBeNull();
    await expect(vaultHarness().ctx.unsavedTabs()).resolves.toBeNull();
  });

  it('openTab answers the open buffer and whether it is dirty (SDK 1.93)', async () => {
    const h = vaultHarness();
    await expect(h.ctx.openTab('daily/open.md')).resolves.toEqual({ content: 'mine', dirty: true });
    await expect(h.ctx.openTab('daily/closed.md')).resolves.toBeNull();
  });

  it('writeOpenTab changes the open tab under the plugin\'s name, only from the text it was read with (SDK 1.207)', async () => {
    const h = vaultHarness();
    await expect(h.ctx.writeOpenTab('daily/open.md', { before: 'mine', after: 'next' })).resolves.toBe('saved');
    await expect(h.ctx.writeOpenTab('daily/closed.md', { before: 'mine', after: 'next' })).resolves.toBe('refused');
  });

  it('ensureDailyNote is the base daily-note path, passed through (SDK 1.115, req-680)', async () => {
    const h = vaultHarness();
    await expect(h.ctx.ensureDailyNote('2026-12-02')).resolves.toEqual({ vaultId: 'v1', path: 'daily/2026-12-02.md', created: true });
    await expect(h.ctx.ensureDailyNote('2026-12-01')).resolves.toEqual({ vaultId: 'v1', path: 'daily/2026-12-01.md', created: false });
  });

  it('confirmWrite marks the request as an assistant overwrite', async () => {
    const h = vaultHarness();
    await expect(h.ctx.confirmWrite({ path: 'ok.md' } as never)).resolves.toBe(true);
    expect(h.confirmWrite).toHaveBeenCalledWith({ path: 'ok.md', mode: 'overwrite', origin: 'assistant' }, undefined);
    await expect(h.ctx.confirmWrite({ path: 'no.md' } as never)).resolves.toBe(false);
  });

  it('confirmWrite answers false when no bridge is wired', async () => {
    const ctx = buildVaultContext(
      'my-plugin',
      {
        vaultManager: {} as never,
        readPoint: NO_GATE,
        vaultAnnouncer: () => null as never,
        confirmWrite: undefined,
        managedVaults: new ManagedVaults(),
        documentRoutes: new DocumentRoutes(),
        registerVaultAt: (async (folderPath: string) => folderPath) as never,
      },
      'My Plugin',
      () => () => undefined,
    );
    await expect(ctx.confirmWrite({ path: 'x.md' } as never)).resolves.toBe(false);
  });

  it('register hands the folder to the composed registration round', async () => {
    const h = vaultHarness();
    await expect(h.ctx.register('E:/projects/drey')).resolves.toMatchObject({
      id: 'v9',
      name: 'Registered',
      path: 'E:/projects/drey',
    });
    expect(h.registerVaultAt).toHaveBeenCalledWith('E:/projects/drey');
  });

  it('markManaged claims under the manifest name; null clears the claim', () => {
    const h = vaultHarness();
    expect(h.ctx.managedBy('v1')).toBeNull();
    h.ctx.markManaged('v1');
    expect(h.managedVaults.managedBy('v1')).toBe('My Plugin');
    expect(h.ctx.managedBy('v1')).toBe('My Plugin');
    // The claim follows detection: moving it leaves nothing behind.
    h.ctx.markManaged('v2');
    expect(h.managedVaults.managedBy('v1')).toBeNull();
    expect(h.managedVaults.managedBy('v2')).toBe('My Plugin');
    h.ctx.markManaged(null);
    expect(h.ctx.managedBy('v2')).toBeNull();
  });

  it('routeDocuments claims documents under the manifest name; the unsubscribe drops only that route', () => {
    const h = vaultHarness();
    const route = { owns: (_v: string, p: string) => p.startsWith('tickets/'), save: vi.fn() };
    const off = h.ctx.routeDocuments(route);
    expect(h.documentRoutes.routeFor('v1', 'tickets/a.md')).toMatchObject({ label: 'My Plugin' });
    expect(h.documentRoutes.refusal('v1', 'tickets/a.md')).toContain('managed by My Plugin');
    expect(h.documentRoutes.refusal('v1', 'notes/a.md')).toBeNull();
    off();
    expect(h.documentRoutes.routeFor('v1', 'tickets/a.md')).toBeNull();
  });

  it('announceChanges sends an empty round as a full refresh', () => {
    const h = vaultHarness();
    h.ctx.announceChanges({ vaultId: 'v1' });
    expect(h.announcer.announceFullRefresh).toHaveBeenCalledWith('v1');
    expect(h.announcer.announceExternal).not.toHaveBeenCalled();
  });

  it('announceChanges hands moved files on, also with a full refresh', () => {
    const h = vaultHarness();
    const movedPaths = [{ from: 'a.md', to: 'b/a.md' }];
    h.ctx.announceChanges({ vaultId: 'v1', changedPaths: ['b/a.md'], deletedPaths: ['a.md'], movedPaths });
    expect(h.announcer.announceExternal).toHaveBeenCalledWith(expect.objectContaining({ moved: movedPaths }));
    h.ctx.announceChanges({ vaultId: 'v1', changedPaths: [], movedPaths });
    expect(h.announcer.announceFullRefresh).toHaveBeenCalledWith('v1', false, movedPaths);
  });

  it('announceChanges splits notes from other files', () => {
    const h = vaultHarness();
    h.ctx.announceChanges({
      vaultId: 'v1',
      changedPaths: ['a.md', 'b.png'],
      deletedPaths: ['c.md', 'd.pdf'],
    });
    expect(h.announcer.announceExternal).toHaveBeenCalledWith({
      vaultId: 'v1',
      changedPaths: ['a.md'],
      deletedPaths: ['c.md'],
      otherPaths: ['b.png', 'd.pdf'],
    });
  });

  it('D-308: announceFileChanges hands absolute paths outside the vaults to the renderer push only', () => {
    const h = vaultHarness();
    h.ctx.announceFileChanges({ changedPaths: ['E:\\store\\T-1.md'] });
    expect(h.announcer.announceOutsideVaults).toHaveBeenCalledWith({ changedPaths: ['E:\\store\\T-1.md'], deletedPaths: [] });
    expect(h.announcer.announceExternal).not.toHaveBeenCalled();
    expect(h.announcer.announceFullRefresh).not.toHaveBeenCalled();
  });

  it('hands the change callback to onChanged and unsubscribes', () => {
    const h = vaultHarness();
    const cb = () => undefined;
    const unsub = h.ctx.onChanged(cb);
    expect(h.subscribed()).toBe(cb);
    unsub();
    expect(h.subscribed()).toBeNull();
  });

  it('lists vaults and markdown files through the manager', async () => {
    const h = vaultHarness();
    await expect(h.ctx.listVaults()).resolves.toEqual([{ id: 'v1', name: 'V', active: true }]);
    await expect(h.ctx.listMarkdownFiles({ vaultId: 'v1' })).resolves.toEqual(['note.md']);
    expect(h.vaultManager.listMarkdownFiles).toHaveBeenCalledWith('v1', undefined);
    await h.ctx.listMarkdownFiles({ vaultId: 'v1', under: 'chats' });
    expect(h.vaultManager.listMarkdownFiles).toHaveBeenLastCalledWith('v1', 'chats');
  });
});
