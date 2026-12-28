/** What a plugin's stream hands over, read with care: the types bind only a plugin that was built against them. */
import type { ModelEvent } from '../../shared/plugin-api';

const COUNTS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheCreationTokens'] as const;

type Loose = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null;

/** The event with what has the right type; null: nothing of it is left. */
export function readEvent(event: unknown): ModelEvent | null {
  if (!isRecord(event)) {
    return null;
  }
  const { kind, text, usage, reason, cut } = event;
  switch (kind) {
    case 'text':
    case 'reasoning':
      return typeof text === 'string' ? { kind, text } : null;
    case 'step':
      return { kind };
    case 'usage':
      return isRecord(usage) ? { kind, usage: countsOf(usage) } : null;
    case 'refused':
      return { kind, reason: typeof reason === 'string' ? reason : '' };
    case 'end':
      return { kind, ...(cut === 'output' || cut === 'context' ? { cut } : {}) };
    default:
      return null;
  }
}

const countsOf = (usage: Loose): Partial<Record<(typeof COUNTS)[number], number>> =>
  Object.fromEntries(COUNTS.flatMap((name) => (Number.isFinite(usage[name]) ? [[name, usage[name] as number]] : [])));
