import { describe, expect, it } from 'vitest';
import { assistantVaultOptions } from './call-tools';

describe('whether a call writes at once', () => {
  it('only when its caller says the owner asked for it', () => {
    expect(assistantVaultOptions(undefined, 'confirm', { direct: true }).steps).toBeDefined();
    expect(assistantVaultOptions(undefined, 'confirm', {}).steps).toBeUndefined();
    expect(assistantVaultOptions(undefined, 'auto', { direct: false }).steps).toBeUndefined();
  });

  it('never for a reviewer, whatever its caller says', () => {
    const options = assistantVaultOptions(undefined, 'auto', { direct: true, author: 'Style' });
    expect(options.steps).toBeUndefined();
    expect(options.suggest).toMatchObject({ author: 'Style', reviewer: true });
  });

  it('has a request of its own for every call', () => {
    const [one, two] = [assistantVaultOptions(undefined, 'auto', { direct: true }), assistantVaultOptions(undefined, 'auto', { direct: true })];
    expect(one.steps!.request).not.toBe(two.steps!.request);
  });
});
