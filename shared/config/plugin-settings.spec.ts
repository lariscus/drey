import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG } from './defaults';
import { mainSettingsOf, windowSettingsOf } from './plugin-settings';
import type { AppConfig } from './schema';

const config: AppConfig = {
  ...DEFAULT_APP_CONFIG,
  llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, model: 'm', apiKeys: { a: 'KEY-1' } },
  tools: { ...DEFAULT_APP_CONFIG.tools, webSearch: { ...DEFAULT_APP_CONFIG.tools.webSearch, enabled: true, provider: 'brave', apiKeys: { brave: 'KEY-2' } } },
};

describe('what a plugin reads of the settings', () => {
  it('gives the window no key, and says whether a tool leaves the computer', () => {
    const settings = windowSettingsOf(config);
    expect(JSON.stringify(settings)).not.toContain('KEY');
    expect(settings).toMatchObject({ llm: { enabled: true, model: 'm' }, tools: { external: true, webSearch: true } });
  });

  it('counts what reaches the internet beside the settings', () => {
    expect(windowSettingsOf(DEFAULT_APP_CONFIG).tools.external).toBe(false);
    expect(windowSettingsOf(DEFAULT_APP_CONFIG, true).tools).toEqual({ external: true, webSearch: false });
  });

  it('gives the main part copies of the named fields and nothing else', () => {
    const settings = mainSettingsOf(config);
    expect(settings.llm.apiKeys).toEqual({ a: 'KEY-1' });
    expect(settings.llm.apiKeys).not.toBe(config.llm.apiKeys);
    expect(Object.keys(settings).sort()).toEqual(['allProfiles', 'assistant', 'daily', 'llm', 'profile', 'templates', 'tools', 'vault']);
    expect(Object.keys(settings.vault)).toEqual(['linkFallbackVaults']);
    expect(settings.allProfiles).toEqual({ default: 'pia', all: [{ id: 'pia', name: 'Pia', model: null, effort: 'medium', web: true }] });
  });
});
