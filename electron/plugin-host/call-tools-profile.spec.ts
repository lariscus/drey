import { beforeEach, describe, expect, it, vi } from 'vitest';
import { firstProfiles, newProfile, type AppConfig } from '../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { answerText } from '../../shared/llm';
// eslint-disable-next-line drey/module-barrel -- the stand-in of the module's own specs
import { abilityHost, tool } from '../abilities/ability-double.spec-support';
import { ConversationTools, TurnProfiles } from '../conversation';
import { callTools, type ToolDeps } from './call-tools';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

/** Rights hold where tools are handed out and where they are called, not only in what the model is told. */
describe('the rights of a profile and the tools of its answer', () => {
  let config: AppConfig;
  const profiles = new TurnProfiles({ settings: () => config, pluginModel: () => null });
  const double = abilityHost({ mayUse: (plugin) => profiles.mayUse(plugin) });
  double.register({ tools: [tool('demo_read'), tool('demo_send', { outside: 'world' })] });
  const conversationTools = new ConversationTools(() => undefined);
  conversationTools.register('demo', { group: 'demo.write', writes: true, specs: () => [{ name: 'demo_write', description: 'For the model.', parameters: { type: 'object', properties: {} } }], call: async () => 'done' });
  conversationTools.register('demo', { group: 'demo', writes: false, specs: () => [{ name: 'demo_group', description: 'For the model.', parameters: { type: 'object', properties: {} } }], call: async () => 'done' });
  const vaults = [{ id: 'v1', name: 'Home', path: 'E:/home', active: true, exists: true, chatsDir: 'chats' }];
  const deps = {
    get appConfig() {
      return { get: () => config };
    },
    turnProfiles: profiles,
    vaultManager: { listVaults: () => vaults, listAllVaults: () => vaults, getActiveVaultId: () => 'v1', resolveVaultId: (id?: string) => id ?? 'v1' },
    readPoint: { readsPrivate: () => true, access: () => undefined },
    abilities: double.host,
    conversationTools,
    turnProject: { listVaults: () => vaults, activeVaultId: () => 'v1', workspaceId: () => 'w1' },
    log: () => undefined,
  } as unknown as ToolDeps;
  const tools = () =>
    callTools(
      deps,
      { toolGroups: ['demo', 'demo.write'], vaultToolsScope: ['v1'], externalTools: true, abilities: { guidesRead: [], pointed: true, onAsk: () => undefined, onDone: () => undefined } },
      { companion: { readOnlyPaths: () => [] }, reader: { readsPrivate: true } },
    );
  const names = () => tools().merged.map(({ name }) => name);

  beforeEach(() => {
    config = structuredClone({ ...DEFAULT_APP_CONFIG, profiles: firstProfiles('auto') });
    config.profiles.all['p2'] = newProfile('Proofreader');
  });

  it('hands out what a plugin adds only where the profile may use it, and what reaches the web only with the web', async () => {
    expect(await profiles.within({}, async () => names())).toEqual(['demo_write', 'demo_group', 'demo_read', 'demo_send']);
    expect(await profiles.within({ profile: 'p2' }, async () => names())).toEqual([]);
    config.profiles.all['p2']!.rights.uses['demo'] = true;
    expect(await profiles.within({ profile: 'p2' }, async () => names())).toEqual(['demo_group', 'demo_read']);
  });

  it('stops what rests on a right he takes away, and nothing else of the answer', async () => {
    await profiles.within({}, async () => {
      const { run } = tools();
      const say = async (name: string) => answerText(await run!(name, '{}'));
      config.profiles.all['pia']!.rights.web = false;
      expect([await say('demo_read'), await say('demo_group'), await say('demo_write')]).toEqual(['done', 'done', 'done']);
      expect(await say('demo_send')).toMatch(/^Error/);
      config.profiles.all['pia']!.rights.notes = 'confirm';
      expect([await say('demo_read'), await say('demo_group')]).toEqual(['done', 'done']);
      expect(await say('demo_write')).toContain('took this right away');
      config.profiles.all['pia']!.rights.uses['demo'] = false;
      expect(await say('demo_read')).toContain('took this right away');
      expect(await say('demo_group')).toContain('took this right away');
    });
  });

  it('without the web a call that reaches it does not run, whatever the caller says', async () => {
    config.profiles.all['p2']!.rights.uses['demo'] = true;
    const said = await profiles.within({ profile: 'p2' }, async () => answerText(await tools().run!('demo_send', '{}')));
    expect(said).toContain('Error');
    expect(double.worldAsked).toEqual([]);
  });
});
