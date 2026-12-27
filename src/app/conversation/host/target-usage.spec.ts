// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host, which owns the catalog at runtime
import { i18n } from '../../../../shared/i18n';
import type { ConversationMessage, ConversationUsage, DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { detailsButton, usageMarkdown } from './target-usage';

/**
 * Details of an answer: under the reply stands only a button, and its card, opened by a click, holds
 * time, model, duration, tokens and the turn's manifest (req-546, board `companion/boards/turn-manifest.html`).
 */

const release = vi.fn();
const holdOverlay = vi.fn(() => release);
const open = vi.fn();
const api = { i18n, ui: { holdOverlay, icon: () => document.createElement('i') }, documents: { open } } as unknown as DreyPluginApi;

afterEach(() => {
  // An open card listens on the window: it is closed with each case, so no later spec of this worker meets it.
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  document.body.replaceChildren();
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

const button = (over: Partial<ConversationMessage> = {}): HTMLButtonElement => {
  const node = detailsButton(api, message(over));
  if (node === null) {
    throw new Error('no details button');
  }
  document.body.appendChild(node);
  return node;
};
const card = (): HTMLElement | null => document.body.querySelector<HTMLElement>('.usage-record');
const opened = (over: Partial<ConversationMessage> = {}): HTMLElement => {
  button(over).click();
  return card()!;
};
const texts = (node: HTMLElement): string[] => [...node.querySelectorAll('.usage-row, .usage-gh')].map((row) => row.textContent ?? '');
const AT = '2026-12-26T22:49:00';
const clock = i18n.formatTime(new Date(AT));

describe('the details button under a reply', () => {
  it('is an icon button that says nothing of tokens, model or time', () => {
    const node = button({ at: AT, durationMs: 38_000 });
    expect(node.textContent).toBe('');
    expect(node.title).toBe('Details');
    expect(node.getAttribute('aria-label')).toBe('Details');
    expect(node.getAttribute('aria-expanded')).toBe('false');
    expect(node.getAttribute('aria-haspopup')).toBe('dialog');
    expect(node.querySelector('svg')).not.toBeNull();
    expect(card()).toBeNull();
  });

  it('is there for a time or a model alone, and not at all with nothing to show or while the answer is written', () => {
    expect(detailsButton(api, message({ usage: undefined, at: AT }))).not.toBeNull();
    expect(detailsButton(api, message({ usage: undefined, model: 'glm' }))).not.toBeNull();
    expect(detailsButton(api, message({ usage: undefined }))).toBeNull();
    expect(detailsButton(api, message({ usage: undefined, at: '2026-12-26' }))).toBeNull();
    expect(detailsButton(api, message({ role: 'user', at: AT }))).toBeNull();
    expect(detailsButton(api, message({ streaming: true, at: AT }))).toBeNull();
    expect(detailsButton(api, message({ id: 'live', at: AT }))).toBeNull();
  });

  it('opens its card on a click, not on hover or focus, and a second click closes it', () => {
    vi.useFakeTimers();
    const node = button();
    node.dispatchEvent(new MouseEvent('mouseenter'));
    node.focus();
    vi.advanceTimersByTime(2_000);
    expect(card()).toBeNull();
    node.click();
    expect(card()).not.toBeNull();
    expect(node.getAttribute('aria-expanded')).toBe('true');
    expect(node.contains(card())).toBe(false);
    expect(card()!.getAttribute('role')).toBe('dialog');
    expect(card()!.getAttribute('aria-label')).toBe('Details');
    expect(document.activeElement).toBe(card());
    // A browser tab's page is a native view above the window: it is held back while the card is open.
    expect(holdOverlay).toHaveBeenLastCalledWith(card());
    release.mockClear();
    node.click();
    expect(release).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
    expect(node.getAttribute('aria-expanded')).toBe('false');
    vi.useRealTimers();
  });

  it('Escape closes it and gives the focus back to the button, and reaches nothing behind', () => {
    const node = button();
    node.click();
    const behind = vi.fn();
    document.body.addEventListener('keydown', behind);
    card()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(node);
    expect(behind).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', behind);
  });

  it('a press outside closes it, one inside does not; the focus leaving it closes it', () => {
    const node = button();
    const other = document.body.appendChild(document.createElement('button'));
    node.click();
    card()!.querySelector('.usage-row')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(card()).not.toBeNull();
    other.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(card()).toBeNull();
    node.click();
    other.focus();
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(other);
  });

  it('goes with a button a redraw took away', async () => {
    const node = button();
    node.click();
    node.remove();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(card()).toBeNull();
  });
});

describe('the card of an answer', () => {
  it('names the skills the model had, also where nothing else was reported, and a press opens one', () => {
    const skillFiles = [{ name: 'Reports', vaultId: 'v', path: 'templates/prompts/reports/SKILL.md' }];
    const record = opened({ usage: undefined, skillFiles });
    expect(record.querySelector('.usage-row')!.textContent).toBe('SkillReports');
    record.querySelector<HTMLButtonElement>('.usage-skill')!.click();
    expect(open).toHaveBeenCalledWith(skillFiles[0]!.path, undefined, { vaultId: 'v' });
  });

  it('time, model once, duration and tokens, then cost, the context group, the window and the tools', () => {
    const record = opened({ at: AT, durationMs: 38_000, model: 'claude-sonnet-5-5' });
    expect(texts(record)).toEqual([
      `Time${clock}`,
      'Modelclaude-sonnet-5-5',
      'Duration38 s',
      'Input tokens9,140',
      'Output tokens212',
      'Cache read7,980',
      'Cache write0',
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
  });

  it('what was not reported is absent, never a zero', () => {
    expect(texts(opened({ usage: { input: 1_200, output: 5 } }))).toEqual(['Input tokens1,200', 'Output tokens5']);
    button({ usage: undefined, model: 'glm' }).click();
    expect(texts(document.body.querySelectorAll<HTMLElement>('.usage-record')[0]!)).toEqual(['Modelglm']);
  });

  it('a local model’s cost is the quiet none; no tool called is the quiet none (board frame 2)', () => {
    const record = opened({ usage: { ...usage, manifest: { ...manifest, costUsd: null, local: true, toolsCalled: [] } } });
    expect(record.textContent).toContain('Costnone (local)');
    expect(record.textContent).toContain('Callednone');
    const quiet = [...record.querySelectorAll('.usage-value.quiet')].map((value) => value.textContent);
    expect(quiet).toContain('none (local)');
    expect(quiet).toContain('none');
  });

  it('a hosted model without a price reads the quiet unknown price, never local (D-210)', () => {
    for (const hosted of [{ ...manifest, costUsd: null, local: false }, { ...manifest, costUsd: null }]) {
      const record = opened({ usage: { ...usage, manifest: hosted } });
      expect(record.textContent).toContain('Costunknown price');
      expect(record.textContent).not.toContain('local');
      document.body.replaceChildren();
    }
  });

  it('req-851: the copy control copies the record as Markdown — a heading per group, label and value', async () => {
    vi.useFakeTimers();
    const record = opened();
    const copy = record.querySelector<HTMLButtonElement>('button.icon-btn.usage-copy')!;
    expect(record.firstElementChild).toBe(copy);
    expect(copy.title).toBe('Copy as Markdown');
    expect(copy.getAttribute('aria-label')).toBe('Copy as Markdown');
    const markdown = usageMarkdown(record, 'Turn');
    expect(markdown.split('\n').slice(0, 5)).toEqual(['### Turn', '', '- Model: claude-sonnet-5-5', '- Input tokens: 9,140', '- Output tokens: 212']);
    expect(markdown).toContain('- Cost: $0.004');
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
      vi.useRealTimers();
    }
  });

});
