// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOVER_CARD_HIDE_GRACE_MS, HOVER_CARD_SHOW_DELAY_MS } from './hover-card';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host, which owns the catalog at runtime
import { i18n } from '../../../../shared/i18n';
import type { ConversationMessage, ConversationUsage, DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { targetUsageNode, usageMarkdown } from './target-usage';

/**
 * req-546 (board `companion/boards/turn-manifest.html`): the usage line under a target's reply
 * and the manifest in its hover record — the rows, the four layer colours, the drop line, the
 * quiet values — as the board draws them, everything from the catalog.
 */

const api = { i18n } as unknown as DreyPluginApi;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const manifest: NonNullable<ConversationUsage['manifest']> = {
  identityTokens: 4_610,
  standingTokens: 1_380,
  conversationTokens: 1_840,
  conversationTurns: 12,
  droppedTurns: 6,
  turnTokens: 1_310,
  totalTokens: 9_140,
  budgetTokens: 15_360,
  costUsd: 0.004,
  toolsOffered: 6,
  toolsCalled: ['ticket_read', 'vault_search'],
};

const usage: ConversationUsage = {
  input: 9_140,
  output: 212,
  cacheRead: 7_980,
  cacheWrite: 0,
  rounds: 2,
  model: 'claude-sonnet-5-5',
  manifest,
};

const message = (over: Partial<ConversationMessage> = {}): ConversationMessage =>
  ({ id: 'm-1', role: 'agent', text: 'Zwei Sachen.', usage, ...over });

/** The record behind the line: shown by a hover, taken back after — the detached node keeps its tree. */
const recordOf = (node: HTMLElement): HTMLElement => {
  node.dispatchEvent(new MouseEvent('mouseenter'));
  vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS);
  const record = document.body.querySelector<HTMLElement>('.usage-record.turn-record');
  node.dispatchEvent(new MouseEvent('mouseleave'));
  vi.advanceTimersByTime(HOVER_CARD_HIDE_GRACE_MS);
  if (record === null) {
    throw new Error('the record did not show on hover');
  }
  return record;
};

const texts = (node: HTMLElement): string[] => [...node.querySelectorAll('.usage-row, .usage-gh')].map((row) => row.textContent ?? '');

describe('the usage line of a target reply (req-546)', () => {
  it('draws the provider’s count with the cache numbers; the plain shape where both are zero (board frame 2)', () => {
    expect(targetUsageNode(api, message())?.textContent).toBe('in 9,140 · out 212 · cache read 7,980 · cache write 0');
    const plain = message({ usage: { input: 15_020, output: 340, cacheRead: 0, cacheWrite: 0, manifest } });
    expect(targetUsageNode(api, plain)?.textContent).toBe('in 15,020 · out 340');
  });

  it('draws nothing without usage, on the owner’s words and on a reply without text', () => {
    expect(targetUsageNode(api, message({ usage: undefined }))).toBeNull();
    expect(targetUsageNode(api, message({ role: 'user' }))).toBeNull();
    expect(targetUsageNode(api, message({ text: '' }))).toBeNull();
  });
});

