// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationCardDrawn, ConversationCardRenderer } from '../../../../shared/plugin-api/renderer';
import { CardRenderersService } from '../card-renderers.service';
import type { ConversationPanelApi } from '../panel-api';
import { USAGE_CARD, usageCard, usageCardRenderer, type UsageData } from './usage-card';

const manifest = { identityTokens: 1, standingTokens: 2, conversationTokens: 3, conversationTurns: 1, droppedTurns: 0, turnTokens: 4, totalTokens: 10, budgetTokens: 100, costUsd: null, local: true, toolsOffered: 0, toolsCalled: [] };

describe('the usage line at rest under an answer (board 7aj, req-349; the base\'s since req-962)', () => {
  let renderer: ConversationCardRenderer;
  const targets = [{ id: 'one.chat', responder: 'assistant' }, { id: 'tickets.mc' }];
  beforeEach(() => void (renderer = usageCardRenderer({ i18n, conversations: { targets: () => targets } } as unknown as ConversationPanelApi)));
  const drawn = (data: Partial<UsageData>): ConversationCardDrawn => renderer.draw(usageCard('c#t1', data as UsageData), undefined as never);

  it("is the host's own renderer, for a conversation over the chat notes, whatever its id (req-940)", () => {
    const registry = new CardRenderersService();
    registry.register('conversation', renderer); // the host's id, as the plugin host runs it
    expect(registry.get(usageCard('c#t1', {} as UsageData).render!.renderer, 'one.chat', 'assistant')).toBe(renderer);
    expect(registry.get(USAGE_CARD, 'tickets.mc', 'tickets')).toBeNull();
  });

  it('says the tokens, and the cache where the provider reported one, also a zero', () => {
    const words = (usage: UsageData['usage']): string | null => drawn({ usage }).node.textContent;
    expect(words({ inputTokens: 1200, outputTokens: 5 })).toBe('in 1,200 · out 5');
    expect(words({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 0 })).toBe('in 10 · out 5 · cache read 0 · cache write 0');
    expect(drawn({ usage: { inputTokens: 1, outputTokens: 1 } }).node.tabIndex).toBe(0);
  });

  it("review of req-945's first commit: the manifests that come late join the usage line's record in place — the node stays, a hover open on it too", () => {
    const usage = { usage: { inputTokens: 10, outputTokens: 5, rounds: 2 }, model: 'm' };
    const first = drawn(usage);
    const second = drawn({ ...usage, manifest });
    expect(second.node).toBe(first.node);
    const third = drawn({ ...usage, manifest });
    expect(third.node).toBe(first.node);
    // Another turn's numbers are another line.
    expect(drawn({ usage: { inputTokens: 11, outputTokens: 5, rounds: 2 }, model: 'm' }).node).not.toBe(first.node);
  });

  it('review of 95f3e3f18: the old draw destroyed after the new one does not let the line go — the manifests still join in place', () => {
    const usage = { usage: { inputTokens: 10, outputTokens: 5, rounds: 2 }, model: 'm' };
    const first = drawn(usage);
    const second = drawn(usage);
    first.destroy?.();
    expect(drawn({ ...usage, manifest }).node).toBe(second.node);
  });
});
