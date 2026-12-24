import { describe, expect, it } from 'vitest';
import { parseChatAnnotations, parseManifestView } from './chat-annotations';

/** req-945: a responder's annotations are read, never cast. */
describe('parseChatAnnotations (req-945)', () => {
  const view = {
    identityTokens: 1,
    standingTokens: 2,
    conversationTokens: 3,
    conversationTurns: 1,
    droppedTurns: 0,
    turnTokens: 4,
    totalTokens: 10,
    budgetTokens: 100,
    costUsd: 0.01,
    toolsOffered: 2,
    toolsCalled: ['vault_read'],
  };

  it('keeps a manifest view with its figures, and only those', () => {
    expect(parseManifestView({ ...view, script: 'x' })).toEqual(view);
    expect(parseManifestView({ ...view, costUsd: null, local: true })).toEqual({ ...view, costUsd: null, local: true });
  });

  it('refuses a figure that is no count, a cost that is no number, a tool that is no name', () => {
    for (const bad of [null, 'view', { ...view, totalTokens: -1 }, { ...view, turnTokens: '4' }, { ...view, costUsd: 'free' }, { ...view, toolsCalled: [1] }, { ...view, droppedTurns: Number.NaN }]) {
      expect(parseManifestView(bad)).toBeNull();
    }
  });

  it('keeps the valid manifests by stamp; null when none is left', () => {
    expect(parseChatAnnotations({ manifests: { a: view, b: { totalTokens: 1 } } })).toEqual({ manifests: { a: view } });
    for (const bad of [null, {}, { manifests: [] }, { manifests: { b: 1 } }, 'x']) {
      expect(parseChatAnnotations(bad)).toBeNull();
    }
  });
});
