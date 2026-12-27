import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ dialog: {}, webContents: { fromId: () => undefined }, utilityProcess: {} }));

import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { answerText } from '../../shared/llm';
import type { WebPictureQuestion } from '../../shared/plugin-api';
import type { WebPicture } from '../../shared/vault-tools';
import { world } from '../change-steps/direct-write.fixture';
import { AssistantToolbox, type WebPages } from '../mcp-client';
import { KnownAddresses } from '../web-tabs/known-addresses';
import { callTools, type ChatOptions, type ToolDeps } from './call-tools';

/** A chat's call offers a picture of the web for a note only where the owner sees the chat and the web is on (ADR-0190). */
const picture: WebPicture = { bytes: new Uint8Array([1]), ext: 'png', page: 'https://a.example/p', at: new Date(2026, 11, 27), says: () => false, closed: async () => null, show: () => 'drey-asset://web/looked/x/p.png' };
let w: ReturnType<typeof world>;
let asked: WebPictureQuestion[];
beforeEach(() => {
  w = world({ 'a.md': '# A\n' });
  asked = [];
});
afterEach(() => w.close());

function call(options: ChatOptions = {}, enabled = true) {
  const config = structuredClone(DEFAULT_APP_CONFIG);
  Object.assign(config.tools.webFetch, { enabled, approval: 'allow' });
  config.tools.vault.write = 'auto';
  const web: WebPages = {
    pages: { fetch: async () => 'a page', open: async () => 'page', use: async () => 'used', askOwner: async () => '', hasTabs: false },
    own: { list: async () => ({ text: '', sent: false }), read: async () => ({ text: '', sent: false }) },
    use: { use: async () => ({ text: '', sent: false }) }, reads: { begin: () => undefined, answered: () => undefined, bring: () => undefined }, known: new KnownAddresses(),
    pictures: { find: () => 'Error: none', show: async () => '', fetched: (chat) => (chat === 'chats/a.md' ? picture : null) },
  };
  const vaultManager = { listVaults: () => [{ id: 'v', name: 'Notes', path: '/v', exists: true, active: true }], getActiveVaultId: () => 'v' };
  const deps = { appConfig: { get: () => config }, vaultManager, vaultTools: w.tools, readPoint: { access: () => undefined }, assistantToolbox: new AssistantToolbox(() => config, { toolSpecs: () => [] } as never, async () => false, web), log: () => undefined } as unknown as ToolDeps;
  const all: ChatOptions = {
    vaultTools: true, vaultToolsScope: ['v'], vaultToolsChanges: 'write', externalTools: true,
    webTabs: { chat: 'chats/a.md', page: () => undefined, typed: () => [] },
    askForPicture: async (question) => (asked.push(question), true),
    ...options,
  };
  const { run, merged } = callTools(deps, all, { companion: { readOnlyPaths: () => [] }, reader: { readsPrivate: true } });
  return { offers: merged.some(({ name }) => name === 'vault_insert_picture'), run: async (name: string, args: object) => answerText(await run!(name, JSON.stringify(args))) };
}

describe('vault_insert_picture in a chat', () => {
  it('asks him once, also after a page was read', async () => {
    const { run } = call();
    await run('web_fetch', { url: 'https://a.example/p' });
    expect(await run('vault_insert_picture', { path: 'a.md', page: picture.page, picture: 'https://a.example/p.png', caption: 'A' })).toContain('The user pressed Insert');
    expect(asked).toHaveLength(1);
    expect(w.asks).toEqual([]);
    expect(w.text('a.md')).toContain('![A](attachments/p.png)');
  });

  it('is offered to no call that cannot ask him, has no web, or only proposes', () => {
    expect([{}, { askForPicture: undefined }, { webTabs: undefined }, { externalTools: false }, { vaultToolsChanges: undefined }].map((options) => call(options).offers)).toEqual([true, false, false, false, false]);
    expect(call({}, false).offers).toBe(false);
  });
});
