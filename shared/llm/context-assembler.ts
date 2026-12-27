/**
 * The context assembler (req-540): one pure
 * function that builds a companion turn's prompt from its layers within a
 * token budget and says what it did. No model, file or clock is read here:
 * the same layers and budget give the same prompt and manifest.
 *
 * The prompt's order is the prompt cache's: the system
 * message holds what changes rarely (identity, then the standing knowledge),
 * the conversation follows, and every per-turn block rides the owner's turn
 * at the end, so two turns of one conversation share their system prefix.
 *
 * Where the caller names the tools whose answers can be fetched again, old tool
 * results give way first, from three quarters of the budget on (`short-results.ts`);
 * those of the last turn only as far as the prompt would not fit otherwise.
 * Over budget it drops in this order: the oldest conversation turns first
 * (a leading reply of the companion goes with the turn before it, so the
 * history still opens with the owner), a quarter of the budget at a time, so the
 * beginning stays the same for the next turns, then the layers that carry a
 * `dropRank`, lowest first. The identity layers and the layers without a
 * rank (the owner's words) are never dropped; a prompt that still does not
 * fit goes out whole, and the manifest says `overBudget`.
 *
 * A history turn is one exchange as its host replays it: its own text, or
 * the messages the host sends for it (`HistoryTurn.messages`, req-581 — an
 * assistant turn's tool calls and their results). Either way it is measured
 * and dropped as one.
 */
import { CHARS_PER_TOKEN, estimateTokens, MESSAGE_OVERHEAD_TOKENS } from './context-tokens';
import type { ChatMessage } from './llm';
import { shortResults, stepsOver, tokensToClear } from './short-results';

/** Where a layer sits in the manifest: who the companion is, what she knows, what this turn brings. */
export type LayerGroup = 'identity' | 'standing' | 'turn';

/** One block of the prompt. */
export interface ContextLayer {
  /** A stable name (`persona`, `mission`, `board`, `named`, `owner` …): the manifest's key. */
  readonly id: string;
  readonly group: LayerGroup;
  readonly text: string;
  /** Dropped over budget, after the conversation, lowest rank first; absent = never. Ignored on identity layers. */
  readonly dropRank?: number;
}

/** One earlier message of the conversation. */
export interface HistoryTurn {
  readonly role: 'user' | 'assistant';
  readonly text: string;
  /**
   * req-581: the turn's messages exactly as its host replays them — an assistant turn's tool calls
   * and their results (the assistant's chat notes). Sent in place of the turn's own message, and
   * dropped with the turn; absent for a plain turn.
   */
  readonly messages?: readonly ChatMessage[];
}

/** Everything a turn is built from. */
export interface ContextLayers {
  /** The system message's layers in order: identity first, then standing knowledge. */
  readonly system: readonly ContextLayer[];
  /** The conversation so far, oldest first. */
  readonly history: readonly HistoryTurn[];
  /** The owner's turn in order: the per-turn blocks, his words last. */
  readonly turn: readonly ContextLayer[];
}

/** How much the prompt may fill: the model's context window minus what the reply and the tools need. */
export interface ContextBudget {
  readonly contextTokens: number;
  readonly reserveTokens: number;
}

/** What a turn may fill: the model's window and what its reply and its tool definitions take off it. */
export interface PromptBudget {
  readonly contextTokens: number;
  readonly maxOutputTokens: number;
  /** The call's tool definitions as they are sent; measured whole. */
  readonly tools: readonly object[];
}

/**
 * The budget of a turn (req-540): the window minus the output cap and the tool
 * definitions — never more than half the window, so a large output cap on a small window never
 * leaves the prompt with nothing. The one rule for every turn that goes through the assembler.
 */
export function budgetOf(budget: PromptBudget): ContextBudget {
  const tools = budget.tools.length === 0 ? 0 : estimateTokens(JSON.stringify(budget.tools));
  return { contextTokens: budget.contextTokens, reserveTokens: Math.min(budget.maxOutputTokens + tools, Math.floor(budget.contextTokens / 2)) };
}

