/**
 * The Details of an answer: a button at the end of the reply's action row and the card it opens. The card holds
 * what the answer reported: time, model, duration, tokens, rounds, the cache's share of the prompt and, where the
 * turn left a manifest (req-546, board `companion/boards/turn-manifest.html`), its layers with their tokens, what
 * was dropped, the window, the tools offered and called, the cost. What was not reported has no row.
 */
import type { ConversationMessage, ConversationTurnManifest, ConversationUsage, DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { attachDetailsCard } from './details-card';
import { el, icon } from './dom';
import type { Box } from './hover-card';

/** The transcript's scroller as the hover card's bounds. */
export function visibleArea(node: HTMLElement): Box {
  const scroller = node.closest('.tx');
  const box = scroller?.getBoundingClientRect();
  return box === undefined ? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight } : { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
}

/** The id of the answer a streaming target is still writing (SDK 1.63, `ConversationTarget.live`). */
export const LIVE_MESSAGE_ID = 'live';

/** A message still being written: the id `live` (SDK 1.63), or one that keeps its landed id (SDK 1.168, req-943). */
export function isLive(message: ConversationMessage): boolean {
  return message.id === LIVE_MESSAGE_ID || message.streaming === true;
}

/** One key/value row of the record; `quiet` draws the value in the secondary ink (the board's `.v.q`). */
function row(label: string, value: string, quiet = false): HTMLElement {
  const node = el('div', 'usage-row');
  node.append(el('span', 'usage-key', label), el('span', quiet ? 'usage-value quiet' : 'usage-value', value));
  return node;
}

/** ADR-0181: the skills whose text the model had, each a link that opens its file; the chat stays beside it. */
function skillRow(api: DreyPluginApi, skills: NonNullable<ConversationMessage['skillFiles']>): HTMLElement {
  const node = row(api.i18n.t('conversation.usage.skill', { count: skills.length }), '');
  for (const { name, vaultId, path } of skills) {
    const link = el('button', 'usage-skill');
    link.type = 'button';
    link.append(el('span', '', name), api.ui.icon('arrow-right'));
    link.addEventListener('click', () => void api.documents.open(path, undefined, { vaultId }));
    node.lastElementChild!.append(link);
  }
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
function costValue(api: DreyPluginApi, costUsd: number | null, local: boolean): string {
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

/** An ISO 8601 stamp with a time of day; a bare day has none. */
const STAMP_WITH_CLOCK = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function clockOfStamp(api: DreyPluginApi, at: string | undefined): string | undefined {
  return at !== undefined && STAMP_WITH_CLOCK.test(at) && !Number.isNaN(Date.parse(at)) ? api.i18n.formatTime(new Date(at)) : undefined;
}

/** `20 s`, `3 min` (req-941): how long an answer took. */
function took(api: DreyPluginApi, ms: number): string {
  return ms < 60_000
    ? api.i18n.t('conversation.turn.seconds', { n: Math.max(1, Math.round(ms / 1000)) })
    : api.i18n.t('conversation.turn.minutes', { n: Math.round(ms / 60_000) });
}

/** The provider's counts, each only where it was reported. */
function usageRows(api: DreyPluginApi, usage: ConversationUsage): HTMLElement[] {
  const n = api.i18n.formatNumber;
  const read = usage.cacheRead ?? 0;
  const write = usage.cacheWrite ?? 0;
  const prompt = usage.input + read + write;
  return [
    row(api.i18n.t('conversation.usage.input'), n(usage.input)),
    row(api.i18n.t('conversation.usage.output'), n(usage.output)),
    ...(usage.cacheRead === undefined ? [] : [row(api.i18n.t('conversation.usage.cache_read'), n(usage.cacheRead))]),
    ...(usage.cacheWrite === undefined ? [] : [row(api.i18n.t('conversation.usage.cache_write'), n(usage.cacheWrite))]),
    ...(usage.rounds === undefined ? [] : [row(api.i18n.t('conversation.usage.rounds'), n(usage.rounds))]),
    ...(read + write > 0 && prompt > 0 ? [row(api.i18n.t('conversation.usage.cached'), api.i18n.t('conversation.usage.cached_share', { share: read / prompt }))] : []),
  ];
}

/** Every row of the card, in its order; empty where the answer reported nothing. */
function detailRows(api: DreyPluginApi, message: ConversationMessage): HTMLElement[] {
  const { usage, durationMs } = message;
  const clock = clockOfStamp(api, message.at);
  const model = usage?.model ?? message.model;
  const skills = message.skillFiles ?? [];
  return [
    ...(skills.length === 0 ? [] : [skillRow(api, skills)]),
    ...(clock === undefined ? [] : [row(api.i18n.t('conversation.usage.time'), clock)]),
    ...(model === undefined || model === '' ? [] : [row(api.i18n.t('conversation.usage.model'), model)]),
    ...(durationMs === undefined ? [] : [row(api.i18n.t('conversation.usage.took'), took(api, durationMs))]),
    ...(usage === undefined ? [] : usageRows(api, usage)),
    ...(usage?.manifest === undefined ? [] : manifestRows(api, usage.manifest)),
  ];
}

/** The manifest's rows: cost, the context group, the tools group. */
function manifestRows(api: DreyPluginApi, manifest: ConversationTurnManifest): HTMLElement[] {
  return [
    row(api.i18n.t('conversation.usage.cost'), costValue(api, manifest.costUsd, manifest.local === true), manifest.costUsd === null),
    ...contextRows(api, manifest),
    el('div', 'usage-gh', api.i18n.t('conversation.usage.tools')),
    row(
      api.i18n.t('conversation.usage.called'),
      manifest.toolsCalled.length > 0 ? manifest.toolsCalled.join(', ') : api.i18n.t('conversation.usage.called_none'),
      manifest.toolsCalled.length === 0,
    ),
    row(api.i18n.t('conversation.usage.offered'), api.i18n.formatNumber(manifest.toolsOffered), true),
  ];
}

/** The context group: the bar, the four layers, what was left out, the window. */
export function contextRows(api: DreyPluginApi, manifest: ConversationTurnManifest): HTMLElement[] {
  const n = api.i18n.formatNumber;
  const groups = [
    { swatch: 's1', label: api.i18n.t('conversation.usage.identity'), tokens: manifest.identityTokens },
    { swatch: 's2', label: api.i18n.t('conversation.usage.standing'), tokens: manifest.standingTokens },
    { swatch: 's3', label: api.i18n.t('conversation.usage.conversation'), tokens: manifest.conversationTokens },
    { swatch: 's4', label: api.i18n.t('conversation.usage.this_turn'), tokens: manifest.turnTokens },
  ];
  const rows: HTMLElement[] = [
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
 * req-851: the record's copy control, an icon at its top right that shows while the card is hovered or
 * holds the focus (the transcript's message actions' motion). A click puts the record on the clipboard as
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

/** What the card would say, as one string: the version of the entry that holds the button; null where there is no button. */
export function detailsVersion(api: DreyPluginApi, message: ConversationMessage): string | null {
  const { at, model, durationMs, usage, skillFiles } = message;
  const known = clockOfStamp(api, at) !== undefined || (model !== undefined && model !== '') || durationMs !== undefined || usage !== undefined || (skillFiles ?? []).length > 0;
  return message.role === 'agent' && !isLive(message) && known ? JSON.stringify([at, model, durationMs, usage, skillFiles]) : null;
}

/** The answer's Details button with its card; null where there is nothing to show. */
export function detailsButton(api: DreyPluginApi, message: ConversationMessage): HTMLButtonElement | null {
  if (detailsVersion(api, message) === null) {
    return null;
  }
  const label = api.i18n.t('conversation.details');
  const button = el('button', 'tx-action tx-details');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(icon('more-horizontal', 14));
  const record = el('div', 'usage-record turn-record');
  record.setAttribute('aria-label', label);
  record.append(copyControl(api, record), ...detailRows(api, message));
  // req-443: an overlay, never inside the scroller, where it would clip and move the thread.
  attachDetailsCard(button, record, { areaOf: () => visibleArea(button), hold: (card) => api.ui.holdOverlay(card) });
  return button;
}
