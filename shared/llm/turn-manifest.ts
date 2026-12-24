/**
 * The turn manifest (req-540): one record per companion turn,
 * written locally beside the conversation and never sent anywhere — which
 * layers rode the turn with their tokens, what was dropped, which tools were
 * offered and called, the model, the provider's usage with its cache reads,
 * and the cost. It feeds the local debug view, the replay evals and traces.
 * Stored as JSON lines; this file is the pure format, the writer is the host's.
 */
import type { AssemblyManifest } from './context-assembler';
import type { ChatMessage, LlmUsage } from './llm';
import { turnCostOf } from './model-prices';

/** The provider's count of one turn, summed over its rounds. */
export interface ManifestUsage {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly rounds: number;
}

export interface TurnManifest {
  readonly v: 1;
  /** ISO time the turn ended. */
  readonly at: string;
  /**
   * req-556: ISO time the turn began — the stamp its reply and `usage` line carry in the session, which is how a
   * reader finds the turn's reply (turns may overlap; their ends say nothing about which reply is whose). Absent in
   * lines written before req-556; such a line matches no reply.
   */
  readonly turnAt?: string;
  /** The conversation file the turn belongs to. */
  readonly conversation: string;
  readonly provider: string;
  readonly model: string;
  /**
   * D-210: whether the model ran on this computer — `isLocalEndpoint` (a local OpenAI-compatible preset on a
   * loopback address) at the time of the turn; it decides how the cost is shown, never access (req-1007). Absent in
   * lines written before D-210; such a line reads as not local.
   */
  readonly local?: boolean;
  /** The model's context window the budget was taken from, in tokens. */
  readonly contextWindow: number;
  readonly assembly: AssemblyManifest;
  readonly tools: { readonly offered: readonly string[]; readonly called: readonly string[] };
  /** Null when the provider reported no usage. */
  readonly usage: ManifestUsage | null;
  /** USD; null when no price is known (a local model, an unknown id). */
  readonly costUsd: number | null;
}

/** One manifest as its line in the file. */
export function manifestLine(manifest: TurnManifest): string {
  return `${JSON.stringify(manifest)}\n`;
}

/** The manifest as a usage line's hover record shows it (req-546, board turn-manifest): content-agnostic figures. */
export interface ManifestView {
  /** The identity layers' estimate (who the speaker is). */
  readonly identityTokens: number;
  /** The standing layers' estimate (what they know). */
  readonly standingTokens: number;
  /** The conversation's estimate and how many turns of it rode the turn. */
  readonly conversationTokens: number;
  readonly conversationTurns: number;
  /** How many of the oldest conversation turns were left out over budget. */
  readonly droppedTurns: number;
  /** The per-turn layers' estimate (what this turn brings). */
  readonly turnTokens: number;
  /** The whole prompt's estimate as sent, and what it may fill (the window). */
  readonly totalTokens: number;
  readonly budgetTokens: number;
  /** USD; null when no price is known (a local model, an unknown id). */
  readonly costUsd: number | null;
  /**
   * D-210 (SDK 1.145): the model ran on this computer — a null cost then reads *none (local)*; absent or
   * false, a null cost reads *unknown price*. Optional so a view built before 1.145 still type-checks.
   */
  readonly local?: boolean;
  /** How many tools were offered, and which were called. */
  readonly toolsOffered: number;
  readonly toolsCalled: readonly string[];
}

/** The view of one manifest: the kept layers summed by group, the conversation, the window, the tools, the cost. */
export function manifestViewOf(manifest: TurnManifest): ManifestView {
  const kept = manifest.assembly.layers.filter((layer) => !layer.dropped);
  const sum = (group: 'identity' | 'standing' | 'turn'): number => kept.filter((layer) => layer.group === group).reduce((total, layer) => total + layer.tokens, 0);
  return {
    identityTokens: sum('identity'),
    standingTokens: sum('standing'),
    conversationTokens: manifest.assembly.conversation.tokens,
    conversationTurns: manifest.assembly.conversation.turns,
    droppedTurns: manifest.assembly.conversation.droppedTurns,
    turnTokens: sum('turn'),
    totalTokens: manifest.assembly.totalTokens,
    budgetTokens: manifest.assembly.budgetTokens,
    costUsd: manifest.costUsd,
    local: manifest.local === true,
    toolsOffered: manifest.tools.offered.length,
    toolsCalled: [...manifest.tools.called],
  };
}

/**
 * One turn's manifest from what the turn knows of itself — the engine's writer and the assistant's share
 * it (req-540, req-581), so both count the cost alike: the price table over input, the cache's reads and
 * writes (at their own rates where the table has them, D-210) and output, null where the model runs
 * locally, has no price or the provider reported nothing. Pure.
 */
export function manifestFor(turn: Omit<TurnManifest, 'v' | 'at' | 'turnAt' | 'usage' | 'costUsd' | 'local'> & {
  readonly local: boolean;
  readonly at: Date;
  readonly turnAt: Date;
  readonly usage: ManifestUsage | null;
}): TurnManifest {
  const { usage } = turn;
  return {
    v: 1,
    at: turn.at.toISOString(),
    turnAt: turn.turnAt.toISOString(),
    conversation: turn.conversation,
    provider: turn.provider,
    model: turn.model,
    local: turn.local,
    contextWindow: turn.contextWindow,
    assembly: turn.assembly,
    tools: { offered: [...turn.tools.offered], called: [...turn.tools.called] },
    usage,
    // D-210: a local model costs nothing to count; a hosted one is priced from the table, cache at its own rates.
    costUsd: usage === null || turn.local ? null : turnCostOf(turn.model, usage),
  };
}

/** The names of the tools a call ran, from what its tool loop left behind. */
export function calledToolsOf(trace: readonly ChatMessage[] | undefined): string[] {
  return (trace ?? []).flatMap((message) => (message.role === 'assistant' ? (message.tool_calls ?? []).map((call) => call.function.name) : []));
}

/** The provider's count as the manifest keeps it; null where it reported nothing. */
export function manifestUsageOf(usage: LlmUsage | undefined): ManifestUsage | null {
  if (usage === undefined || (usage.inputTokens === undefined && usage.outputTokens === undefined)) {
    return null;
  }
  return { input: usage.inputTokens ?? 0, output: usage.outputTokens ?? 0, cacheRead: usage.cacheReadTokens ?? 0, cacheWrite: usage.cacheCreationTokens ?? 0, rounds: usage.rounds ?? 0 };
}

function isManifest(value: unknown): value is TurnManifest {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record['v'] === 1 && typeof record['at'] === 'string' && typeof record['model'] === 'string' && typeof record['assembly'] === 'object' && record['assembly'] !== null;
}

/** Every readable manifest of a file, oldest first; a broken or foreign line is skipped. */
export function parseManifestLines(text: string): TurnManifest[] {
  const out: TurnManifest[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(line);
      if (isManifest(parsed)) {
        out.push(parsed);
      }
    } catch {
      // A torn last line (a crash mid-write) is not a manifest.
    }
  }
  return out;
}
