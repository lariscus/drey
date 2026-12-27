/**
 * How long one tool result may be. Where the model's context window is known the window decides, not a fixed number:
 * one result may take about a quarter of it, so several fit beside the chat, and what no longer fits is cleared or cut
 * by {@link LoopRoom}. Unknown (a local server that does not say it, a connected program): a cautious number stays.
 */
import { cutText } from './cut-with-blocks';

/**
 * The limit where the window is not known, its cut line included. A tool that cuts by itself (web fetch) stays below
 * it, so its own line is never cut off again.
 */
export const TOOL_RESULT_MAX_CHARS = 20_000;

/** The room {@link capResult} keeps for the line that says the cut. */
const CUT_LINE_ROOM = 200;

/** The characters one result may have; a token is about four of them. */
export const resultCharsFor = (contextTokens: number | null | undefined): number => Math.max(TOOL_RESULT_MAX_CHARS, contextTokens ?? 0);

/** What a result cut down to `kept` characters ends with. */
export const cutLine = (kept: number, length: number): string => `\n[… cut after ${kept} of ${length} characters — narrow the call (a smaller range, a more specific query) to see the rest]`;

/** A tool result as the model receives it: past `most` its head and the cut line (req-781: the harness endpoint caps the same way). `around`: what a caller still puts around it. */
export function capResult(result: string, around = 0, most = TOOL_RESULT_MAX_CHARS): string {
  if (result.length + around <= most) {
    return result;
  }
  const kept = Math.max(0, most - CUT_LINE_ROOM - around);
  return `${cutText(result, kept)}${cutLine(kept, result.length)}`;
}
