/* eslint-disable @typescript-eslint/no-restricted-imports -- the spec stands in for the host with its plugins: their real tool lists */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ dialog: {}, webContents: { fromId: () => undefined }, utilityProcess: {} }));

import type { MainPluginContext } from '../../shared/plugin-api';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { RepoTools, type RepoHost } from '../../shared/repo-tools';
import { VaultTools, type ToolVault, type VaultToolDeps } from '../../shared/vault-tools';
import { TERMINAL_NAME, TERMINAL_TEXT } from '../../test-support/terminal-words';
import terminal from '../../plugins/terminal/main/index';
import { BUILD_SPEC } from '../../plugins/assistant/main/build-tool';
import { crewRequestSpec } from '../../plugins/assistant/main/crew-tool';
import { NEEDS_WEB_SPEC } from '../../plugins/assistant/main/needs-web-tool';
import { QUESTION_SPEC } from '../../plugins/assistant/main/question-tool';
import { TASKS_LIST_SPEC } from '../../plugins/assistant/main/tasks-tool';
import { createTemplateTools, type TemplateToolsPort } from '../../plugins/assistant/main/template-tools';
import { proposeViewSpec } from '../../plugins/assistant/main/view-tool';
import { BLENDER_TOOLS } from '../../plugins/blender-bridge/shared/tools';
import { ConversationTools, registerToolGroup } from '../conversation';
import { AssistantToolbox } from '../mcp-client';
import { createVaultMcpServer, PluginMcpTools } from '../mcp';
import { callTools, type ToolDeps } from './call-tools';

/**
 * No model touches a terminal (ADR-0122): the Terminal plugin offers its functions to its own panel and nowhere else,
 * and nothing a model is offered, in a call or over MCP, is one of them. Everything is read where Drey registers it;
 * Crew's tools have a spec of their own beside them.
 */
interface Offered {
  readonly name: string;
  readonly description?: string;
}

const root = process.cwd();
const conversationTools = new ConversationTools();
const mcpTools = new PluginMcpTools(() => undefined);
const vault = { listVaults: () => [{ id: 'v', name: 'V', exists: true }], getActiveVaultId: () => 'v', getActiveVaultPath: () => 'v' } as unknown as ToolVault;
const vaultTools = new VaultTools({ vault, getSearchProvider: () => null, getTaskProvider: () => ({}), getConfig: () => ({ mcp: { yolo: true } }) } as unknown as VaultToolDeps);
/** The channels the Terminal plugin answers its own panel on, and what else of its context it touched. */
const channels: string[] = [];
const touched = new Set<string>();

const recording = (): MainPluginContext => {
  const parts: Record<string, unknown> = {
    pluginId: 'terminal',
    app: { userRoot: join(root, 'nowhere'), onMainWindowCreated: () => () => undefined, onWillQuit: () => () => undefined, registerQuitGuard: () => () => undefined },
    ipc: { handle: (channel: string) => void channels.push(channel), emit: () => undefined, emitTo: () => undefined },
    terminal: { registerCommandRunner: () => () => undefined },
    tools: { register: (provider: never) => registerToolGroup({ tools: conversationTools, mcp: mcpTools, caller: () => undefined }, 'terminal', provider) },
    mcp: { registerTools: (provider: never) => mcpTools.register('terminal', provider) },
    config: { get: () => Promise.resolve(undefined) },
    vault: { listVaults: () => Promise.resolve([]) },
    i18n: { t: (key: string) => key },
    log: () => undefined,
  };
  return new Proxy(parts, {
    get: (target, part: string) => {
      touched.add(part);
      return target[part] ?? new Proxy(() => () => undefined, { get: () => () => () => undefined });
    },
  }) as unknown as MainPluginContext;
};

beforeAll(async () => {
  await terminal.activate(recording());
});

/** Everything one call of a model can be offered: every option on, every group registered. */
function inACall(): readonly Offered[] {
  const config = structuredClone(DEFAULT_APP_CONFIG);
  config.tools.webFetch.enabled = true;
  config.tools.vault.write = 'auto';
  const facts = { panels: [], kinds: [], side: { min: 1 }, bottom: { min: 1, panelMin: 1 }, columns: 1 };
  const own = [...createTemplateTools({ templatesDir: () => 'templates' } as unknown as TemplateToolsPort).specs, TASKS_LIST_SPEC, QUESTION_SPEC, BUILD_SPEC, crewRequestSpec(true), proposeViewSpec(facts), NEEDS_WEB_SPEC, ...BLENDER_TOOLS];
  const deps = {
    appConfig: { get: () => config },
    vaultManager: { listVaults: () => [{ id: 'v', name: 'v', path: '/v', exists: true, active: true }], getActiveVaultId: () => 'v' },
    vaultTools,
    readPoint: { access: () => undefined },
    repoTools: { tools: new RepoTools({} as RepoHost), repositories: () => [{ name: 'game', root: 'C:/game' }] },
    conversationTools,
    assistantToolbox: new AssistantToolbox(() => config, { tools: () => [] , toolSpecs: () => [], specs: () => [] } as never, async () => false as never, { pages: { fetch: async () => '', askOwner: async () => '', hasTabs: false } } as never),
  } as unknown as ToolDeps;
  const options = { tools: own, vaultTools: true, vaultToolsScope: ['v'], repoTools: true, toolGroups: 'all' as const, externalTools: true };
  return callTools(deps, options, { companion: { readOnlyPaths: () => [] }, reader: { readsPrivate: true } }).merged;
}

/** What a connected program lists on Drey's MCP server. */
async function overMcp(): Promise<readonly Offered[]> {
  const client = new Client({ name: 'spec', version: '1' });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createVaultMcpServer(vaultTools, '1', mcpTools).connect(far), client.connect(near)]);
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

describe('no model touches a terminal', () => {
  it('the Terminal plugin answers its own panel and registers no tool', () => {
    expect(channels).toEqual(expect.arrayContaining(['spawn', 'write']));
    expect([...touched].filter((part) => ['tools', 'mcp', 'companion', 'conversations', 'llm'].includes(part))).toEqual([]);
  });

  it.each([
    ['a call with every tool Drey has', inACall, ['vault_read', 'repo_read', 'web_fetch', 'tasks_list', 'question']],
    ["Drey's MCP server", overMcp, ['vault_read']],
  ])('%s offers none of its functions', async (_where, list, expected) => {
    const offered = await list();
    const names = offered.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(expected));
    expect(names.filter((name) => TERMINAL_NAME.test(name) || channels.includes(name))).toEqual([]);
    expect(offered.filter((tool) => TERMINAL_TEXT.test(tool.description ?? '')).map((tool) => tool.name)).toEqual([]);
  });

  it('knows every plugin that registers tools: a new one is added to the lists above', () => {
    const registering = /\bctx\.(tools\.register|mcp\.registerTools)\(/;
    const plugins = readdirSync(join(root, 'plugins'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const found = plugins.filter((id) => {
      const main = join(root, 'plugins', id, 'main');
      const files = (() => {
        try {
          return readdirSync(main, { recursive: true, encoding: 'utf8' });
        } catch {
          return [];
        }
      })();
      return files.some((file) => /(?<!\.spec)\.ts$/.test(file) && registering.test(readFileSync(join(main, file), 'utf8')));
    });
    expect(found.filter((id) => id !== 'tickets')).toEqual([]);
  });
});
