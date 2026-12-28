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
    await profiles.within({ profile: 'p2', model: { id: 'plugin:crew/sonnet' } }, async () => {
      expect(profiles.get().llm.pluginModel).toEqual({ ...SONNET, contextTokens: 9 });
      expect(profiles.get().tools.vault.write).toBe('confirm');
    });
  });

  it('a running turn keeps its model, and loses exactly what he takes away; deleted, all of it', async () => {
    const lost = () => [profiles.lost('web', 't'), profiles.lost({ notes: 'any' }, 't'), profiles.lost({ notes: 'unasked' }, 't'), profiles.lost({ use: 'demo' }, 't')].map((why) => why !== null);
    Object.assign(proofreader().rights, { notes: 'auto', web: true, uses: { demo: true } });
    expect(lost()).toEqual([false, false, false, false]);
    await profiles.within({ profile: 'p2' }, async () => {
      proofreader().model = null;
      expect([profiles.get().llm.model, ...lost()]).toEqual(['haiku', false, false, false, false]);
      proofreader().rights.web = false;
      expect(lost()).toEqual([true, false, false, false]);
      expect(profiles.lost('web', 'web_search')).toMatch(/"Proofreader".*web_search does not run/);
      proofreader().rights.notes = 'confirm';
      expect(lost()).toEqual([true, false, true, false]);
      delete config.profiles.all['p2'];
      expect([profiles.get().llm.model, profiles.get().tools.vault.write, profiles.mayUse('demo'), ...lost()]).toEqual(['haiku', 'off', false, true, true, true, true]);
    });
  });

  it('a model picked at one provider is not that of another, whatever its name', async () => {
    const as = (provider: string, baseUrl = '') => profiles.within({ model: { id: 'big', provider, baseUrl } }, async () => profiles.get().llm.model);
    expect(await as('anthropic')).toBe('big');
    await expect(as('lmstudio')).rejects.toThrow(/big/);
    await expect(profiles.within({ model: { id: 'big' } }, async () => 'ran')).rejects.toThrow();
    config.llm = { ...config.llm, provider: 'openai-compat', baseUrl: 'http://one:1/v1' };
    expect(await as('openai-compat', 'http://one:1/v1')).toBe('big');
    await expect(as('openai-compat', 'http://two:1/v1')).rejects.toThrow();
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