describe('the manifest record on hover (board turn-manifest)', () => {
  it('board 7aj’s rows, then cost, the context group with its bar and layer rows, the drop line, the window and the tools', () => {
    const node = targetUsageNode(api, message())!;
    document.body.appendChild(node);
    const record = recordOf(node);
    expect(texts(record)).toEqual([
      'Modelclaude-sonnet-5-5',
      'Rounds2',
      'Prompt from cache47%',
      'Cost$0.004',
      'Context',
      'Identity4,610',
      'Saved context1,380',
      'Conversation1,840 · 12 turns',
      '6 older exchanges left out',
      'This turn1,310',
      'Window9,140 of 15,360 tokens',
      'Tools',
      'Calledticket_read, vault_search',
      'Offered6',
    ]);
    const bar = record.querySelector('.usage-bar')!;
    expect([...bar.children].map((segment) => segment.className)).toEqual(['usage-seg s1', 'usage-seg s2', 'usage-seg s3', 'usage-seg s4']);
    expect(bar.children[0]!.getAttribute('style')).toBe('width: 30.01%;');
    expect(record.querySelector('.usage-value.quiet')?.textContent).toBe('9,140 of 15,360 tokens');
    expect(record.querySelector('.usage-value.drop')?.textContent).toBe('6 older exchanges left out');
    expect(record.querySelector('.usage-swatch.s1')).not.toBeNull();
    node.remove();
  });

  it('a local model’s cost is the quiet none; no tool called is the quiet none (board frame 2)', () => {
    const local = message({ usage: { ...usage, manifest: { ...manifest, costUsd: null, local: true, toolsCalled: [] } } });
    const node = targetUsageNode(api, local)!;
    document.body.appendChild(node);
    const record = recordOf(node);
    expect(record.textContent).toContain('Costnone (local)');
    expect(record.textContent).toContain('Callednone');
    const quiet = [...record.querySelectorAll('.usage-value.quiet')].map((value) => value.textContent);
    expect(quiet).toContain('none (local)');
    expect(quiet).toContain('none');
    node.remove();
  });

  it('a hosted model without a price reads the quiet unknown price, never local (D-210)', () => {
    for (const hosted of [{ ...manifest, costUsd: null, local: false }, { ...manifest, costUsd: null }]) {
      const node = targetUsageNode(api, message({ usage: { ...usage, manifest: hosted } }))!;
      document.body.appendChild(node);
      const record = recordOf(node);
      expect(record.textContent).toContain('Costunknown price');
      expect(record.textContent).not.toContain('local');
      node.remove();
    }
  });

  it('req-851: the copy control copies the record as Markdown — a heading per group, label and value', async () => {
    const node = targetUsageNode(api, message())!;
    document.body.appendChild(node);
    const record = recordOf(node);
    const copy = record.querySelector<HTMLButtonElement>('button.icon-btn.usage-copy')!;
    expect(record.firstElementChild).toBe(copy);
    expect(copy.title).toBe('Copy as Markdown');
    expect(copy.getAttribute('aria-label')).toBe('Copy as Markdown');
    const markdown = usageMarkdown(record, 'Turn');
    expect(markdown.split('\n').slice(0, 6)).toEqual(['### Turn', '', '- Model: claude-sonnet-5-5', '- Rounds: 2', '- Prompt from cache: 47%', '- Cost: $0.004']);
    expect(markdown).toContain('### Context\n\n- Identity: 4,610\n');
    expect(markdown).toContain('\n- 6 older exchanges left out\n');
    expect(markdown).toContain('- Window: 9,140 of 15,360 tokens');
    expect(markdown.endsWith('### Tools\n\n- Called: ticket_read, vault_search\n- Offered: 6\n')).toBe(true);

    const writeText = vi.fn(() => Promise.resolve());
    // The clipboard stub is put back after (docs/testing-flakes.md): a later spec in this worker meets the page as it was.
    const before = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      copy.click();
      await Promise.resolve();
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledWith(markdown);
      expect(copy.title).toBe('Copied');
      expect(copy.getAttribute('aria-label')).toBe('Copied');
      vi.advanceTimersByTime(1_200);
      expect(copy.title).toBe('Copy as Markdown');
    } finally {
      if (before === undefined) {
        Reflect.deleteProperty(navigator, 'clipboard');
      } else {
        Object.defineProperty(navigator, 'clipboard', before);
      }
      node.remove();
    }
  });

  it('a turn without a manifest keeps board 7aj’s record: model, rounds, the cache’s share', () => {
    const old = message({ usage: { input: 3_120, output: 210, cacheRead: 4_020, cacheWrite: 320, rounds: 3, model: 'glm-5.3' } });
    const node = targetUsageNode(api, old)!;
    document.body.appendChild(node);
    const record = recordOf(node);
    expect(texts(record)).toEqual(['Modelglm-5.3', 'Rounds3', 'Prompt from cache54%']);
    expect(record.querySelector('.usage-gh')).toBeNull();
    expect(record.querySelector('.usage-bar')).toBeNull();
    node.remove();
  });

  it('the record overlays on hover, out of the thread (req-443): it enters document.body on the line’s hover and leaves with it', () => {
    const node = targetUsageNode(api, message())!;
    document.body.appendChild(node);
    node.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS);
    const record = document.body.querySelector('.usage-record.turn-record')!;
    expect(record.className).toContain('hover-card');
    expect(node.contains(record)).toBe(false);
    node.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(HOVER_CARD_HIDE_GRACE_MS);
    expect(record.isConnected).toBe(false);
    node.remove();
  });
});
