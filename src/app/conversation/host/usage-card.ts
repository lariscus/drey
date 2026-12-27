/**
 * The usage line at rest under an answer of a chat note (board 7aj, req-349; the base's since req-962): what the turn
 * cost in tokens as the provider reported it — absent, never zeros, where it reported nothing. Its record (model,
 * rounds, the cache's share, the turn's manifest) shows on hover; there is nothing to click. A card renderer of the
 * host's own, so the transcript holds it like every drawn card.
 */
import { type ChatSkillMeta, type ChatTurnUsage, DEFAULT_RESPONDER_ID } from '../../../../shared/conversation';
import type { ManifestView } from '../../../../shared/llm';
import type { ConversationCard, ConversationCardDrawn, ConversationCardRenderer } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { el } from './dom';
import { attachHoverCard } from './hover-card';
import { manifestRows, visibleArea } from './target-usage';

export interface UsageData {
  readonly usage: ChatTurnUsage;
  readonly model: string | undefined;
  readonly manifest: ManifestView | undefined;
  /** The skills whose text the model had. */
  readonly skills: readonly ChatSkillMeta[] | undefined;
}

/** In the host's own namespace (`builtin-conversation-host.ts`): no plugin can register it. */
export const USAGE_CARD = 'conversation.usage';

/** The usage card of the turn `id`. */
export function usageCard(id: string, data: UsageData): ConversationCard {
  return { id: `${id}.usage`, kind: 'card', text: '', render: { renderer: USAGE_CARD, data } };
}

interface UsageLine {
  readonly node: HTMLElement;
  /** Null where there is nothing to say beyond the line. */
  readonly record: HTMLElement | null;
}

/** The record's own rows, above the manifest's. */
function recordRows(api: ConversationPanelApi, { usage, model }: UsageData): [string, string][] {
  const read = usage.cacheReadTokens ?? 0;
  const prompt = usage.inputTokens + read + (usage.cacheCreationTokens ?? 0);
  return [
    ...(model === undefined ? [] : [[api.i18n.t('conversation.usage.model'), model] as [string, string]]),
    ...(usage.rounds === undefined ? [] : [[api.i18n.t('conversation.usage.rounds'), api.i18n.formatNumber(usage.rounds)] as [string, string]]),
    ...(cacheReported(usage) && prompt > 0 ? [[api.i18n.t('conversation.usage.cached'), api.i18n.t('conversation.usage.cached_share', { share: read / prompt })] as [string, string]] : []),
  ];
}

/** ADR-0181: the record's first row, each skill a link that opens its file; the chat stays beside it. */
function skillRow(api: ConversationPanelApi, skills: readonly ChatSkillMeta[]): HTMLElement | null {
  if (skills.length === 0) {
    return null;
  }
  const value = el('span', 'usage-value');
  for (const { name, vaultId, path } of skills) {
    const link = el('button', 'usage-skill') as HTMLButtonElement;
    link.type = 'button';
    link.append(el('span', '', name), api.ui.icon('arrow-right'));
    link.addEventListener('click', () => void api.documents.open(path, undefined, { vaultId }));
    value.append(link);
  }
  const row = el('div', 'usage-row');
  row.append(el('span', 'usage-key', api.i18n.t('conversation.usage.skill', { count: skills.length })), value);
  return row;
}

function cacheReported(usage: ChatTurnUsage): boolean {
  return usage.cacheReadTokens !== undefined || usage.cacheCreationTokens !== undefined;
}

function usageLine(api: ConversationPanelApi, data: UsageData): UsageLine {
  const { usage, manifest } = data;
  const tokens = { input: usage.inputTokens, output: usage.outputTokens };
  const words = cacheReported(usage)
    ? api.i18n.t('conversation.usage.line', { ...tokens, read: usage.cacheReadTokens ?? 0, write: usage.cacheCreationTokens ?? 0 })
    : api.i18n.t('conversation.usage.line_plain', tokens);
  const node = el('div', 'usage-line', words);
  node.tabIndex = 0;
  const rows = recordRows(api, data);
  const extra = manifest === undefined ? [] : manifestRows(api, manifest);
  const skills = skillRow(api, data.skills ?? []);
  if (rows.length === 0 && extra.length === 0 && skills === null) {
    return { node, record: null };
  }
  const record = el('div', extra.length > 0 ? 'usage-record turn-record' : 'usage-record');
  record.append(...(skills === null ? [] : [skills]));
  for (const [label, value] of rows) {
    const row = el('div', 'usage-row');
    row.append(el('span', 'usage-key', label), el('span', 'usage-value', value));
    record.append(row);
  }
  record.append(...extra);
  // req-443: the record overlays on hover — never inside the scroller, where it was clipped and its height moved the reply.
  attachHoverCard(node, record, () => visibleArea(node));
  return { node, record };
}

interface Held extends UsageLine {
  readonly base: string;
  manifest: boolean;
  drawn: number;
}

/**
 * The renderer, its lines held by card id. Review of req-945's first commit: the turn manifests come after the chat is
 * drawn (the responder's annotations); the line then keeps its node and its record gains the manifest's rows in place,
 * so a hover open on it stays open.
 */
export function usageCardRenderer(api: ConversationPanelApi): ConversationCardRenderer {
  const held = new Map<string, Held>();
  let draws = 0;
  const draw = (id: string, data: UsageData): ConversationCardDrawn => {
    const base = `${JSON.stringify(data.usage)}|${data.model ?? ''}`;
    const prior = held.get(id);
    // Review of 95f3e3f18: the host destroys the old draw after the new one; only the newest draw's destroy lets go.
    const drawn = ++draws;
    const destroy = (): void => {
      if (held.get(id)?.drawn === drawn) {
        held.delete(id);
      }
    };
    if (prior !== undefined && prior.base === base && prior.record !== null) {
      prior.drawn = drawn;
      if (data.manifest !== undefined && !prior.manifest) {
        prior.record.classList.add('turn-record');
        prior.record.append(...manifestRows(api, data.manifest));
        prior.manifest = true;
      }
      if (prior.manifest === (data.manifest !== undefined)) {
        return { node: prior.node, destroy };
      }
    }
    const line = usageLine(api, data);
    held.set(id, { ...line, base, manifest: data.manifest !== undefined, drawn });
    return { node: line.node, destroy };
  };
  return {
    id: USAGE_CARD,
    // req-940: every conversation over the base's chat notes, told by the responder those belong to, never by an id.
    get targets() {
      return api.conversations
        .targets()
        .filter((target) => target.responder === DEFAULT_RESPONDER_ID)
        .map((target) => target.id);
    },
    draw: (card) => draw(card.id, card.render?.data as UsageData),
  };
}
