import { describe, expect, it } from 'vitest';
import { changedFields, withConfigChange } from './config-change';
import { DEFAULT_APP_CONFIG } from './defaults';
import { normalizeAppConfig } from './normalize';
import { mainSettingsOf } from './plugin-settings';
import { atProvider, mayUse, newProfile, profileInForce, settingsAs, takesAway } from './profiles';
import type { AppConfig } from './schema';
import { keepUnknownSettings } from './unknown-keys';

const PROOF = { ...newProfile('Proofreader'), instructions: 'Correct spelling.' };
const both = (over: Partial<AppConfig> = {}): AppConfig => {
  const config = normalizeAppConfig({ ...DEFAULT_APP_CONFIG, ...over });
  return { ...config, profiles: { ...config.profiles, all: { ...config.profiles.all, proof: PROOF } } };
};

describe('the first profile', () => {
  it.each([
    [{ tools: { vault: { write: 'auto' } } }, 'auto'],
    [{ tools: { vault: { write: 'confirm' } } }, 'confirm'],
    [{ tools: { vault: { write: 'auto', enabled: false } } }, 'off'],
    [{ tools: {} }, 'confirm'],
    [{ mcp: { enabled: true, yolo: true } }, 'auto'],
    [{ mcp: { enabled: true } }, 'confirm'],
    [{ mcp: { enabled: false } }, 'off'],
  ])('takes over what %j said of his notes', (stored, notes) => {
    const { profiles } = normalizeAppConfig(stored);
    expect(profiles).toEqual({ default: 'pia', all: { pia: { name: 'Pia', model: null, effort: 'medium', instructions: '', rights: { notes, web: true, uses: {}, othersToo: true } } } });
    expect(mainSettingsOf(normalizeAppConfig(stored)).tools.vault.write).toBe(notes);
  });

  it('changes nothing else of the settings a turn has', () => {
    const config = normalizeAppConfig({ llm: { enabled: true, model: 'm' }, tools: { webFetch: { enabled: true } } });
    expect(settingsAs(config, 'pia')).toEqual(config);
  });

  it('is written and read again as it is, and the old place no longer counts but for an older Drey', () => {
    const stored = JSON.parse(JSON.stringify(keepUnknownSettings({ tools: { vault: { write: 'auto' } } }, both()))) as { tools: object };
    expect(stored.tools).toMatchObject({ vault: { write: 'confirm' } });
    expect(normalizeAppConfig({ ...stored, tools: { ...stored.tools, vault: { write: 'off' } } }).profiles).toEqual(both().profiles);
  });
});

describe('the profiles as they are stored', () => {
  it('keep the change of each of two windows', () => {
    const before = both();
    const named = structuredClone(before);
    named.profiles.all['proof']!.name = 'Corrector';
    const allowed = structuredClone(before);
    allowed.profiles.all['pia']!.rights.web = false;
    const after = withConfigChange(withConfigChange(before, { fields: changedFields(before, named) }), { fields: changedFields(before, allowed) });
    expect(after.profiles.all['proof']!.name).toBe('Corrector');
    expect(after.profiles.all['pia']!.rights.web).toBe(false);
  });

  it('lose a deleted one for good, also where another window still changes it', () => {
    const before = both();
    const without = withConfigChange(before, { fields: { profiles: { all: { proof: undefined } } } } as never);
    expect(Object.keys(without.profiles.all)).toEqual(['pia']);
    const late = withConfigChange(without, { fields: { profiles: { all: { proof: { instructions: 'late' } } } } });
    expect(Object.keys(normalizeAppConfig(late).profiles.all)).toEqual(['pia']);
    const onDisk = keepUnknownSettings(JSON.parse(JSON.stringify(before)) as Record<string, unknown>, without) as unknown as AppConfig;
    expect(Object.keys(onDisk.profiles.all)).toEqual(['pia']);
  });

  it('have a default one whatever the file says', () => {
    const { all } = both().profiles;
    expect(normalizeAppConfig({ profiles: { default: 'gone', all } }).profiles.default).toBe('pia');
    expect(profileInForce(normalizeAppConfig({ profiles: { default: 'x', all: { x: 3 } } })).name).toBe('Pia');
  });
});

describe('the settings of a turn', () => {
  it('have the rights and the model of its profile', () => {
    const config = both({ llm: { ...DEFAULT_APP_CONFIG.llm, model: 'big' }, tools: { ...DEFAULT_APP_CONFIG.tools, webFetch: { enabled: true, approval: 'allow', searchForms: true } } });
    config.profiles.all['proof']!.model = { provider: 'lmstudio', baseUrl: '', model: 'small' };
    const turn = settingsAs(config, 'proof');
    expect(turn.llm.model).toBe('small');
    expect(turn.tools.webFetch.enabled).toBe(false);
    expect(profileInForce(turn).name).toBe('Proofreader');
    expect(settingsAs(config, 'proof', { source: 'a', model: 'b', name: 'B' }).llm.pluginModel).toMatchObject({ model: 'b' });
  });

  it('give a new profile nothing that is installed, and the first one everything', () => {
    const { pia, proof } = both().profiles.all;
    expect([mayUse(pia!.rights, 'tide'), mayUse(proof!.rights, 'tide')]).toEqual([true, false]);
    expect(mayUse({ ...pia!.rights, uses: { tide: false } }, 'tide')).toBe(false);
  });

  it('say when a right was taken away, and not when one was given', () => {
    const { rights } = both().profiles.all['pia']!;
    expect(takesAway(rights, { ...rights, notes: 'auto', uses: { tide: true } })).toBe(false);
    for (const less of [{ notes: 'off' as const }, { web: false }, { othersToo: false }, { uses: { tide: false } }]) {
      expect(takesAway(rights, { ...rights, ...less })).toBe(true);
    }
  });
});

it('a model of a provider is there while Settings connect to that provider', () => {
  const at = (provider: string, baseUrl: string) => atProvider({ provider, baseUrl, model: 'm' }, { provider: 'openai-compat', baseUrl: 'http://one:1/v1' } as never);
  expect([at('openai-compat', 'http://one:1/v1/'), at('openai-compat', 'http://two:1/v1'), at('anthropic', '')]).toEqual([true, false, false]);
});
