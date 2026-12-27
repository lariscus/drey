import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION, type CommentDocumentSource, type MainPluginContext } from '../../shared/plugin-api';
import { documentHarness, plan, reader, thread } from '../../shared/document-comments.fixture';
import { PluginHost, type PluginHostDeps } from '../plugin-host';
import { createVaultMcpServer } from './server';

vi.mock('electron', () => ({ app: { getVersion: () => '1.0.0', getPath: () => '' }, webContents: { fromId: () => undefined } }));

/** ADR-0163, end to end: a plugin registers a document through its context, and a connected program comments on it over MCP. */
let root = '';
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-comment-documents-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function hostOver(commentDocuments: PluginHostDeps['commentDocuments'], activate: (ctx: MainPluginContext) => void): PluginHost {
  (globalThis as { commentActivate?: unknown }).commentActivate = activate;
  const dir = path.join(root, 'plugins', 'reports');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id: 'reports', name: 'Reports', version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main.cjs' }));
  fs.writeFileSync(path.join(dir, 'main.cjs'), 'exports.default = { activate: globalThis.commentActivate };');
  return new PluginHost({
    commentDocuments,
    builtinRoot: path.join(root, 'plugins'),
    userRoot: path.join(root, 'user'),
    extraRoot: null,
    appConfig: { get: () => ({ plugins: { disabled: [], enabled: [] } }) },
    vaultManager: {},
    managedVaults: { clearPlugin: () => undefined },
    documentRoutes: { clearPlugin: () => undefined },
    getMainWindow: () => null, pluginsFor: () => ({}),
    log: () => undefined,
  } as unknown as PluginHostDeps);
}

it('lets a program read, answer and comment while the plugin runs, and nothing after it', async () => {
  const { tools, registry } = documentHarness([]);
  const kept: unknown[] = [];
  const keep = async (id: string, ...said: unknown[]) => (kept.push([id, ...said]), { kept: true as const, thread: 'n1' });
  const report = plan('r1', 'C:/work/notes/projects', [thread('t1'), thread('draft', { sent: false, text: 'not yet' })]);
  const source: CommentDocumentSource = { list: async () => [report], read: async () => report, add: (id, said) => keep(id, said), reply: (id, to, said) => keep(id, to, said), resolve: (id, ...said) => keep(id, ...said) };
  const host = hostOver(registry, (ctx) => void ctx.comments.registerDocuments(source));
  await host.discoverAndActivate();

  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'program', version: '1' });
  await Promise.all([createVaultMcpServer(tools, '1', undefined, () => reader('Claude Code')).connect(ours), client.connect(theirs)]);
  const call = async (name: string, args: Record<string, unknown>): Promise<string> =>
    ((await client.callTool({ name, arguments: args })).content as { text: string }[]).map(({ text }) => text).join('\n');

  expect(await call('vault_comments', {})).toContain('reports://r1: Plan r1 (1 open thread)');
  expect(await call('vault_comments', { path: 'reports://r1' })).not.toContain('not yet');
  expect(await call('vault_comment_reply', { path: 'reports://r1', thread: 't1', text: 'Yes.' })).toBe('Replied in thread t1 on reports://r1 as Claude Code.');
  expect(await call('vault_comment_add', { path: 'reports://r1', quote: 'First the handle', text: 'Then?' })).toContain('as Claude Code.');
  expect(kept).toEqual([
    ['r1', 't1', { author: 'Claude Code', text: 'Yes.', by: 'program' }],
    ['r1', { part: 'steps', heading: 'Steps', quote: 'First the handle', author: 'Claude Code', text: 'Then?', by: 'program' }],
  ]);

  await host.deactivateAll();
  expect(await call('vault_comments', { path: 'reports://r1' })).toContain('no document "reports://r1" takes comments from you');
  await client.close();
});
