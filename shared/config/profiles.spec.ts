import { describe, expect, it } from 'vitest';
import { changedFields, withConfigChange } from './config-change';
import { DEFAULT_APP_CONFIG } from './defaults';
import { normalizeAppConfig } from './normalize';
import { mainSettingsOf } from './plugin-settings';
import { atProvider, mayUse, newProfile, profileInForce, settingsAs } from './profiles';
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

const LEAST = { notes: 'off', web: false, uses: {}, othersToo: false };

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

  it.each([
    ['rights that are none', { rights: 'all' }, LEAST],
    ['no rights at all', { rights: undefined }, LEAST],
    ['one word nobody knows', { rights: { notes: 'free', web: 'yes', uses: { tide: 'no' }, othersToo: true } }, { notes: 'off', web: false, uses: { tide: false }, othersToo: true }],
    ['lost exceptions', { rights: { notes: 'auto', web: true, uses: 4, othersToo: true } }, { notes: 'auto', web: true, uses: {}, othersToo: false }],
    ['no name', { name: 5 }, PROOF.rights],
  ])('give nothing for what cannot be read, and leave it in the file until he changes the profile: %s', (_what, damage, rights) => {
    const stored = JSON.parse(JSON.stringify({ profiles: { default: 'pia', all: { ...both().profiles.all, proof: { ...PROOF, ...damage } } } })) as Record<string, unknown>;
    const read = normalizeAppConfig(stored);
    expect(read.profiles.all['proof']!.rights).toEqual(rights);
    const saved = (change: (config: AppConfig) => void) => {
      const next = structuredClone(read);
      change(next);
      return JSON.parse(JSON.stringify(keepUnknownSettings(stored, next))) as { profiles: { default: unknown; all: Record<string, unknown> } };
    };
    const inFile = (stored['profiles'] as AppConfig['profiles']).all['proof'];
    expect(saved(({ profiles }) => void (profiles.all['pia']!.name = 'Other')).profiles.all['proof']).toEqual(inFile);
    expect(saved(({ profiles }) => void (profiles.all['proof']!.effort = 'low')).profiles.all['proof']).toMatchObject({ effort: 'low', rights });
  });

  it('keep a damaged default in the file until he picks another', () => {
    const stored = { profiles: { default: 7, all: both().profiles.all } };
    const read = normalizeAppConfig(stored);
    const next = structuredClone(read);
    next.profiles.all['pia']!.name = 'Other';
    expect((keepUnknownSettings(stored, next) as unknown as AppConfig).profiles).toEqual({ default: 7, all: { ...stored.profiles.all, pia: { ...stored.profiles.all['pia'], name: 'Other' } } });
    next.profiles.default = 'pia';
    expect((keepUnknownSettings(stored, next) as unknown as AppConfig).profiles.default).toBe('pia');
  });

  it('have a default one whatever the file says', () => {
    const { all } = both().profiles;
    // Never a fuller one in its place.
    for (const broken of [{ default: 'gone', all }, { default: 7, all }, { all }, { default: 'x', all: { ...all, x: 3 } }, { default: 'x' }, 3, null]) {
      expect(profileInForce(normalizeAppConfig({ profiles: broken }))).toMatchObject({ name: 'Unreadable profile', rights: LEAST });
    }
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
});

it('a model of a provider is there while Settings connect to that provider', () => {
  const at = (provider: string, baseUrl: string) => atProvider({ provider, baseUrl, model: 'm' }, { provider: 'openai-compat', baseUrl: 'http://one:1/v1' } as never);
  expect([at('openai-compat', 'http://one:1/v1/'), at('openai-compat', 'http://two:1/v1'), at('anthropic', '')]).toEqual([true, false, false]);
});
