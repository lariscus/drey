import { describe, expect, it } from 'vitest';
import { SecretSettings, secretsOf } from './config-secrets';

describe('the secrets of the parts', () => {
  it('are named by the keys of the shared file: with the prefix of a part, without one for the home\'s own', () => {
    expect(secretsOf([{ id: 'one', secrets: [{ key: 'key' }] }, { id: 'crew', ownsHome: true, secrets: [{ key: 'chat.webSearch', field: 'apiKey' }] }, { id: 'two' }])).toEqual([
      { key: 'part.one.key' },
      { key: 'chat.webSearch', field: 'apiKey' },
    ]);
  });

  it('a field is taken out and the rest of its value stays; the data given is not changed', () => {
    const secrets = new SecretSettings([{ key: 'a' }, { key: 'b', field: 'key' }]);
    const data = { a: 'x', b: { key: 'y', url: 'u' }, c: 1 };
    expect(secrets.without(data)).toEqual({ b: { url: 'u' }, c: 1 });
    expect(data).toEqual({ a: 'x', b: { key: 'y', url: 'u' }, c: 1 });
    expect(secrets.heldBy(data)).toBe(true);
    expect(secrets.heldBy({ a: '', b: { key: null }, c: 'x' })).toBe(false);
  });
});