/** One layer's figure in the manifest. */
export interface LayerFigure {
  readonly id: string;
  readonly group: LayerGroup;
  readonly tokens: number;
  readonly dropped: boolean;
}

/** What the assembler did — the layer half of the turn manifest. */
export interface AssemblyManifest {
  readonly layers: readonly LayerFigure[];
  /** The conversation: turns sent, their tokens, turns left out (oldest first). */
  readonly conversation: { readonly turns: number; readonly tokens: number; readonly droppedTurns: number };
  /** The estimated prompt size as sent. */
  readonly totalTokens: number;
  /** What the prompt may fill: context window minus reserve. */
  readonly budgetTokens: number;
  /** True when even the never-dropped layers exceed the budget. */
  readonly overBudget: boolean;
}

export interface AssembledPrompt {
  readonly messages: ChatMessage[];
  /** Index of the owner's turn among the messages — where a cache's history breakpoint sits. */
  readonly turnStart: number;
}

export interface Assembly {
  readonly prompt: AssembledPrompt;
  readonly manifest: AssemblyManifest;
}

interface Sized<T> {
  readonly item: T;
  readonly tokens: number;
}

/** A history turn with its framing: one message, or the messages its host replays for it (req-581). */
interface SizedTurn extends Sized<HistoryTurn> {
  readonly framing: number;
}

const blank = (text: string): boolean => text.trim() === '';

/** The text of the messages a host replays for a turn: each one's content and the calls it carries. */
function textOfMessages(messages: readonly ChatMessage[]): string {
  return messages
    .map((message) =>
      [message.content ?? '', ...(message.tool_calls ?? []).map((call) => `${call.function.name} ${call.function.arguments}`)]
        .filter((part) => part !== '')
        .join('\n'),
    )
    .join('\n\n');
}

function sizedTurn(entry: HistoryTurn): SizedTurn {
  if (entry.messages === undefined) {
    return { item: entry, tokens: estimateTokens(entry.text), framing: 1 };
  }
  return { item: entry, tokens: estimateTokens(textOfMessages(entry.messages)), framing: entry.messages.length };
}

function sizedLayers(layers: readonly ContextLayer[]): Sized<ContextLayer>[] {
  return layers.filter((layer) => !blank(layer.text)).map((layer) => ({ item: layer, tokens: estimateTokens(layer.text) }));
}

function droppable(layer: ContextLayer): boolean {
  return layer.dropRank !== undefined && layer.group !== 'identity';
}

/** The size of what would be sent: two framing messages (system, owner) plus each history message. */
function totalOf(system: readonly Sized<ContextLayer>[], history: readonly SizedTurn[], turn: readonly Sized<ContextLayer>[], gone: ReadonlySet<ContextLayer>): number {
  const layers = [...system, ...turn].filter((entry) => !gone.has(entry.item)).reduce((sum, entry) => sum + entry.tokens, 0);
  const past = history.reduce((sum, entry) => sum + entry.tokens + entry.framing * MESSAGE_OVERHEAD_TOKENS, 0);
  return layers + past + 2 * MESSAGE_OVERHEAD_TOKENS;
}

/** Drops the oldest conversation turns until the prompt fits and `amount` tokens are free, the last exchange only for the fit; a reply left at the front goes too. */
function dropHistory(history: SizedTurn[], amount: number, fits: () => boolean): number {
  const before = history.length;
  let left = amount;
  const drop = (): void => {
    const { tokens, framing } = history.shift()!;
    left -= tokens + framing * MESSAGE_OVERHEAD_TOKENS;
  };
  while (history.length > 0 && (!fits() || (left > 0 && history.length > 2))) {
    drop();
    while (history[0]?.item.role === 'assistant') {
      drop();
    }
  }
  return before - history.length;
}

