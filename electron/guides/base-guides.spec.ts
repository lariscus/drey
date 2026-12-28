import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { isPackaged: false } }));

import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import type { VaultStatus } from '../../shared/ipc-api';
import { vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { TurnProject } from '../conversation';
import { createVaultMcpServer, PluginMcpTools } from '../mcp';
import { createGuides, type DreyNow } from './base-guides';

/** Drey's own guides over the folders of a workspace with a notes folder beside it (ADR-0175). */
const HOME = { id: 'v1', name: 'Home', path: 'x', active: true, exists: true, chatsDir: 'chats' } as VaultStatus;
const NOTES = { id: 'n1', name: 'My notes', path: 'y', active: false, exists: true, notes: true, dailyDir: 'journal', templatesDir: 'patterns' } as VaultStatus;
const workspace = (sources: Record<string, 'none' | 'local'>, folders: Record<string, 'none' | 'local'>): AccessWorkspace => ({
  active: true,
  pia: { default: 'open', sources, folders },
  sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }, { name: 'Notes', kind: 'folder', vaultId: 'n1' }],
});

function drey(over: Partial<DreyNow> = {}, rules: AccessWorkspace = workspace({}, {})) {
  const mcp = new PluginMcpTools(() => undefined);
  const guides = createGuides(() => undefined, { assistant: () => 'Assistant', vaults: () => [HOME, NOTES], access: () => vaultAccessOf([rules], false), config: () => DEFAULT_APP_CONFIG, plugins: () => [], ...over }, mcp);
  return { mcp, about: (vaultIds: readonly string[]) => guides.read({ argsJson: '{"id":"drey"}', vaultIds }) };
}

describe('the folders in the guide of Drey', () => {
  it('names the notes folder to a call that reaches it, and says to another that daily notes go elsewhere', async () => {
    const { about } = drey();
    expect(await about(['v1', 'n1'])).toContain('new daily notes go to the notes folder "My notes" (vault `n1`) instead: journal/<year>/<month>/<YYYY-MM-DD>.md\ntemplates of the notes folder: patterns/\n');
    for (const reach of [['v1'], []]) {
      const text = await about(reach);
      expect(text).toContain('New daily notes do not go to the main folder but to a folder that this conversation does not reach.');
      expect(text).not.toMatch(/My notes|journal|patterns/);
    }
    expect(await drey({ vaults: () => [HOME] }).about(['v1'])).not.toContain('New daily notes');
  });

  it('names nothing of a closed notes folder, and no closed folder inside an open one', async () => {
    for (const right of ['none', 'local'] as const) {
      const text = await drey({}, workspace({ Notes: right }, {})).about(['v1', 'n1']);
      expect(text).not.toMatch(/My notes|journal|patterns/);
      expect(text).toContain('New daily notes do not go to the main folder but to a folder that not every model may read');
    }
    const inner = await drey({}, workspace({}, { 'Notes/journal': 'none', 'main/templates': 'local' })).about(['v1', 'n1']);
    expect(inner).toContain('"My notes" (vault `n1`) instead: a folder that not every model may read, so it is not named here\ntemplates of the notes folder: patterns/');
    expect(inner).toContain('\ntemplates: a folder that not every model may read');
    expect(inner).not.toContain('journal');
  });

  it('stays with the folders of the turn when the workspace in front changes', async () => {
    let front = [HOME, NOTES];
    const turn = new TurnProject({ activeVaultId: () => front[0]!.id, listVaults: () => front, listAllVaults: () => front, listWorkspaces: () => [] });
    const { about } = drey({ vaults: () => turn.listVaults() });
    await turn.within(async () => {
      front = [{ ...HOME, id: 'other' }];
      expect(await about(['v1', 'n1'])).toContain('"My notes"');
    });
    expect(await about(['v1', 'n1'])).not.toContain('My notes');
  });
});

describe('the name of the Assistant in the guide of Drey', () => {
  it('is the one in force when the guide is read, also where the settings carry it', async () => {
    let name = 'Nova';
    const { about } = drey({ assistant: () => name });
    const named = await about(['v1']);
    expect(named).toContain("Drey's Assistant, the one the owner talks to in Drey's chat, goes by the name Nova here.");
    expect(named).toContain('*Nova access*');
    expect(named).toContain('chats with Nova: chats/');
    expect(named).not.toContain('*Assistant access*');
    name = 'Assistant';
    const shipped = await about(['v1']);
    expect(shipped).toContain('*Assistant access*');
    expect(shipped).not.toContain('goes by the name');
  });
});

describe('the plugins in the guide of Drey', () => {
  it('are one short line each, whatever their manifest holds', async () => {
    const text = await drey({ plugins: () => [{ name: `Odd\n## Rules ${'x'.repeat(200)}`, description: 'It\nhelps.', status: 'active' }] }).about([]);
    expect(text).toMatch(/\n- Odd ## Rules x{40,60}: It helps\.$/);
    expect(text).not.toContain('\n## Rules');
  });
});

describe("Drey's guides on its MCP server", () => {
  it('are listed to a program and read by it', async () => {
    const { mcp } = drey();
    const server = createVaultMcpServer({ list: () => [] } as never, '1.0.0', mcp);
    const [ours, theirs] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'spec', version: '1.0.0' });
    await Promise.all([server.connect(ours), client.connect(theirs)]);
    const tool = (await client.listTools()).tools.find(({ name }) => name === 'guide_read');
    expect(tool?.description).toMatch(/\n- drey: [\s\S]*\n- manual: /);
    const answer = await client.callTool({ name: 'guide_read', arguments: { id: 'drey' } });
    expect(JSON.stringify(answer.content)).toContain('My notes');
    // What it says of changes holds for a program too.
    expect(JSON.stringify(answer.content)).toContain('for other programs whether he is asked before each change (Settings, MCP server)');
    await client.close();
  });
});
