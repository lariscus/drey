import { beforeEach, describe, expect, it } from 'vitest';
import { firstProfiles, newProfile, type AppConfig } from '../../shared/app-config';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import type { TurnRequest } from '../../shared/conversation';
import { ConversationTurns } from './conversation-turns';
import { TurnProfiles } from './turn-profile';

const SONNET = { source: 'crew', model: 'sonnet', name: 'Sonnet 5.5' };

describe('the profile of a running turn (ADR-0204)', () => {
  let config: AppConfig;
  const profiles = new TurnProfiles({ settings: () => config, pluginModel: ({ model }) => (model === 'sonnet' ? { ...SONNET, contextTokens: 9 } : null) });
  const proofreader = () => config.profiles.all['p2']!;

  beforeEach(() => {
    config = structuredClone({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, provider: 'anthropic', model: 'opus' }, profiles: firstProfiles('auto') });
    config.tools.webSearch.enabled = true;
    config.profiles.all['p2'] = { ...newProfile('Proofreader'), model: { provider: 'anthropic', baseUrl: '', model: 'haiku' } };
  });

  it('its model and its rights are the settings of whoever asks in the turn, and of nobody outside', async () => {
    const seen = await profiles.within({ profile: 'p2' }, async () => {
      await Promise.resolve();
      const { llm, tools } = profiles.get();
      return [llm.model, tools.vault.write, tools.webSearch.enabled, profiles.mayUse('demo')];
    });
    expect(seen).toEqual(['haiku', 'confirm', false, false]);
    expect([profiles.get().llm.model, profiles.mayUse('demo')]).toEqual(['opus', true]);
    expect(await profiles.within({}, async () => [profiles.get().llm.model, profiles.get().tools.webSearch.enabled, profiles.mayUse('demo')])).toEqual(['opus', true, true]);
  });

  it('a model picked for the chat answers with the rights of the profile, and a plugin’s is taken as it is now', async () => {
    await profiles.within({ profile: 'p2', model: 'plugin:crew/sonnet' }, async () => {
      expect(profiles.get().llm.pluginModel).toEqual({ ...SONNET, contextTokens: 9 });
      expect(profiles.get().tools.vault.write).toBe('confirm');
    });
  });

  it('a running turn keeps its model, and its tools stop once a right is taken away or the profile is deleted', async () => {
    await profiles.within({ profile: 'p2' }, async () => {
      const taken = profiles.watch();
      proofreader().model = null;
      proofreader().rights.web = true;
      expect([profiles.get().llm.model, taken()]).toEqual(['haiku', null]);
      proofreader().rights.notes = 'off';
      expect(taken()).toContain('Proofreader');
      expect(profiles.get().tools.vault.write).toBe('off');
      delete config.profiles.all['p2'];
      expect([profiles.get().llm.model, taken()]).toEqual(['haiku', expect.stringContaining('took rights away')]);
    });
  });

  it('a profile that is gone, or whose provider is no longer connected, answers nothing and says so', async () => {
    const run = (profile: string) => profiles.within({ profile }, async () => 'ran');
    await expect(run('gone')).rejects.toThrow('deleted');
    config.llm.provider = 'lmstudio';
    await expect(run('p2')).rejects.toThrow(/Proofreader.*haiku/);
    // Settings and lists may still ask what it is.
    expect(profiles.as({ profile: 'p2' }).tools.vault.write).toBe('confirm');
  });

  it('a responder’s turn runs with the one it names, also from the phone; a refusal is the error of the turn', async () => {
    const turns = new ConversationTurns(null, () => undefined, (work) => work(), profiles);
    let named = 'p2';
    turns.register({ id: 'pia', servesRemote: true, profileOf: async () => ({ profile: named }), respond: async () => ({ text: profiles.get().llm.model ?? '' }) });
    const turn = (turnId: string): TurnRequest => ({ turnId, conversation: { id: null }, text: 'Hello' });
    const sink = { delta: () => undefined, reasoning: () => undefined, step: () => undefined };
    expect((await turns.runDesk('pia', turn('t1'), sink)).text).toBe('haiku');
    expect((await turns.runRemote('pia', turn('t2'), sink)).text).toBe('haiku');
    named = 'gone';
    expect(await turns.runDesk('pia', turn('t3'), sink)).toMatchObject({ text: '', error: expect.stringContaining('deleted') });
  });
});
