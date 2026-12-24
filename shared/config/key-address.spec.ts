import { describe, expect, it } from 'vitest';
import { keyAddress, keyName, keyNameParts } from './key-address';
import { keyIsElsewhere, llmKeyForRequest, llmKeyOf, withLlmKey } from './provider-keys';

const STORED = 'https://models.example.test/v1';

describe('the address a key belongs to', () => {
  it.each([
    'https://MODELS.Example.test/v1',
    'HTTPS://models.example.test/v1',
    'https://models.example.test/v1/',
    'https://models.example.test/v1//',
    'https://models.example.test:443/v1',
    '  https://models.example.test/v1  ',
  ])('%s is the same one', (spelling) => {
    expect(keyAddress(spelling)).toBe(STORED);
  });

  it.each([
    'http://models.example.test/v1',
    'https://models.example.test:8443/v1',
    'https://models.example.test',
    'https://models.example.test/v2',
    'https://models.example.test/V1',
    'https://models.example.test/v1?to=other',
    'https://models.example.test@evil.test/v1',
    'https://models.example.test.evil.test/v1',
    'models.example.test/v1',
  ])('%s is another one', (other) => {
    expect(keyAddress(other)).not.toBe(STORED);
  });

  it('is never empty and never throws; a password in it is not kept', () => {
    expect(keyAddress(' ')).toBe('http://localhost:1234/v1');
    expect(keyAddress('my server/')).toBe('my server');
    expect(keyNameParts(keyName('lmstudio', 'my server'))).toEqual({ provider: 'lmstudio', address: 'my server' });
    expect(keyAddress('https://me:invented@models.example.test/v1')).toBe(STORED);
  });
});

describe('the key of a connection', () => {
  const at = (baseUrl: string, apiKeys = {}) => ({ provider: 'openai-compat', baseUrl, apiKeys });

  it('is replaced and removed for its address only', () => {
    const two = withLlmKey(at('https://b.test', withLlmKey(at(STORED), 'key-a')), 'key-b');
    expect(llmKeyOf(at('https://B.test/', two))).toBe('key-b');
    const one = withLlmKey(at('https://b.test', two), '');
    expect(llmKeyOf(at('https://b.test', one))).toBeNull();
    expect(llmKeyOf(at(STORED, one))).toBe('key-a');
    expect(keyIsElsewhere(at('https://b.test', one))).toBe(true);
    expect(keyIsElsewhere(at(STORED, one))).toBe(false);
    expect(keyIsElsewhere({ ...at('https://b.test', one), provider: 'lmstudio' })).toBe(false);
  });

  it('is found for a logged request by the address it went to', () => {
    const keys = { [keyName('openai-compat', STORED)]: 'key-a', [keyName('anthropic', 'https://api.anthropic.com')]: 'key-c' };
    expect(llmKeyForRequest(keys, 'openai-compat', `${STORED}/chat/completions`)).toBe('key-a');
    expect(llmKeyForRequest(keys, 'openai-compat', `${STORED}/models`)).toBe('key-a');
    expect(llmKeyForRequest(keys, 'openai-compat', `${STORED}/sub/models`)).toBeNull();
    expect(llmKeyForRequest(keys, 'anthropic', 'https://api.anthropic.com/v1/messages')).toBe('key-c');
    expect(llmKeyForRequest(keys, 'anthropic', 'https://api.anthropic.com/v1/models')).toBe('key-c');
  });
});
