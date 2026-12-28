import type { CompanionLayer, MemoryReader, MemoryStanding, PluginMemory } from '../../../shared/plugin-api';
import type { ToolSpec } from '../../../shared/llm';

/** Pia's memory, as the engine gets it (ADR-0208). */
export interface MemoryPort {
  readonly of: PluginMemory;
  /** The workspace the turn runs in; null: none. */
  project(): Promise<string | null>;
}

export interface TurnMemory {
  readonly memory: PluginMemory;
  readonly reader: MemoryReader;
  readonly project: string | null;
  readonly standing: MemoryStanding;
}

/** What a turn has of the memory; null: there is none here, or it cannot be read, and the turn goes on without it. */
export async function memoryOfTurn({ memory, log }: { readonly memory?: MemoryPort; log?(message: string, level?: 'info' | 'warn'): void }, reader: MemoryReader): Promise<TurnMemory | null> {
  try {
    const standing = (await memory?.of.standing(reader)) ?? null;
    return memory === undefined || standing === null ? null : { memory: memory.of, reader, project: await memory.project(), standing };
  } catch (error) {
    log?.(`the memory was not read: ${String(error)}`, 'warn');
    return null;
  }
}

/** What a companion of a plugin brings of a memory of its own: its layers and its tools, by the names Crew gives them. */
const OWN_LAYERS: ReadonlySet<string> = new Set(['memory', 'workspace-memory', 'keeping', 'keeping-card']);
const OWN_TOOLS: ReadonlySet<string> = new Set(['memory_search', 'propose']);

export function withoutOwnMemory<T extends { readonly layers: readonly CompanionLayer[]; readonly tools: readonly ToolSpec[] }>(ride: T): T {
  return { ...ride, layers: ride.layers.filter(({ id }) => !OWN_LAYERS.has(id)), tools: ride.tools.filter(({ name }) => !OWN_TOOLS.has(name)) };
}
