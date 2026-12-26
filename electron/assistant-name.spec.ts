import { afterEach, describe, expect, it } from 'vitest';
import { normalizeAppConfig, type AppConfig } from '../shared/app-config';
import { i18n } from '../shared/i18n';
import { companionSignature, sameAuthor } from '../shared/review';
import { followAssistantName } from './assistant-name';

afterEach(() => i18n.setDefaultNames({ pia: null }));

describe('the assistant’s name in main', () => {
  it('signs what is written from now on, and what it signed under a former name stays its own', () => {
    const listeners: ((config: AppConfig) => void)[] = [];
    followAssistantName({ get: () => normalizeAppConfig({ assistant: { name: 'Fennek', formerNames: ['Kiko'] } }), onChange: (listener) => listeners.push(listener) });
    expect(companionSignature(i18n.names()['pia'])).toBe('Fennek');
    listeners.forEach((listener) => listener(normalizeAppConfig({ assistant: { name: '', formerNames: ['Kiko', 'Fennek'] } })));
    expect(companionSignature(i18n.names()['pia'])).toBe('Assistant');
    expect([sameAuthor('Kiko', 'Assistant'), sameAuthor('Fennek', 'Pia'), sameAuthor('Henrike', 'Assistant')]).toEqual([true, true, false]);
  });
});