/** The messages a history turn is sent as: its host's, or its own text. */
function turnMessages(entry: HistoryTurn): readonly ChatMessage[] {
  return entry.messages ?? [{ role: entry.role, content: entry.text }];
}

/** `entry` with the message at `at` sent shorter. */
function withShort({ item, tokens, framing }: SizedTurn, at: number, message: ChatMessage): SizedTurn {
  const messages = turnMessages(item);
  const saved = (messages[at]!.content ?? '').length - (message.content ?? '').length;
  return { item: { ...item, messages: messages.map((one, index) => (index === at ? message : one)) }, tokens: tokens - Math.floor(saved / CHARS_PER_TOKEN), framing };
}

/** Sends old tool results of `history` shorter, oldest first: the last turn's only while the prompt does not fit, the others until `amount` tokens are free. */
function clearResults(history: SizedTurn[], again: ReadonlySet<string>, amount: number, fits: () => boolean): void {
  const places = history.flatMap(({ item }, turn) => turnMessages(item).map((_message, at) => ({ turn, at })));
  let left = amount;
  for (const [index, message] of shortResults(history.flatMap(({ item }) => turnMessages(item)), again)) {
    const { turn, at } = places[index]!;
    if (turn === history.length - 1 ? fits() : left <= 0) {
      continue;
    }
    const before = history[turn]!;
    history[turn] = withShort(before, at, message);
    left -= before.tokens - history[turn].tokens;
  }
}

/**
 * Builds the prompt from `layers` within `budget`; see the file comment for the drop order. `again`: the tools whose
 * answers the model can fetch again (`againOf`); absent, every result is sent as it stands.
 */
export function assemble(layers: ContextLayers, budget: ContextBudget, again?: ReadonlySet<string>): Assembly {
  const system = sizedLayers(layers.system);
  const turn = sizedLayers(layers.turn);
  const history: SizedTurn[] = layers.history.map(sizedTurn);
  const gone = new Set<ContextLayer>();
  const budgetTokens = Math.max(0, budget.contextTokens - budget.reserveTokens);
  const fits = (): boolean => totalOf(system, history, turn, gone) <= budgetTokens;

  if (again !== undefined && history.length > 0) {
    // Measured without the owner's message: it differs from turn to turn, and the beginning would with it.
    const standing = totalOf(system, history, [], gone);
    const over = stepsOver(totalOf(system, history, turn, gone) - budgetTokens, budgetTokens / 4);
    clearResults(history, again, Math.max(tokensToClear(standing, budgetTokens), over), fits);
  }
  const droppedTurns = dropHistory(history, stepsOver(totalOf(system, history, turn, gone) - budgetTokens, budgetTokens / 4), fits);
  const ranked = [...system, ...turn].filter((entry) => droppable(entry.item)).sort((a, b) => (a.item.dropRank ?? 0) - (b.item.dropRank ?? 0));
  for (const entry of ranked) {
    if (fits()) {
      break;
    }
    gone.add(entry.item);
  }

  const kept = (entries: readonly Sized<ContextLayer>[]): string => entries.filter((entry) => !gone.has(entry.item)).map((entry) => entry.item.text).join('\n\n');
  const messages: ChatMessage[] = [
    { role: 'system', content: kept(system) },
    ...history.flatMap((entry) => turnMessages(entry.item)),
    { role: 'user', content: kept(turn) },
  ];
  const figure = (entry: Sized<ContextLayer>): LayerFigure => ({ id: entry.item.id, group: entry.item.group, tokens: entry.tokens, dropped: gone.has(entry.item) });
  const totalTokens = totalOf(system, history, turn, gone);
  return {
    prompt: { messages, turnStart: messages.length - 1 },
    manifest: {
      layers: [...system.map(figure), ...turn.map(figure)],
      conversation: { turns: history.length, tokens: history.reduce((sum, entry) => sum + entry.tokens, 0), droppedTurns },
      totalTokens,
      budgetTokens,
      overBudget: totalTokens > budgetTokens,
    },
  };
}
