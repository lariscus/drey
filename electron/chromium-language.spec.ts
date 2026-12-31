import { describe, expect, it } from 'vitest';
import { CHROMIUM_UI_LANGUAGE, pinChromiumLanguage } from './chromium-language';

describe('pinChromiumLanguage', () => {
  it('appends the lang switch with en-GB', () => {
    const calls: Array<[string, string | undefined]> = [];
    pinChromiumLanguage({ commandLine: { appendSwitch: (name, value) => calls.push([name, value]) }, on: () => undefined });
    expect(CHROMIUM_UI_LANGUAGE).toBe('en-GB');
    expect(calls).toEqual([['lang', 'en-GB']]);
  });
});
