/**
 * The usage line under a target's reply (req-546, board
 * `companion/boards/turn-manifest.html` over board 7aj's line): what the turn cost in tokens
 * as the provider reported it. The hover record behind it is board 7aj's (model, rounds, the
 * cache's share of the prompt) and, where the turn left a manifest, the manifest — the layers
 * with their tokens, what was dropped, the window, the tools offered and called, the cost.
 * Nothing to click; the record overlays on hover (req-443), so nothing in the thread moves or
 * clips. Old turns without a manifest keep board 7aj's record.
 */
import type { ConversationMessage, ConversationUsage, DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { el, icon } from './dom';
import { attachHoverCard, type Box } from './hover-card';

/** The transcript's scroller as the hover card's bounds. */
export function visibleArea(node: HTMLElement): Box {
  const scroller = node.closest('.tx');
  const box = scroller?.getBoundingClientRect();
  return box === undefined ? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight } : { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
}

/** The provider's count on the line: the full shape only where a cache number is not zero (board frame 2). */
export function usageText(api: DreyPluginApi, usage: ConversationUsage): string {
  return lineText(api, usage);
}

function lineText(api: DreyPluginApi, usage: ConversationUsage): string {
  const read = usage.cacheRead ?? 0;
  const write = usage.cacheWrite ?? 0;
  return read + write > 0
    ? api.i18n.t('conversation.usage.line', { input: usage.input, output: usage.output, read, write })
    : api.i18n.t('conversation.usage.line_plain', { input: usage.input, output: usage.output });
}

/** One key/value row of the record; `quiet` draws the value in the secondary ink (the board's `.v.q`). */
function row(label: string, value: string, quiet = false): HTMLElement {
  const node = el('div', 'usage-row');
  node.append(el('span', 'usage-key', label), el('span', quiet ? 'usage-value quiet' : 'usage-value', value));
  return node;
}

/** The drop line (board frame 2): no key, the value in the peach ink. */
function dropRow(value: string): HTMLElement {
  const node = el('div', 'usage-row');
  node.append(el('span', 'usage-key'), el('span', 'usage-value drop', value));
  return node;
}

/** One row of the context group: the layer group's colour swatch before its label. */
function swatchRow(swatch: string, label: string, value: string): HTMLElement {
  const key = el('span', 'usage-key');
  key.append(el('span', `usage-swatch ${swatch}`));
  key.append(document.createTextNode(label));
  const node = el('div', 'usage-row');
  node.append(key, el('span', 'usage-value', value));
  return node;
}

/**
 * The cost: dollars where a price is known; else the quiet *none (local)* only for a model on this
 * computer, and *unknown price* for a hosted one the table does not price (D-210).
 */
export function costValue(api: DreyPluginApi, costUsd: number | null, local: boolean): string {
  if (costUsd !== null) {
    return api.i18n.formatNumber(costUsd, { style: 'currency', currency: 'USD', maximumSignificantDigits: 3 });
  }
  return api.i18n.t(local ? 'conversation.usage.cost_local' : 'conversation.usage.cost_unknown');
}

/** The context bar: each group's share of the window the prompt may fill, the rest the bar's ground. */
function contextBar(groups: readonly { readonly swatch: string; readonly tokens: number }[], budget: number): HTMLElement {
  const bar = el('div', 'usage-bar');
  for (const group of groups) {
    const segment = el('span', `usage-seg ${group.swatch}`);
    segment.style.width = `${budget > 0 ? Math.min(100, (group.tokens / budget) * 100).toFixed(2) : '0'}%`;
    bar.append(segment);
  }
  return bar;
}

/** Board 7aj's record (model, rounds, the cache's share) — the manifest's rows ride on it below. */
function recordRows(api: DreyPluginApi, usage: ConversationUsage): HTMLElement[] {
  const rows: HTMLElement[] = [];
  if (usage.model !== undefined) {
    rows.push(row(api.i18n.t('conversation.usage.model'), usage.model));
  }
  if (usage.rounds !== undefined) {
    rows.push(row(api.i18n.t('conversation.usage.rounds'), api.i18n.formatNumber(usage.rounds)));
  }
  const read = usage.cacheRead ?? 0;
  const write = usage.cacheWrite ?? 0;
  const prompt = usage.input + read + write;
  if (read + write > 0 && prompt > 0) {
    rows.push(row(api.i18n.t('conversation.usage.cached'), api.i18n.t('conversation.usage.cached_share', { share: read / prompt })));
  }
  return rows;
}

/** The manifest's rows: cost, the context group with its bar and layer rows, the tools group. */
export function manifestRows(api: DreyPluginApi, manifest: NonNullable<ConversationUsage['manifest']>): HTMLElement[] {
  const n = api.i18n.formatNumber;
  const groups = [
    { swatch: 's1', label: api.i18n.t('conversation.usage.identity'), tokens: manifest.identityTokens },
    { swatch: 's2', label: api.i18n.t('conversation.usage.standing'), tokens: manifest.standingTokens },
    { swatch: 's3', label: api.i18n.t('conversation.usage.conversation'), tokens: manifest.conversationTokens },
    { swatch: 's4', label: api.i18n.t('conversation.usage.this_turn'), tokens: manifest.turnTokens },
  ];
  const rows: HTMLElement[] = [
    row(api.i18n.t('conversation.usage.cost'), costValue(api, manifest.costUsd, manifest.local === true), manifest.costUsd === null),
    el('div', 'usage-gh', api.i18n.t('conversation.usage.context')),
    contextBar(groups, manifest.budgetTokens),
    swatchRow('s1', groups[0]!.label, n(manifest.identityTokens)),
    swatchRow('s2', groups[1]!.label, n(manifest.standingTokens)),
    swatchRow('s3', groups[2]!.label, api.i18n.t('conversation.usage.conversation_value', { tokens: manifest.conversationTokens, turns: manifest.conversationTurns })),
  ];
  if (manifest.droppedTurns > 0) {
    rows.push(dropRow(api.i18n.t('conversation.usage.dropped', { count: manifest.droppedTurns })));
  }
  rows.push(
    swatchRow('s4', groups[3]!.label, n(manifest.turnTokens)),
    row(api.i18n.t('conversation.usage.window'), api.i18n.t('conversation.usage.window_value', { used: manifest.totalTokens, window: manifest.budgetTokens }), true),
    el('div', 'usage-gh', api.i18n.t('conversation.usage.tools')),
    row(
      api.i18n.t('conversation.usage.called'),
      manifest.toolsCalled.length > 0 ? manifest.toolsCalled.join(', ') : api.i18n.t('conversation.usage.called_none'),
      manifest.toolsCalled.length === 0,
    ),
    row(api.i18n.t('conversation.usage.offered'), n(manifest.toolsOffered), true),
  );
  return rows;
}

/**
 * req-851: the record as Markdown — what the card shows, read off its rows: a heading per group (the
 * unheaded first group under `firstHead`), a list of label and value; the context bar has no words.
 */
export function usageMarkdown(record: HTMLElement, firstHead: string): string {
  const lines: string[] = [];
  let headed = false;
  for (const node of Array.from(record.children)) {
    if (node.classList.contains('usage-gh')) {
      lines.push('', `### ${node.textContent ?? ''}`, '');
      headed = true;
    } else if (node.classList.contains('usage-row')) {
      if (!headed) {
        lines.push(`### ${firstHead}`, '');
        headed = true;
      }
      const key = node.querySelector('.usage-key')?.textContent ?? '';
      const value = node.querySelector('.usage-value')?.textContent ?? '';
      lines.push(key === '' ? `- ${value}` : `- ${key}: ${value}`);
    }
  }
  return `${lines.join('\n').trim()}\n`;
}

/** How long the copied state holds — the transcript's copy buttons' moment (`transcript-note.ts`). */
const COPIED_MS = 1_200;

/**
 * req-851: the record's copy control — an icon at its top right that fades in while the card is hovered or
 * holds the focus (the transcript's message actions' motion); a click puts the record on the clipboard as
 * Markdown and the icon reads *Copied* with a check for a moment.
 */
function copyControl(api: DreyPluginApi, record: HTMLElement): HTMLButtonElement {
  const label = api.i18n.t('conversation.usage.copy');
  const button = el('button', 'icon-btn usage-copy');
  button.type = 'button';
  const set = (text: string, glyph: 'copy' | 'check'): void => {
    button.title = text;
    button.setAttribute('aria-label', text);
    button.replaceChildren(icon(glyph));
  };
  set(label, 'copy');
  let timer: ReturnType<typeof setTimeout> | undefined;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    void navigator.clipboard.writeText(usageMarkdown(record, api.i18n.t('conversation.usage.turn'))).then(
      () => {
        set(api.i18n.t('conversation.thread.copied'), 'check');
        clearTimeout(timer);
        timer = setTimeout(() => set(label, 'copy'), COPIED_MS);
      },
      () => undefined, // access denied: nothing useful to do here
    );
  });
  return button;
}

/** The line with its hover record; null where the message drew no reply or reported nothing. */
export function targetUsageNode(api: DreyPluginApi, message: ConversationMessage): HTMLElement | null {
  const usage = message.usage;
  if (usage === undefined || message.role !== 'agent' || message.text === '') {
    return null;
  }
  // req-848: the tail of the reply's hover row, inline after its clock.
  const line = el('span', 'usage-line', lineText(api, usage));
  line.tabIndex = 0;
  const record = el('div', 'usage-record turn-record');
  const rows = recordRows(api, usage);
  if (usage.manifest !== undefined) {
    rows.push(...manifestRows(api, usage.manifest));
  }
  for (const node of rows) {
    record.appendChild(node);
  }
  if (rows.length > 0) {
    record.prepend(copyControl(api, record));
    // req-443: the record overlays on hover — never inside the scroller, where it would clip and move the thread.
    attachHoverCard(line, record, () => visibleArea(line));
  }
  return line;
}
