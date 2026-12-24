import { describe, expect, it } from 'vitest';
import { ReviewRegistry } from './review-registry.service';

describe('ReviewRegistry (SDK 1.127, req-698)', () => {
  it('lists every source\'s profiles in registration order, drops a repeated id, a broken entry and a failing source', async () => {
    const registry = new ReviewRegistry();
    registry.registerProfiles('assistant', () => [
      { id: 'a', label: 'Architecture review', instructions: 'A' },
      { id: 'u', label: ' UX review ', instructions: 'U' },
    ]);
    registry.registerProfiles('tickets', async () => [
      { id: 'a', label: 'Other architecture', instructions: 'X' },
      { id: 's', label: 'Security review', instructions: 'S' },
      { id: '', label: 'No id', instructions: '' },
    ]);
    registry.registerProfiles('broken', () => {
      throw new Error('boom');
    });
    expect((await registry.profiles()).map((p) => [p.id, p.label])).toEqual([
      ['a', 'Architecture review'],
      ['u', 'UX review'],
      ['s', 'Security review'],
    ]);
  });

  it('a source goes with its registration', async () => {
    const registry = new ReviewRegistry();
    const off = registry.registerProfiles('assistant', () => [{ id: 'a', label: 'A', instructions: '' }]);
    off();
    expect(await registry.profiles()).toEqual([]);
  });
});
