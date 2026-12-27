/**
 * A tool call of a chat note as text: the first line of its result, its arguments short and in full, and which calls
 * a *written* row stands for. Text in, text out; read by the base's conversation and by the Assistant's own rows.
 */

/** First line of a tool result, for the chip's summary line. */
export function firstLine(text: string): string {
  const line = text.split('\n').find((entry) => entry.trim() !== '') ?? '';
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
}

/** The most a call chip's argument summary shows: one short line, never the call's payload. */
export const ARGUMENT_SUMMARY_MAX = 60;

/** One line, whitespace collapsed, cut hard at {@link ARGUMENT_SUMMARY_MAX}. */
function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > ARGUMENT_SUMMARY_MAX ? `${flat.slice(0, ARGUMENT_SUMMARY_MAX - 1)}…` : flat;
}

/**
 * Compact argument summary for a call chip: the call's scalar arguments
 * (`path: a.md, limit: 5`), never a nested value — the `edits` of a
 * `vault_edit` are the payload and live in the expanded chip. A model's
 * arguments reach the chip as the provider's raw JSON string (persisted
 * as written, or still incomplete while a streamed round is in flight),
 * so a string is parsed first; one that does not parse is the raw text.
 * Whatever the shape, the result is one line of at most
 * {@link ARGUMENT_SUMMARY_MAX} characters (D-77).
 */
export function summarizeArguments(args: unknown): string {
  let value: unknown = args;
  if (typeof args === 'string') {
    try {
      value = JSON.parse(args);
    } catch {
      return oneLine(args.replace(/^\{|\}$/g, ''));
    }
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const parts = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => ['string', 'number', 'boolean'].includes(typeof entry))
      .map(([key, entry]) => `${key}: ${String(entry)}`);
    return oneLine(parts.join(', '));
  }
  return typeof value === 'string' ? oneLine(value) : '';
}

/** The full arguments of a call, pretty-printed for the expanded chip. */
export function formatArguments(args: unknown): string {
  if (typeof args === 'string') {
    try {
      return JSON.stringify(JSON.parse(args), null, 2);
    } catch {
      return args;
    }
  }
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return String(args);
  }
}

/** The tools that change a note (ADR-0071, ADR-0176). */
const NOTE_WRITE_TOOLS: ReadonlySet<string> = new Set(['vault_edit', 'vault_write', 'errand_write']);

/**
 * The entries of a persisted turn that the row *✓ section · written* stands for: the calls of the
 * note-changing tools and their results (paired by id). The turn's other tool chips stay as they are.
 */
export function hiddenWriteEntries(
  entries: readonly (
    | { kind: 'call'; id: string; name: string }
    | { kind: 'result'; id: string }
    | { kind: string }
  )[],
): Set<number> {
  const writeIds = new Set<string>();
  const hidden = new Set<number>();
  entries.forEach((entry, index) => {
    const call = entry as { kind: string; id?: string; name?: string };
    if (call.kind === 'call' && call.name !== undefined && NOTE_WRITE_TOOLS.has(call.name)) {
      writeIds.add(call.id ?? '');
      hidden.add(index);
    }
  });
  entries.forEach((entry, index) => {
    const result = entry as { kind: string; id?: string };
    if (result.kind === 'result' && writeIds.has(result.id ?? '')) {
      hidden.add(index);
    }
  });
  return hidden;
}
