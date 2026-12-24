/**
 * The reason of a change that replaces earlier changes of its own author on the same passage
 * (req-975): the new change carries their rewrite forward, so it carries their reasons too.
 * Pure: the earlier changes and the call's `why` in, the new change's `text` out.
 *
 * Each earlier reason line stands on its own line, oldest change first, then the call's `why`; no label words are
 * added (a reason is user data, in the vault's language). A line equal to the new reason, or to one already kept,
 * is not repeated, so a chain of rewrites keeps each reason once; blank lines add nothing. The card shows `text`
 * with its line breaks (`white-space: pre-wrap`); `vault_comments` indents the lines after the first.
 */
import { MRSF_TEXT_MAX, type MrsfComment } from './mrsf-types';

/** What the new change's reason is, and which earlier changes' reasons it holds whole. */
export interface CarriedReason {
  readonly text: string;
  /**
   * The earlier changes every line of whose reason stands in `text` (carried, or equal to a line of `why`). A change
   * whose reason was empty, or lost a line to the limit, is not among them: its reason is not said to be kept.
   */
  readonly kept: readonly string[];
}

/** A timestamp that does not parse counts as the oldest. */
const timeOf = (comment: MrsfComment): number => {
  const at = Date.parse(comment.timestamp);
  return Number.isNaN(at) ? Number.NEGATIVE_INFINITY : at;
};

const linesOf = (text: string): string[] => text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');

/** The earlier changes, oldest first; equal times keep the order they came in. */
const oldestFirst = (earlier: readonly MrsfComment[]): MrsfComment[] =>
  [...earlier].sort((a, b) => (timeOf(a) === timeOf(b) ? 0 : timeOf(a) < timeOf(b) ? -1 : 1));

/** The earlier reason lines the new change keeps, each once, none equal to a line of `why`. */
export function keptReasons(earlier: readonly MrsfComment[], why: string): string[] {
  const own = new Set([why.trim(), ...linesOf(why)]);
  const kept: string[] = [];
  for (const comment of oldestFirst(earlier)) {
    for (const line of linesOf(comment.text)) {
      if (!own.has(line) && !kept.includes(line)) {
        kept.push(line);
      }
    }
  }
  return kept;
}

/**
 * The new change's reason: the earlier reasons kept, then `why`. `earlier` comes in the sidecar's order, which
 * decides between equal times. Over MRSF's limit the oldest lines give way first, so the call's own reason is never cut.
 */
export function carriedReason(earlier: readonly MrsfComment[], why: string): CarriedReason {
  const kept = keptReasons(earlier, why);
  const joined = (): string => (why.trim() === '' ? kept : [...kept, why]).join('\n');
  while (kept.length > 0 && joined().length > MRSF_TEXT_MAX) {
    kept.shift();
  }
  const text = kept.length === 0 ? why : joined();
  const stands = new Set([...kept, why.trim(), ...linesOf(why)]);
  const whole = earlier.filter((comment) => linesOf(comment.text).length > 0 && linesOf(comment.text).every((line) => stands.has(line)));
  return { text, kept: whole.map((comment) => comment.id) };
}
