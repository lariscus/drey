import { afterEach, describe, expect, it } from 'vitest';
import { normalizeAppConfig, type AppConfig } from '../shared/app-config';
import { i18n } from '../shared/i18n';
import { companionSignature, rememberCompanionNames, sameAuthor } from '../shared/review';
import { followAssistantName } from './assistant-name';

afterEach(() => i18n.setDefaultNames({ pia: null }));

describe('the assistant’s name in main', () => {
  it('signs what is written from now on, and what it signed under a former name stays its own', () => {
    const listeners: ((config: AppConfig) => void)[] = [];
    followAssistantName({ get: () => normalizeAppConfig({ assistant: { name: 'Fennek', formerNames: ['Kiko'] } }), onChange: (listener) => listeners.push(listener) }, 'henrike');
    expect(companionSignature(i18n.names()['pia'])).toBe('Fennek');
    listeners.forEach((listener) => listener(normalizeAppConfig({ assistant: { name: '', formerNames: ['Kiko', 'Fennek'] } })));
    expect(companionSignature(i18n.names()['pia'])).toBe('Pia');
    expect([sameAuthor('Kiko', 'Assistant'), sameAuthor('Fennek', 'Pia'), sameAuthor('Henrike', 'Assistant')]).toEqual([true, true, false]);
  });

  it('is never the owner’s own name, also when the settings hold it already: his comments stay his', () => {
    const assistant = { name: 'Max', formerNames: ['max', 'Nora'] };
    followAssistantName({ get: () => normalizeAppConfig({ assistant }), onChange: () => undefined }, 'max');
    expect(i18n.names()['pia']).toBe('Pia');
    expect([sameAuthor('max', 'Assistant'), sameAuthor('Nora', 'Assistant')]).toEqual([false, true]);
    followAssistantName({ get: () => normalizeAppConfig({}), onChange: () => undefined }, 'Pia');
    expect([i18n.names()['pia'], sameAuthor('Pia', 'Assistant')]).toEqual(['Assistant', false]);
    rememberCompanionNames(['Pia'], '');
  });
});
